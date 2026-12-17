import type { AgentId, AgentsSettings, SessionInsight, TurnSummary } from "./agent-types";
import { shorten } from "./redact";
import { MAX_TIMELINE, type AgentEvent, type Session, type TimelineItem } from "./types";
import type { UsageInfo, UsageWindow } from "./usage";

/**
 * Tóm tắt khi xong lượt và cảnh báo phiên (M6, mục 10.5). THUẦN: không đọc đồng hồ, không đụng đĩa/IPC.
 * Nguyên tắc: chỉ nói điều CÓ THẬT. Hook không đưa đủ dữ liệu thì trường đó để trống, không đoán.
 */

// ---------------------------------------------------------------- hằng số

/** Mức dùng hạn mức (%) từ đó cảnh báo "usage-high". */
export const USAGE_WARN_PCT = 80;
/** "Tiêu nhanh": với tốc độ hiện tại sẽ chạm 100% trong chừng này phút (và trước giờ reset: `fullIn` chỉ có khi đúng vậy). */
export const USAGE_FAST_MIN = 30;
/** Không báo "tiêu nhanh" khi mới dùng ít: tránh nhiễu lúc đầu cửa sổ. */
export const USAGE_FAST_MIN_USED = 10;
/** Số liệu hạn mức cũ hơn mức này (ms) không được dùng để cảnh báo: có thể đã sai. */
export const USAGE_STALE_MS = 30 * 60_000;
/** Công cụ đang mở (lệnh build dài) chỉ bị coi là bất thường khi mở quá `max(LONG_TOOL_FACTOR × ngưỡng, LONG_TOOL_FLOOR_MIN)` phút. */
export const LONG_TOOL_FACTOR = 3;
export const LONG_TOOL_FLOOR_MIN = 60;
/** Chặn dưới/trên của ngưỡng người dùng đặt (cài đặt hỏng không được làm cảnh báo nổ liên tục). */
export const CONTEXT_WARN_RANGE: readonly [number, number] = [50, 99];
export const REPEAT_FAIL_MIN = 2;
export const LONG_RUN_MIN_MIN = 1;

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

export type InsightSettings = AgentsSettings["insight"];

/** Agent của phiên: trường `agent` (M6), thiếu thì suy từ nguồn (codex → "codex", còn lại "claude"). */
export function agentOf(s: Pick<Session, "agent" | "source">): AgentId {
  return s.agent ?? (s.source === "codex" ? "codex" : "claude");
}

const clamp = (v: unknown, lo: number, hi: number, dflt: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);

// ---------------------------------------------------------------- tóm tắt khi xong lượt

export interface TurnSummaryOpts {
  /** Số yêu cầu quyền/câu hỏi đang chờ của phiên lúc dừng (từ PermissionBroker); >0 = "cần bạn". */
  pendingPermissions?: number;
}

/** Mục công cụ thuộc lượt vừa xong (từ lúc nhận prompt tới lúc dừng). */
function turnTools(next: Session, upTo: number): { items: TimelineItem[]; complete: boolean } | null {
  const start = next.turnStartedAt;
  if (start === undefined) return null;
  const tl = next.timeline;
  // Dòng thời gian bị cắt đầu (trần MAX_TIMELINE) và mục cũ nhất đã nằm sau đầu lượt: số đếm chỉ là cận dưới → không đếm.
  const complete = !(tl.length >= MAX_TIMELINE && tl[0] !== undefined && tl[0].ts > start);
  return { items: tl.filter((t) => t.kind === "tool" && t.ts >= start && t.ts <= upTo), complete };
}

/**
 * Tóm tắt khi một lượt kết thúc (`turn_stop`); null với sự kiện khác.
 * - outcome: "error" (StopFailure hoặc công cụ cuối của lượt báo lỗi) > "needs-you" (đang chờ duyệt/hỏi) > "success" (có bằng chứng) > "unknown".
 * - filesChanged / toolCalls: đếm từ dòng thời gian của lượt; thiếu dữ liệu (dòng thời gian bị cắt) thì bỏ trường.
 * - durationMs: từ lúc nhận prompt tới lúc dừng. line: dòng thật từ hook (đã che bí mật và cắt).
 */
export function turnSummary(prev: Session | undefined, next: Session, ev: AgentEvent, opts: TurnSummaryOpts = {}): TurnSummary | null {
  if (ev.type !== "turn_stop") return null;
  const line = shorten(ev.message, 120) || undefined;
  const failed = ev.ok === false || (ev.ok === undefined && /^Lỗi:/.test(ev.message ?? ""));

  const tools = turnTools(next, ev.ts);
  const closed = tools ? tools.items.filter((t) => !t.open && t.depth === 0) : [];
  const lastTool = closed[closed.length - 1];

  const waiting = prev?.state === "waiting" || (opts.pendingPermissions ?? 0) > 0 || !!next.waitingMessage;
  let outcome: TurnSummary["outcome"];
  if (failed || lastTool?.ok === false) outcome = "error";
  else if (waiting) outcome = "needs-you";
  // Bằng chứng thành công: công cụ cuối của lượt đã xong ok, hoặc hook đưa kèm câu trả lời cuối. Không có gì thì không khẳng định.
  else if (lastTool?.ok === true || (line && !failed)) outcome = "success";
  else outcome = "unknown";

  const out: TurnSummary = { sessionId: next.id, at: ev.ts, outcome };
  if (tools?.complete) {
    out.toolCalls = tools.items.length;
    out.filesChanged = changedFiles(tools.items);
  }
  const start = next.turnStartedAt;
  const end = next.doneAt ?? ev.ts;
  if (start !== undefined && end >= start) out.durationMs = end - start;
  if (line) out.line = line;
  return out;
}

/** Số file KHÁC NHAU bị sửa trong lượt: cùng đường dẫn tính một lần; lần sửa không có đường dẫn tính riêng (như reducer). */
function changedFiles(items: TimelineItem[]): number {
  const links = new Set<string>();
  let unnamed = 0;
  for (const t of items) {
    if (!t.toolName || !EDIT_TOOLS.has(t.toolName)) continue;
    if (t.link) links.add(t.link); else unnamed++;
  }
  return links.size + unnamed;
}

// ---------------------------------------------------------------- cảnh báo

export interface InsightCtx {
  now: number;
  /** % cửa sổ ngữ cảnh của PHIÊN này (từ status line), nếu có. */
  contextPct?: number;
  /** Thời điểm số ngữ cảnh được báo (epoch ms): để nói đúng độ trễ. Thiếu thì dùng `now`. */
  contextAt?: number;
  usage: UsageInfo[];
  settings: InsightSettings;
}

const LIVE_STATES = new Set(["running", "waiting", "idle", "done", "stale"]);

/** Khóa i18n: `detail` của cảnh báo hạn mức là "<agent>:<phút của cửa sổ>" để giao diện tra lại số liệu/giờ reset trong `snap.usage`. */
export const usageDetail = (agent: string, minutes: number): string => `${agent}:${minutes}`;

function usageInsights(s: Session, c: InsightCtx): SessionInsight[] {
  const st = c.settings;
  if (!st.usageWarn) return [];
  const agent = agentOf(s);
  const info = c.usage.find((u) => u.agent === agent);
  if (!info || c.now - info.updated > USAGE_STALE_MS) return [];
  const source: SessionInsight["source"] = agent === "codex" ? "transcript" : "statusline";
  const out: SessionInsight[] = [];
  for (const w of info.windows) {
    if (!validWindow(w, c.now)) continue;
    const detail = usageDetail(agent, w.minutes);
    if (w.used >= USAGE_WARN_PCT) {
      out.push({ id: `usage-high:${detail}`, kind: "usage-high", sessionId: s.id, ts: info.updated, value: Math.round(w.used), detail, source });
    } else if (st.anomaly.enabled && w.fullIn !== undefined && w.fullIn <= USAGE_FAST_MIN && w.used >= USAGE_FAST_MIN_USED) {
      // fullIn chỉ có khi sẽ đầy TRƯỚC giờ reset; còn dưới USAGE_WARN_PCT nên chưa trùng "usage-high".
      out.push({ id: `usage-fast:${detail}`, kind: "usage-fast", sessionId: s.id, ts: info.updated, value: w.fullIn, detail, source });
    }
  }
  return out;
}

const validWindow = (w: UsageWindow, now: number): boolean =>
  Number.isFinite(w.used) && w.used >= 0 && w.minutes > 0 && (w.resetsAt === undefined || w.resetsAt * 1000 > now);

/** Chuỗi lỗi liên tiếp CUỐI CÙNG: cùng nhãn công cụ+lệnh (đã che bí mật từ reducer), không bị thành công/prompt mới xen vào. */
function trailingFailures(tl: TimelineItem[]): { label: string; count: number; firstTs: number } | null {
  let label: string | undefined;
  let count = 0;
  let firstTs = 0;
  for (let i = tl.length - 1; i >= 0; i--) {
    const t = tl[i]!;
    if (t.kind === "prompt") break;
    if (t.kind !== "tool" || t.open) continue; // đang chạy: chưa biết kết quả
    if (t.ok !== false) break; // thành công hoặc không rõ kết quả: ngắt chuỗi (không đoán)
    if (label === undefined) label = t.label;
    else if (t.label !== label) break;
    count++;
    firstTs = t.ts;
  }
  return label === undefined ? null : { label, count, firstTs };
}

export function detectInsights(s: Session, c: InsightCtx): SessionInsight[] {
  if (s.state === "ended" || !LIVE_STATES.has(s.state)) return [];
  const out: SessionInsight[] = [];
  const st = c.settings;

  // Ngữ cảnh đầy: dữ liệu từ status line, có độ trễ (ts = lúc status line báo).
  const warn = clamp(st.contextWarnPct, CONTEXT_WARN_RANGE[0], CONTEXT_WARN_RANGE[1], 80);
  if (typeof c.contextPct === "number" && Number.isFinite(c.contextPct) && c.contextPct >= warn) {
    out.push({ id: `context-high:${s.id}`, kind: "context-high", sessionId: s.id, ts: c.contextAt ?? c.now, value: Math.round(c.contextPct), source: "statusline" });
  }

  out.push(...usageInsights(s, c));

  if (st.anomaly.enabled) {
    const need = Math.max(REPEAT_FAIL_MIN, Math.round(clamp(st.anomaly.repeatFail, REPEAT_FAIL_MIN, 50, 3)));
    const run = trailingFailures(s.timeline);
    if (run && run.count >= need) {
      out.push({ id: `repeat-fail:${s.id}:${run.firstTs}`, kind: "repeat-fail", sessionId: s.id, ts: s.lastEventAt, value: run.count, detail: shorten(run.label, 60), source: "hook" });
    }
    const long = longRun(s, c, clamp(st.anomaly.longRunMin, LONG_RUN_MIN_MIN, 24 * 60, 20));
    if (long) out.push(long);
  }
  return out;
}

/**
 * Chạy lâu KHÔNG tiến triển. Tiến triển = có sự kiện hook mới. Một công cụ đang mở (PreToolUse chưa PostToolUse, ví dụ build dài)
 * không phải bất thường ở ngưỡng thường; chỉ báo khi nó mở quá `max(3×ngưỡng, 60 phút)` và nói rõ đó là công cụ đang chạy.
 */
function longRun(s: Session, c: InsightCtx, limitMin: number): SessionInsight | null {
  if (s.state !== "running" && s.state !== "stale") return null; // chờ bạn / xong / rảnh: không phải "agent chạy mãi"
  const silentMin = (c.now - s.lastEventAt) / 60_000;
  if (!(silentMin >= 0)) return null; // đồng hồ lùi
  const open = s.timeline.filter((t) => t.open && (t.kind === "tool" || t.kind === "subagent"));
  const id = `long-run:${s.id}:${s.turnStartedAt ?? s.startedAt}`;
  if (open.length === 0) {
    if (silentMin < limitMin) return null;
    return { id, kind: "long-run", sessionId: s.id, ts: s.lastEventAt, value: Math.floor(silentMin), source: "hook" };
  }
  // Có công cụ đang mở: tính theo công cụ mở lâu nhất, nhưng chỉ khi cũng không có sự kiện nào khác tới mức đó.
  const oldest = open.reduce((a, b) => (a.ts <= b.ts ? a : b));
  const openMin = (c.now - oldest.ts) / 60_000;
  const longLimit = Math.max(LONG_TOOL_FACTOR * limitMin, LONG_TOOL_FLOOR_MIN);
  if (openMin < longLimit || silentMin < limitMin) return null;
  return { id, kind: "long-run", sessionId: s.id, ts: s.lastEventAt, value: Math.floor(openMin), detail: shorten(oldest.label, 60), source: "hook" };
}

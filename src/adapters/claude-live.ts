import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir, uptime } from "node:os";
import { join } from "node:path";
import { detectFollowUp } from "../core/notify-class";
import { shorten } from "../core/redact";
import type { AgentEvent, AgentSource, AgentState, Session } from "../core/types";
import { promptSummary, summarizeTool } from "./hooks";
import type { TranscriptStats } from "./transcript";

/**
 * Sổ phiên đang sống của Claude Code (`<cấu hình>/sessions/<pid>.json`), do chính Claude Code ghi.
 * Hook chỉ cho biết một phiên KHI nó làm gì đó; sổ này cho biết mọi phiên đang mở (VS Code, terminal, app desktop chạy trên máy)
 * nên phiên mở trước island, hoặc đang đứng chờ, không bị thiếu. Hook (nếu chạy) báo trước; sổ + transcript đối chiếu ở MỌI lượt dò
 * sau một khoảng chờ hook (HOOK_GRACE_MS), nên máy không chạy được hook nào vẫn thấy đủ rảnh → đang chạy → xong.
 */
export interface LiveClaudeSession {
  sessionId: string;
  pid: number;
  cwd: string;
  name?: string;
  source: AgentSource;
  busy: boolean;
  /** Sổ báo đứng ở dấu nhắc (`status: idle`) từ lúc này. */
  idleSince?: number;
  /** Sổ báo bận từ lúc này. */
  busySince?: number;
  /** Lần cuối người dùng gửi prompt (sổ ghi `promptedAt`). */
  promptedAt?: number;
  /** `status` khác "busy"/"idle" (ví dụ "waiting"): không coi là nghỉ, không suy ra gì. */
  other?: true;
  /** Tên do Claude Code tự đặt từ thư mục (`nameSource: derived`): chỉ dùng khi phiên chưa có tên. */
  derivedName?: true;
  /** Đường transcript nếu tìm thấy. */
  transcriptPath?: string;
  transcriptMtime?: number;
  /** Công cụ đã gọi mà chưa có kết quả (đang chạy lệnh dài hoặc chờ bạn duyệt). Chỉ tìm khi sổ không báo nghỉ. */
  pendingTool?: PendingTool;
  /** Mã mọi công cụ còn mở, đọc cùng lúc với `pendingTool` (thiếu = chưa đọc). */
  openToolIds?: string[];
}
export interface PendingTool { id: string; name: string; summary?: string }

const safeDir = (p: string): string[] => { try { return readdirSync(p); } catch { return []; } };

export function claudeConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), ".claude");
}

const sourceOf = (entrypoint: string): AgentSource =>
  entrypoint === "claude-vscode" ? "vscode" : entrypoint.includes("desktop") ? "desktop" : "cli";

/** `d:\Code\x` → `d--Code-x` (cách Claude Code đặt tên thư mục transcript). */
export const projectSlug = (cwd: string): string => cwd.replace(/[^A-Za-z0-9]/g, "-");

const TAIL_BYTES = 256 * 1024;

function tail(path: string, size: number): string {
  const n = Math.min(size, TAIL_BYTES);
  const buf = Buffer.alloc(n);
  const fd = openSync(path, "r");
  try { readSync(fd, buf, 0, n, size - n); } finally { closeSync(fd); }
  return buf.toString("utf8");
}

/** Công cụ agent chính đã gọi mà chưa thấy kết quả trong phần đuôi transcript, cũ trước. */
function openToolsOf(text: string): PendingTool[] {
  const open = new Map<string, PendingTool>();
  for (const line of text.split("\n")) {
    let j: { type?: string; isSidechain?: boolean; message?: { content?: unknown } };
    try { j = JSON.parse(line); } catch { continue; }
    if (!j || j.isSidechain || !Array.isArray(j.message?.content)) continue;
    for (const c of j.message.content as { type?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string }[]) {
      if (c?.type === "tool_use" && c.id && c.name) {
        const summary = summarizeTool(c.name, c.input && typeof c.input === "object" ? (c.input as Record<string, unknown>) : {});
        open.set(c.id, { id: c.id, name: c.name, ...(summary ? { summary } : {}) });
      } else if (c?.type === "tool_result" && c.tool_use_id) open.delete(c.tool_use_id);
    }
  }
  return [...open.values()];
}

/** Công cụ cuối cùng agent chính đã gọi mà chưa thấy kết quả trong phần đuôi transcript. */
export const pendingToolOf = (text: string): PendingTool | undefined => openToolsOf(text).at(-1);

const mtimeOf = (p: string): number => { try { return statSync(p).mtimeMs; } catch { return 0; } };

const SUBAGENT_DEPTH = 3;
const SUBAGENT_MAX_ENTRIES = 2000;

/**
 * Lần ghi mới nhất của transcript chính và của agent phụ (`<phiên>/subagents/…`, agent của workflow nằm sâu hai thư mục). Mtime thư mục
 * không đổi khi tệp bên trong được ghi thêm nên phải đọc tới tệp. Duyệt có trần.
 */
export function newestTranscriptMtime(transcriptPath: string, main: number = mtimeOf(transcriptPath)): number {
  let newest = main;
  let left = SUBAGENT_MAX_ENTRIES;
  const walk = (dir: string, depth: number) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (left-- <= 0) return;
      const p = join(dir, e.name);
      if (!e.isDirectory()) newest = Math.max(newest, mtimeOf(p));
      else if (depth < SUBAGENT_DEPTH) walk(p, depth + 1);
    }
  };
  if (transcriptPath.endsWith(".jsonl")) walk(join(transcriptPath.slice(0, -6), "subagents"), 1);
  return newest;
}

/**
 * Transcript của phiên: theo tên thư mục suy từ cwd, không có thì tìm theo mã phiên ở mọi thư mục dự án (đường dài bị Claude Code cắt
 * ngắn, phiên đổi thư mục). Nhiều bản thì lấy bản ghi mới nhất.
 */
function findTranscript(dir: string, cwd: string, sessionId: string): { path: string; mtime: number } | undefined {
  const file = `${sessionId}.jsonl`;
  const direct = join(dir, "projects", projectSlug(cwd), file);
  const main = mtimeOf(direct);
  if (main) return { path: direct, mtime: main };
  if (!/^[\w-]+$/.test(sessionId)) return undefined;
  let best: { path: string; mtime: number } | undefined;
  for (const d of safeDir(join(dir, "projects"))) {
    const path = join(dir, "projects", d, file);
    const mtime = mtimeOf(path);
    if (mtime > (best?.mtime ?? 0)) best = { path, mtime };
  }
  return best;
}

export function readLiveClaudeSessions(dir: string, alive: (pid: number) => boolean, ignoreUnder: string[] = [], bootedAt = Date.now() - uptime() * 1000): LiveClaudeSession[] {
  const out: LiveClaudeSession[] = [];
  const skip = ignoreUnder.map((p) => p.toLowerCase());
  for (const f of safeDir(join(dir, "sessions"))) {
    if (!/^\d+\.json$/.test(f)) continue;
    try {
      const j = JSON.parse(readFileSync(join(dir, "sessions", f), "utf8")) as Record<string, unknown>;
      const { sessionId, pid, cwd, name, status, startedAt } = j;
      const entry = typeof j.entrypoint === "string" ? j.entrypoint : "";
      if (typeof sessionId !== "string" || typeof pid !== "number" || typeof cwd !== "string") continue;
      // Chạy nền/SDK/do phiên khác sinh ra không phải agent người dùng mở; phiên của chính island cũng bỏ.
      if (j.kind !== "interactive" || entry.startsWith("sdk") || skip.some((p) => cwd.toLowerCase().startsWith(p))) continue;
      // Tệp sót lại từ trước khi máy khởi động: PID đó giờ là của tiến trình khác.
      if (typeof startedAt === "number" && startedAt < bootedAt - 60_000) continue;
      if (!alive(pid)) continue;
      const busy = status === "busy";
      const other = !busy && status !== "idle" && typeof status === "string" && status !== "";
      let extra: Partial<LiveClaudeSession> = {};
      const found = findTranscript(dir, cwd, sessionId);
      if (found) {
        const { path, mtime: main } = found;
        // Agent phụ đang làm thì transcript chính đứng yên: lấy lần ghi mới nhất của cả hai (chỉ duyệt khi cần).
        const newest = busy && Date.now() - main >= LIVE_BUSY_MS / 2 ? newestTranscriptMtime(path, main) : main;
        const open = busy || other ? openToolsOf(tail(path, statSync(path).size)) : undefined;
        const pendingTool = open?.at(-1);
        extra = { transcriptPath: path, transcriptMtime: newest, ...(open ? { openToolIds: open.map((t) => t.id) } : {}), ...(pendingTool ? { pendingTool } : {}) };
      }
      const changedAt = typeof j.statusUpdatedAt === "number" ? j.statusUpdatedAt : undefined;
      if (changedAt !== undefined && status === "idle") extra.idleSince = changedAt;
      if (changedAt !== undefined && busy) extra.busySince = changedAt;
      if (typeof j.promptedAt === "number") extra.promptedAt = j.promptedAt;
      if (other) extra.other = true;
      if (j.nameSource === "derived") extra.derivedName = true;
      out.push({ sessionId, pid, cwd, ...(typeof name === "string" && name ? { name: name.slice(0, 120) } : {}), source: sourceOf(entry), busy, ...extra });
    } catch { /* đang ghi: lượt sau */ }
  }
  return out;
}

/** Transcript vừa ghi trong khoảng này và sổ báo bận = đang chạy thật (riêng cờ `busy` có thể cũ). */
export const LIVE_BUSY_MS = 90_000;

/** Phiên trong kho, đủ để quyết định có phải thêm/nhận lại nó không. */
export interface StoredSession {
  id: string;
  state: AgentState;
  pid?: number;
  endedBy?: "probe";
  envLabel?: string;
  agent?: string;
  source: AgentSource;
  lastEventAt?: number;
  subagents?: readonly { endedAt?: number }[];
  background?: readonly { expired?: true }[];
  title?: string;
  taskTitle?: string;
  transcriptPath?: string;
  startedAt?: number;
  turnStartedAt?: number;
  waitingPerm?: number;
  waitingAgentId?: string;
  /** Có = phiên từng được hook báo: công cụ do hook lo, sổ không đụng. */
  host?: Session["host"];
  timeline?: Session["timeline"];
}

/** Sổ báo nghỉ lâu hơn mức này (sau sự kiện cuối) mà phiên còn "đang chạy" = Stop đã bị mất. */
export const IDLE_GRACE_MS = 45_000;
/** Sổ đổi trạng thái lâu hơn mức này mà chưa có hook nào báo thì island tự dựng sự kiện (hook chạy được luôn tới trước). */
export const HOOK_GRACE_MS = 1000;
/** Mốc gõ prompt / thông báo nền và mốc sổ chuyển bận lệch nhau tối đa chừng này thì là cùng một lượt. */
const PROMPT_SLACK_MS = 5000;
/** Mốc kết lượt trong transcript được sớm hơn mốc bắt đầu lượt chừng này. */
const END_SLACK_MS = 2000;
/** Vắng mặt trong sổ lâu chừng này mà tiến trình còn sống (một lần đọc có thể trúng lúc tệp đang ghi) = tab đã đóng. */
export const GONE_MS = 1000;

export interface LiveOptions {
  /** Đọc transcript của phiên (chỉ gọi khi cần). Truyền vào để `planLive` không tự đụng đĩa. */
  turnOf?: (s: LiveClaudeSession) => TranscriptStats | null | undefined;
  /** Người dùng có cho lưu bản rút gọn của prompt không (hàm: chỉ đọc cài đặt khi thật sự dựng một lượt). */
  storePrompt?: () => boolean;
}

type Turn = () => TranscriptStats | null | undefined;
const promptText = (raw: string): string => shorten(promptSummary(raw));
/** Chữ để lưu cho một prompt: bản rút gọn (đã che), hoặc "(prompt ẩn)" khi người dùng không cho lưu. Không có chữ thì undefined. */
const taskText = (o: LiveOptions, raw: string | undefined): string | undefined => (o.storePrompt?.() === false ? "(prompt ẩn)" : raw ? promptText(raw) : undefined);
const baseOf = (s: LiveClaudeSession, cur: StoredSession) => ({ sessionId: s.sessionId, source: cur.source, inferred: true as const });
const toolStart = (s: LiveClaudeSession, ts: number) => ({ type: "tool_start" as const, ts, toolName: s.pendingTool!.name, toolUseId: s.pendingTool!.id, ...(s.pendingTool!.summary ? { toolSummary: s.pendingTool!.summary } : {}) });

function turnStop(s: LiveClaudeSession, cur: StoredSession, t: TranscriptStats, ts: number): AgentEvent {
  const f = detectFollowUp(t.turnEndText);
  return { ...baseOf(s, cur), type: "turn_stop", ts, ...(t.turnEndText ? { message: shorten(t.turnEndText, 120) } : {}), ...(f ? { followUp: f } : {}) };
}

/** Sổ báo bận mà phiên đang rảnh / đã xong: lượt mới, nếu transcript (hoặc sổ) chứng tỏ có việc thật. */
function busyEvents(s: LiveClaudeSession, cur: StoredSession, last: number, now: number, turn: Turn, o: LiveOptions): AgentEvent[] {
  if (cur.state !== "idle" && cur.state !== "done") return [];
  const since = s.busySince;
  if (since === undefined || now - since < HOOK_GRACE_MS) return [];
  const text = (raw: string | undefined) => { const message = taskText(o, raw); return message ? { message } : {}; };
  if (since > last) {
    const t = turn();
    const fresh = (at: number | undefined) => at !== undefined && at >= since - PROMPT_SLACK_MS;
    const typed = fresh(t?.prompt?.at) ? t!.prompt : undefined;
    const prompted = fresh(s.promptedAt);
    // /compact hay lệnh cục bộ cũng làm sổ báo bận mà không có việc gì: chờ bằng chứng, kẻo "Xong" bị lật rồi mất.
    if (!(typed || fresh(t?.noticeAt) || (t?.replyAt ?? 0) >= since || (prompted && !s.transcriptPath))) return [];
    // Gõ muộn hơn hẳn mốc bận (sổ bận từ trước vì việc nền): lượt tính từ lúc gõ, kẻo lượt dò sau coi đó là một prompt nữa.
    const ts = typed && typed.at > since + PROMPT_SLACK_MS ? typed.at : since;
    return [{ ...baseOf(s, cur), type: "prompt", ts, ...(typed || prompted ? text(typed?.text) : { synthetic: true }) }];
  }
  // Phát hiện lúc đang bận nhưng chưa đủ bằng chứng (transcript đứng yên lâu): nay nó được ghi tiếp.
  const writing = s.transcriptMtime !== undefined && s.transcriptMtime > last && now - s.transcriptMtime < LIVE_BUSY_MS;
  if (cur.state !== "idle" || cur.turnStartedAt !== undefined || !writing) return [];
  const raw = turn()?.prompt?.text;
  return [{ ...baseOf(s, cur), type: "prompt", ts: now, synthetic: true, ...(raw ? text(raw) : {}) }];
}

/**
 * Phiên không hook còn ghi "đang chạy" mà transcript có prompt mới hơn lượt đang ghi: gõ tiếp lúc sổ vẫn bận (việc nền), hoặc ngay sau khi
 * lượt trước xong (sổ không kịp đổi). `busySince` không đổi nên chỉ transcript cho biết.
 */
function laterPrompt(s: LiveClaudeSession, cur: StoredSession, last: number, now: number, turn: Turn, o: LiveOptions): AgentEvent | undefined {
  if (cur.host || (cur.state !== "running" && cur.state !== "stale" && cur.state !== "waiting")) return undefined;
  const start = cur.turnStartedAt ?? cur.startedAt;
  if (start === undefined) return undefined;
  const p = turn()?.prompt;
  if (!p || p.at <= start + PROMPT_SLACK_MS || now - p.at < HOOK_GRACE_MS) return undefined;
  const message = taskText(o, p.text);
  // Sự kiện cũ hơn `lastEventAt` bị coi là tới sai thứ tự và không đổi gì: không lùi quá mốc đó.
  return { ...baseOf(s, cur), type: "prompt", ts: Math.max(p.at, last), ...(message ? { message } : {}) };
}

/** Sổ báo đứng ở dấu nhắc: kết lượt còn mở, hoặc dựng lại một lượt ngắn nằm trọn giữa hai lần dò. */
function idleEvents(s: LiveClaudeSession, cur: StoredSession, last: number, now: number, turn: Turn, o: LiveOptions): AgentEvent[] {
  const idle = s.idleSince;
  if (idle === undefined || now - idle < HOOK_GRACE_MS) return [];
  const base = baseOf(s, cur);
  if (cur.state === "idle" || cur.state === "done") {
    const asked = s.promptedAt;
    if (asked === undefined || asked <= last) return [];
    const t = turn();
    const finished = (t?.turnEndAt ?? 0) > asked;
    if (!t || (!finished && !((t.interruptedAt ?? 0) > asked))) return [];
    const message = taskText(o, t.prompt && t.prompt.at >= asked - PROMPT_SLACK_MS ? t.prompt.text : undefined);
    return [
      { ...base, type: "prompt", ts: asked, ...(message ? { message } : {}) },
      finished ? turnStop(s, cur, t, t.turnEndAt!) : { ...base, type: "interrupt", ts: t.interruptedAt! },
    ];
  }
  const open = cur.state === "running" || cur.state === "stale" || (cur.state === "waiting" && cur.waitingPerm === undefined && !cur.waitingAgentId);
  const start = cur.turnStartedAt ?? cur.startedAt ?? last;
  if (!open || idle <= start || cur.subagents?.some((x) => !x.endedAt) || cur.background?.some((x) => !x.expired)) return [];
  const t = turn();
  if (t?.interruptedAt !== undefined && t.interruptedAt >= start) return [{ ...base, type: "interrupt", ts: Math.max(t.interruptedAt, last) }];
  if (t?.turnEndAt !== undefined && t.turnEndAt >= start - END_SLACK_MS) return [turnStop(s, cur, t, Math.max(t.turnEndAt, last))];
  // Lượt dừng mà không hook nào báo và transcript không có dấu: sổ là bằng chứng. Không báo "xong".
  return idle > last && now - idle >= IDLE_GRACE_MS ? [{ ...base, type: "interrupt", ts: now }] : [];
}

/** Công cụ đang chạy theo transcript, cho phiên không có hook nào (phiên có hook: hook lo, không dựng trùng). */
function toolEvents(s: LiveClaudeSession, cur: StoredSession, now: number): AgentEvent[] {
  if (cur.host || !s.openToolIds || !cur.timeline) return [];
  if (cur.state !== "running" && cur.state !== "stale" && cur.state !== "waiting") return [];
  const open = new Set(s.openToolIds);
  const base = baseOf(s, cur);
  const events: AgentEvent[] = cur.timeline
    .filter((i) => i.kind === "tool" && i.open && i.depth === 0 && i.toolUseId && !open.has(i.toolUseId))
    .map((i) => ({ ...base, type: "tool_end", ts: now, toolName: i.toolName, toolUseId: i.toolUseId }));
  if (s.pendingTool && !cur.timeline.some((i) => i.toolUseId === s.pendingTool!.id)) events.push({ ...base, ...toolStart(s, now) });
  return events;
}

/**
 * Sự kiện cho các phiên đang sống: thêm phiên island chưa biết (hoặc nhận lại phiên bị coi là đã kết thúc, PID cũ đã chết), và đối chiếu
 * phiên đã biết với sổ + transcript. `paths` / `titles`: đường transcript và tên phiên bắt được muộn.
 * `tasks`: tên việc của phiên đang thiếu (thấy sau khi đã trả lời, transcript có muộn hoặc đọc chưa hết) — chỉ điền chữ, không đổi trạng thái.
 * `added` (giữ giữa các lượt) để phiên bạn đã xóa không tự hiện lại. `registered` (giữ giữa các lượt): phiên đã từng có trong sổ → lúc bắt đầu vắng (0 = đang có).
 */
export function planLive(list: readonly LiveClaudeSession[], stored: readonly StoredSession[], added: Set<string>, alive: (pid: number) => boolean, now: number, registered: Map<string, number> = new Map(), o: LiveOptions = {}): { events: AgentEvent[]; titles: { id: string; title: string }[]; paths: { id: string; transcriptPath: string }[]; tasks: { id: string; taskTitle: string }[] } {
  const events: AgentEvent[] = [];
  const tasks: { id: string; taskTitle: string }[] = [];
  const titles: { id: string; title: string }[] = [];
  const paths: { id: string; transcriptPath: string }[] = [];
  const byId = new Map(stored.map((s) => [s.id, s]));
  const listed = new Set(list.map((s) => s.sessionId));
  for (const [id, since] of registered) {
    if (listed.has(id)) continue;
    const cur = byId.get(id);
    if (!cur || cur.state === "ended" || cur.envLabel) registered.delete(id);
    // Rời sổ VÀ tiến trình đã thoát thì chắc chắn; còn sống thì chờ GONE_MS rồi mới kết luận.
    else if ((cur.pid !== undefined && !alive(cur.pid)) || (since && now - since >= GONE_MS)) {
      registered.delete(id);
      events.push({ sessionId: id, type: "session_end", source: cur.source, ts: now, inferred: true });
    } else if (!since) registered.set(id, now);
  }
  for (const s of list) {
    registered.set(s.sessionId, 0);
    const cur = byId.get(s.sessionId);
    let read: { stats: TranscriptStats | null | undefined } | undefined;
    const turn: Turn = () => (read ??= { stats: o.turnOf?.(s) }).stats;
    const addTask = () => {
      const raw = turn()?.prompt?.text;
      if (raw) tasks.push({ id: s.sessionId, taskTitle: taskText(o, raw)! });
    };
    // Phiên đã ẩn cũng sống lại (vẫn ẩn): nếu không nó không có trong số "Đã ẩn" và không lấy lại được.
    const revive = cur?.state === "ended" && cur.endedBy === "probe";
    const moved = !!cur && cur.state !== "ended" && cur.pid !== undefined && cur.pid !== s.pid && !alive(cur.pid);
    if (cur && !(revive || moved)) {
      if (cur.state === "ended" || cur.envLabel || (cur.agent ?? "claude") !== "claude") continue;
      if (s.transcriptPath && !cur.transcriptPath) paths.push({ id: cur.id, transcriptPath: s.transcriptPath });
      // Tên đổi trong sổ (bạn đặt / Claude tự đặt): theo, trừ khi transcript đã có tên (hai nguồn sẽ giành nhau).
      if (s.name && s.name !== cur.title && (!cur.title || !s.derivedName) && !turn()?.title) titles.push({ id: cur.id, title: s.name });
      const last = cur.lastEventAt;
      if (last === undefined) continue;
      const next = laterPrompt(s, cur, last, now, turn, o);
      // Vừa dựng lượt mới: phần đối chiếu còn lại xét trên lượt đó (sổ đã nghỉ thì kết luôn trong lượt dò này).
      const seen: StoredSession = next ? { ...cur, state: "running", turnStartedAt: next.ts, lastEventAt: next.ts } : cur;
      const changed = [...(next ? [next] : []), ...(s.busy ? busyEvents(s, seen, seen.lastEventAt!, now, turn, o) : s.other ? [] : idleEvents(s, seen, seen.lastEventAt!, now, turn, o))];
      events.push(...changed);
      if (!cur.taskTitle && !changed.some((e) => e.type === "prompt" && e.message)) addTask();
      // Lượt vừa dựng: công cụ đang mở gắn luôn, không chờ lượt dò sau.
      if (changed.length && s.busy && s.pendingTool && !cur.host) events.push({ ...baseOf(s, cur), ...toolStart(s, now) });
      else if (s.busy || s.other) events.push(...toolEvents(s, cur, now));
      continue;
    }
    if (!cur && added.has(s.sessionId)) continue;
    added.add(s.sessionId);
    // Cùng một tiến trình đổi sang mã phiên khác (/clear, /resume): phiên cũ của nó đã đóng.
    for (const old of stored) {
      if (old.pid !== s.pid || old.state === "ended" || old.envLabel || listed.has(old.id) || old.id.startsWith("cloud-") || (old.agent ?? "claude") !== "claude") continue;
      events.push({ sessionId: old.id, type: "session_end", source: old.source, pid: s.pid, ts: now, inferred: true });
    }
    const base = { sessionId: s.sessionId, source: s.source, pid: s.pid, cwd: s.cwd, ...(s.transcriptPath ? { transcriptPath: s.transcriptPath } : {}) };
    events.push({ ...base, type: "session_start", ts: now });
    let named = !!cur?.taskTitle;
    const fresh = s.transcriptMtime !== undefined && now - s.transcriptMtime < LIVE_BUSY_MS;
    const justBusy = s.busySince !== undefined && now - s.busySince < LIVE_BUSY_MS;
    if ((s.busy && (fresh || justBusy || s.pendingTool)) || (s.other && s.pendingTool)) {
      const raw = o.turnOf && turn()?.prompt?.text;
      const message = raw && o.storePrompt?.() !== false ? promptText(raw) : "";
      events.push({ ...base, type: "prompt", ts: now + 1, synthetic: true, ...(message ? { message } : {}) });
      named ||= !!message;
      // Công cụ còn mở: phiên không bị coi là im lặng, và hook xong công cụ sẽ đóng đúng mục này.
      if (s.pendingTool) events.push({ ...base, ...toolStart(s, now + 2) });
    }
    if (s.name) titles.push({ id: s.sessionId, title: s.name });
    if (!named && o.turnOf) addTask();
  }
  return { events, titles, paths, tasks };
}

import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import type { AgentEvent, AgentState, HostInfo } from "../core/types";
import { codexOrigin } from "./codex";

/**
 * Tìm phiên Codex KHÔNG cần hook: rollout vừa được ghi trong $CODEX_HOME/sessions/YYYY/MM/DD (mọi thư mục ngày, vì luồng cũ
 * mở lại vẫn ghi vào tệp cũ). Chỉ lấy mã phiên, thư mục, originator và loại bản ghi; không giữ, không ghi log nội dung hội thoại.
 */

/** `session_meta` kèm chỉ dẫn hệ thống dài 22–29 KB: đọc dư ra. */
const HEAD_BYTES = 64 * 1024;
const TAIL_BYTES = 256 * 1024;
/** Lượt chưa xong, không có công cụ đang mở mà im quá mức này: không coi là đang chạy. */
export const CODEX_RUNNING_QUIET_MS = 5 * 60_000;
/** Công cụ còn mở (lệnh dài) mà codex còn sống: giữ tối đa bấy lâu. */
export const CODEX_TOOL_OPEN_MAX_MS = 4 * 60 * 60_000;
/** Trần duyệt mỗi lượt: số thư mục ngày và số tệp. */
const MAX_DAYS = 90;
const MAX_FILES = 1500;

export interface CodexRollout {
  sessionId: string;
  cwd: string;
  originator?: string;
  path: string;
  /** Lần ghi cuối (không chỉ mtime của tệp, xem `lastWrite`). */
  mtime: number;
  /** Lượt gần nhất theo bản ghi task_started / task_complete / turn_aborted. */
  turn: "running" | "done" | "aborted" | "none";
  /** Giờ của bản ghi đó. */
  turnAt: number;
  openTool: boolean;
}

function numericDirs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && /^\d+$/.test(e.name)).map((e) => e.name)
      .sort((a, b) => Number(b) - Number(a)).map((n) => join(dir, n));
  } catch { return []; }
}

function slice(path: string, from: number, len: number): string {
  const buf = Buffer.alloc(len);
  const fd = openSync(path, "r");
  try { readSync(fd, buf, 0, len, from); } finally { closeSync(fd); }
  return buf.toString("utf8");
}

interface Meta { sessionId: string; cwd: string; originator?: string }

/** Dòng đầu có thể bị cắt giữa chừng nên đọc bằng mẫu, không JSON.parse cả dòng. Rollout của agent phụ → null. */
export function parseSessionMeta(head: string): Meta | null {
  const first = head.split("\n", 1)[0]!;
  if (!/"type"\s*:\s*"session_meta"/.test(first) || /"source"\s*:\s*\{\s*"subagent"/.test(first)) return null;
  const id = /"id"\s*:\s*"([\w-]{1,128})"/.exec(first)?.[1];
  if (!id) return null;
  let cwd = "";
  try { const m = /"cwd"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(first); if (m) cwd = String(JSON.parse(m[1]!)); } catch { /* thiếu thư mục */ }
  const originator = /"originator"\s*:\s*"([^"\\]{1,64})"/.exec(first)?.[1];
  return { sessionId: id, cwd, ...(originator ? { originator } : {}) };
}

/** Trạng thái lượt trong phần đuôi. `cut`: đuôi không chứa đầu tệp (mốc bắt đầu lượt dài có thể đã trôi khỏi đuôi). */
export function parseTurn(text: string, cut: boolean, mtime: number): { turn: CodexRollout["turn"]; turnAt: number; openTool: boolean } {
  let turn: CodexRollout["turn"] = "none";
  let turnAt = mtime;
  const open = new Set<string>();
  for (const line of text.split("\n")) {
    let j: { timestamp?: string; type?: string; payload?: { type?: string; call_id?: string } };
    try { j = JSON.parse(line); } catch { continue; }
    const type = j?.payload?.type;
    if (!type) continue;
    if (j.type === "response_item") {
      const id = j.payload!.call_id;
      if (id && type.endsWith("_call")) open.add(id);
      else if (id && type.endsWith("_call_output")) open.delete(id);
      continue;
    }
    if (j.type !== "event_msg") continue;
    const next = type === "task_started" ? "running" : type === "task_complete" ? "done" : type === "turn_aborted" ? "aborted" : undefined;
    if (!next) continue;
    turn = next;
    turnAt = Date.parse(j.timestamp ?? "") || mtime;
    open.clear();
  }
  if (turn === "none" && cut) turn = "running";
  return { turn, turnAt, openTool: turn === "running" && open.size > 0 };
}

/**
 * Lần ghi cuối theo hệ thống tệp. App Codex trên Windows giữ rollout mở nên mtime đứng ở lúc mở tệp dù nội dung vẫn được ghi;
 * ctime thì vẫn tăng theo mỗi lần ghi. Chỉ dùng mtime thì lượt mới của phiên cũ bị coi là "đã im lâu".
 */
export const lastWrite = (st: { mtimeMs: number; ctimeMs: number }): number => Math.max(st.mtimeMs, st.ctimeMs);

/** Giờ của bản ghi cuối trong phần đuôi (dòng đang ghi dở vẫn có giờ ở đầu dòng). undefined: đuôi không chứa đầu dòng nào. */
function lastRecordAt(text: string): number | undefined {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const at = Date.parse(/^\{"timestamp":"([^"]{20,40})"/.exec(lines[i]!)?.[1] ?? "");
    if (at > 0) return at;
  }
  return undefined;
}

const cache = new Map<string, { key: string; value: CodexRollout | null }>();

export function readCodexRollout(path: string): CodexRollout | null {
  try {
    const st = statSync(path);
    const key = `${st.size}:${st.mtimeMs}`;
    const hit = cache.get(path);
    if (hit?.key === key) return hit.value;
    const meta = parseSessionMeta(slice(path, 0, Math.min(HEAD_BYTES, st.size)));
    const n = Math.min(TAIL_BYTES, st.size);
    const tail = slice(path, st.size - n, n);
    const mtime = Math.max(st.mtimeMs, lastRecordAt(tail) ?? lastWrite(st));
    const value = meta ? { ...meta, path, mtime, ...parseTurn(tail, st.size > n, mtime) } : null;
    if (cache.size > 200) cache.clear();
    cache.set(path, { key, value });
    return value;
  } catch { return null; }
}

const TURN_MARK = /"(task_started|task_complete|turn_aborted)"/;

/**
 * Phần ghi thêm kể từ lần hỏi trước có bản ghi đổi lượt không (rẻ: chỉ đọc phần mới, không phân tích JSON). `seen` (giữ giữa các lần)
 * chỉ tiến tới hết dòng trọn cuối cùng nên dòng đang ghi dở được đọc lại. Lần đầu, tệp bị ghi lại hay phần mới quá lớn: coi là có.
 */
export function turnMarked(path: string, seen: Map<string, number>): boolean {
  try {
    const size = statSync(path).size;
    const from = seen.get(path);
    if (from === undefined || size < from || size - from > TAIL_BYTES) {
      seen.set(path, size);
      return true;
    }
    const text = slice(path, from, size - from);
    const end = text.lastIndexOf("\n") + 1;
    seen.set(path, from + Buffer.byteLength(text.slice(0, end)));
    return TURN_MARK.test(text.slice(0, end));
  } catch { return false; }
}

/** Rollout sửa từ `since` trở lại đây. */
export function recentRollouts(sessionsDir: string, since: number): CodexRollout[] {
  const out: CodexRollout[] = [];
  let days = 0;
  let files = 0;
  for (const y of numericDirs(sessionsDir)) for (const m of numericDirs(y)) for (const d of numericDirs(m)) {
    if (++days > MAX_DAYS || files >= MAX_FILES) return out;
    let names: string[];
    try { names = readdirSync(d); } catch { continue; }
    for (const name of names) {
      if (!name.startsWith("rollout-") || !name.endsWith(".jsonl")) continue;
      if (++files > MAX_FILES) return out;
      const path = join(d, name);
      try { if (lastWrite(statSync(path)) < since) continue; } catch { continue; }
      // ctime còn đổi khi chỉ đổi thuộc tính tệp: lọc lại theo giờ ghi thật của nội dung.
      const r = readCodexRollout(path);
      if (r && r.mtime >= since) out.push(r);
    }
  }
  return out;
}

export interface CodexStored {
  id: string;
  state: AgentState;
  startedAt: number;
  lastEventAt: number;
  turnStartedAt?: number;
  endedAt?: number;
  endedBy?: "probe";
}

export interface CodexPlanOptions {
  now: number;
  /** false = chắc chắn không còn tiến trình codex: không thêm phiên. */
  codexRunning: boolean | undefined;
  /** Phiên nghỉ chỉ được thêm khi rollout còn mới hơn ngưỡng này (cùng ngưỡng kết thúc phiên im lặng). */
  quietMs: number;
}

/**
 * Sự kiện cho phiên Codex: thêm phiên chưa biết (hoặc bị kết thúc do suy đoán mà rollout lại được ghi), và chốt lượt theo rollout.
 * Khóa là mã phiên, cùng mã hook gửi, nên không đếm đôi. `added` (giữ giữa các lượt) để phiên bạn đã xóa không tự hiện lại.
 */
export function planCodex(rollouts: readonly CodexRollout[], stored: readonly CodexStored[], added: Set<string>, o: CodexPlanOptions): AgentEvent[] {
  const events: AgentEvent[] = [];
  const byId = new Map(stored.map((s) => [s.id, s]));
  // Phiên đã ở trong kho (kể cả do hook thêm) rồi bị bạn xóa khỏi lịch sử: lượt quét sau không được thêm lại.
  for (const s of stored) added.add(s.id);
  // Một mã phiên có nhiều rollout (mở lại): chỉ tin tệp mới nhất.
  const newest = new Map<string, CodexRollout>();
  for (const r of rollouts) if ((newest.get(r.sessionId)?.mtime ?? -1) < r.mtime) newest.set(r.sessionId, r);
  for (const r of newest.values()) {
    const cur = byId.get(r.sessionId);
    const quiet = o.now - r.mtime;
    const running = r.turn === "running" && quiet < (r.openTool ? CODEX_TOOL_OPEN_MAX_MS : CODEX_RUNNING_QUIET_MS);
    const origin = codexOrigin(r.originator);
    const host: HostInfo = { entrypoint: `codex-${origin}`, vscode: origin === "vscode" };
    const base = { sessionId: r.sessionId, source: "codex" as const, agent: "codex" as const, host, cwd: r.cwd, transcriptPath: r.path };
    const revive = cur?.state === "ended" && cur.endedBy === "probe" && r.mtime > (cur.endedAt ?? 0);
    if (!cur || revive) {
      if (o.codexRunning === false || (!cur && added.has(r.sessionId)) || (quiet > o.quietMs && !(running && r.openTool))) continue;
      added.add(r.sessionId);
      const at = Math.min(o.now, revive || !running ? r.mtime : r.turnAt);
      events.push({ ...base, type: "session_start", ts: at });
      if (running) events.push({ ...base, type: "prompt", ts: at + 1, synthetic: true });
      continue;
    }
    if (cur.state === "ended") continue;
    const active = cur.state === "running" || cur.state === "stale" || cur.state === "waiting";
    if ((r.turn === "done" || r.turn === "aborted") && active && r.turnAt > (cur.turnStartedAt ?? cur.startedAt)) {
      events.push({ ...base, type: r.turn === "done" ? "turn_stop" : "interrupt", ts: r.turnAt, inferred: true });
    } else if (running && !active && r.turnAt > cur.lastEventAt) {
      events.push({ ...base, type: "prompt", ts: r.turnAt, synthetic: true });
    }
  }
  return events;
}

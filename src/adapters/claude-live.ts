import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir, uptime } from "node:os";
import { join } from "node:path";
import type { AgentEvent, AgentSource, AgentState } from "../core/types";

/**
 * Sổ phiên đang sống của Claude Code (`<cấu hình>/sessions/<pid>.json`), do chính Claude Code ghi.
 * Hook chỉ cho biết một phiên KHI nó làm gì đó; sổ này cho biết mọi phiên đang mở (VS Code, terminal, app desktop chạy trên máy)
 * nên phiên mở trước island, hoặc đang đứng chờ, không bị thiếu. Trạng thái theo hook; sổ chỉ sửa khi hook đã hụt: báo nghỉ mà phiên
 * còn "đang chạy", hoặc phiên từng có trong sổ nay đã rời sổ.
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
  /** Đường transcript nếu tìm thấy. */
  transcriptPath?: string;
  transcriptMtime?: number;
  /** Công cụ đã gọi mà chưa có kết quả (đang chạy lệnh dài hoặc chờ bạn duyệt). Chỉ tìm khi sổ báo bận. */
  pendingTool?: { id: string; name: string };
}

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

/** Công cụ cuối cùng agent chính đã gọi mà chưa thấy kết quả trong phần đuôi transcript. */
export function pendingToolOf(text: string): { id: string; name: string } | undefined {
  const open = new Map<string, string>();
  for (const line of text.split("\n")) {
    let j: { type?: string; isSidechain?: boolean; message?: { content?: unknown } };
    try { j = JSON.parse(line); } catch { continue; }
    if (!j || j.isSidechain || !Array.isArray(j.message?.content)) continue;
    for (const c of j.message.content as { type?: string; id?: string; name?: string; tool_use_id?: string }[]) {
      if (c?.type === "tool_use" && c.id && c.name) open.set(c.id, c.name);
      else if (c?.type === "tool_result" && c.tool_use_id) open.delete(c.tool_use_id);
    }
  }
  const last = [...open].pop();
  return last ? { id: last[0], name: last[1] } : undefined;
}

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
      const project = join(dir, "projects", projectSlug(cwd));
      const path = join(project, `${sessionId}.jsonl`);
      const busy = status === "busy";
      let extra: Partial<LiveClaudeSession> = {};
      const main = mtimeOf(path);
      if (main) {
        // Agent phụ đang làm thì transcript chính đứng yên: lấy lần ghi mới nhất của cả hai (chỉ duyệt khi cần).
        const newest = busy && Date.now() - main >= LIVE_BUSY_MS / 2 ? newestTranscriptMtime(path, main) : main;
        const pendingTool = busy ? pendingToolOf(tail(path, statSync(path).size)) : undefined;
        extra = { transcriptPath: path, transcriptMtime: newest, ...(pendingTool ? { pendingTool } : {}) };
      }
      const idleSince = status === "idle" && typeof j.statusUpdatedAt === "number" ? { idleSince: j.statusUpdatedAt } : {};
      out.push({ sessionId, pid, cwd, ...(typeof name === "string" && name ? { name: name.slice(0, 120) } : {}), source: sourceOf(entry), busy, ...idleSince, ...extra });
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
}

/** Sổ báo nghỉ lâu hơn mức này (sau sự kiện cuối) mà phiên còn "đang chạy" = Stop đã bị mất. */
export const IDLE_GRACE_MS = 45_000;
/** Vắng mặt trong sổ lâu chừng này mà tiến trình còn sống (một lần đọc có thể trúng lúc tệp đang ghi) = tab đã đóng. */
export const GONE_MS = 1000;

/**
 * Sự kiện cho các phiên đang sống mà island chưa biết, hoặc biết sai (bị coi là đã kết thúc, PID cũ đã chết).
 * `added` (giữ giữa các lượt) để phiên bạn đã xóa không tự hiện lại. `registered` (giữ giữa các lượt): phiên đã từng có trong sổ → lúc bắt đầu vắng (0 = đang có).
 */
export function planLive(list: readonly LiveClaudeSession[], stored: readonly StoredSession[], added: Set<string>, alive: (pid: number) => boolean, now: number, registered: Map<string, number> = new Map()): { events: AgentEvent[]; titles: { id: string; title: string }[] } {
  const events: AgentEvent[] = [];
  const titles: { id: string; title: string }[] = [];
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
    // Lượt dừng mà không hook nào báo và transcript không có dấu: sổ là bằng chứng. Không báo "xong".
    if (cur && (cur.state === "running" || cur.state === "stale") && s.idleSince !== undefined && cur.lastEventAt !== undefined
      && s.idleSince > cur.lastEventAt && now - s.idleSince >= IDLE_GRACE_MS
      && !cur.subagents?.some((x) => !x.endedAt) && !cur.background?.some((x) => !x.expired)) {
      events.push({ sessionId: s.sessionId, type: "interrupt", source: cur.source, ts: now, inferred: true });
    }
    // Phiên đã ẩn cũng sống lại (vẫn ẩn): nếu không nó không có trong số "Đã ẩn" và không lấy lại được.
    const revive = cur?.state === "ended" && cur.endedBy === "probe";
    const moved = !!cur && cur.state !== "ended" && cur.pid !== undefined && cur.pid !== s.pid && !alive(cur.pid);
    if (cur ? !(revive || moved) : added.has(s.sessionId)) continue;
    added.add(s.sessionId);
    // Cùng một tiến trình đổi sang mã phiên khác (/clear, /resume): phiên cũ của nó đã đóng.
    for (const old of stored) {
      if (old.pid !== s.pid || old.state === "ended" || old.envLabel || listed.has(old.id) || old.id.startsWith("cloud-") || (old.agent ?? "claude") !== "claude") continue;
      events.push({ sessionId: old.id, type: "session_end", source: old.source, pid: s.pid, ts: now, inferred: true });
    }
    const base = { sessionId: s.sessionId, source: s.source, pid: s.pid, cwd: s.cwd, ...(s.transcriptPath ? { transcriptPath: s.transcriptPath } : {}) };
    events.push({ ...base, type: "session_start", ts: now });
    const fresh = s.transcriptMtime !== undefined && now - s.transcriptMtime < LIVE_BUSY_MS;
    if (s.busy && (fresh || s.pendingTool)) {
      events.push({ ...base, type: "prompt", ts: now + 1, synthetic: true });
      // Công cụ còn mở: phiên không bị coi là im lặng, và hook xong công cụ sẽ đóng đúng mục này.
      if (s.pendingTool) events.push({ ...base, type: "tool_start", ts: now + 2, toolName: s.pendingTool.name, toolUseId: s.pendingTool.id });
    }
    if (s.name) titles.push({ id: s.sessionId, title: s.name });
  }
  return { events, titles };
}

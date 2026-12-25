import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir, uptime } from "node:os";
import { join } from "node:path";
import type { AgentEvent, AgentSource, AgentState } from "../core/types";

/**
 * Sổ phiên đang sống của Claude Code (`<cấu hình>/sessions/<pid>.json`), do chính Claude Code ghi.
 * Hook chỉ cho biết một phiên KHI nó làm gì đó; sổ này cho biết mọi phiên đang mở (VS Code, terminal, app desktop chạy trên máy)
 * nên phiên mở trước island, hoặc đang đứng chờ, không bị thiếu. Chỉ dùng để THÊM phiên chưa biết; trạng thái sau đó vẫn theo hook.
 */
export interface LiveClaudeSession {
  sessionId: string;
  pid: number;
  cwd: string;
  name?: string;
  source: AgentSource;
  busy: boolean;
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
        const subs = join(project, sessionId, "subagents");
        // Agent phụ đang làm thì transcript chính đứng yên: lấy lần ghi mới nhất của cả hai.
        const newest = safeDir(subs).reduce((m, s) => Math.max(m, mtimeOf(join(subs, s))), main);
        const pendingTool = busy ? pendingToolOf(tail(path, statSync(path).size)) : undefined;
        extra = { transcriptPath: path, transcriptMtime: newest, ...(pendingTool ? { pendingTool } : {}) };
      }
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
}

/**
 * Sự kiện cho các phiên đang sống mà island chưa biết, hoặc biết sai (bị coi là đã kết thúc, PID cũ đã chết).
 * `added` (giữ giữa các lượt) để phiên bạn đã xóa không tự hiện lại.
 */
export function planLive(list: readonly LiveClaudeSession[], stored: readonly StoredSession[], added: Set<string>, alive: (pid: number) => boolean, now: number): { events: AgentEvent[]; titles: { id: string; title: string }[] } {
  const events: AgentEvent[] = [];
  const titles: { id: string; title: string }[] = [];
  const byId = new Map(stored.map((s) => [s.id, s]));
  const listed = new Set(list.map((s) => s.sessionId));
  for (const s of list) {
    const cur = byId.get(s.sessionId);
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

import { basename } from "./path";
import {
  type AgentEvent,
  type Session,
  type TimelineItem,
  MAX_SEEN,
  MAX_TIMELINE,
} from "./types";

/**
 * Reducer thuần: (phiên | undefined, sự kiện) -> phiên mới.
 * - Idempotent: loại trùng theo (ts, type, tool) và không đổi trạng thái bằng sự kiện cũ hơn lastEventAt.
 * - Chịu lỗi: trường thiếu dùng mặc định.
 * Không phụ thuộc Electron.
 */
export function reduce(prev: Session | undefined, e: AgentEvent): Session {
  const key = `${e.ts}|${e.type}|${e.toolUseId ?? e.toolName ?? ""}|${e.agentId ?? ""}`;
  if (prev?.seen.includes(key)) return prev;

  const s: Session = prev ? clone(prev) : fresh(e);
  s.seen.push(key);
  if (s.seen.length > MAX_SEEN) s.seen.splice(0, s.seen.length - MAX_SEEN);

  // Bổ sung metadata nếu trước đó thiếu.
  if (e.cwd && (!s.cwd || s.cwd === "")) {
    s.cwd = e.cwd;
    s.projectName = basename(e.cwd);
  }
  if (e.pid && !s.pid) s.pid = e.pid;
  if (e.transcriptPath && !s.transcriptPath) s.transcriptPath = e.transcriptPath;
  if (e.source !== "unknown" && s.source === "unknown") s.source = e.source;
  if (e.host && !s.host) s.host = e.host;
  if (e.agent && !s.agent) s.agent = e.agent;
  if (e.envLabel && !s.envLabel) s.envLabel = e.envLabel;

  const stale = e.ts < s.lastEventAt; // đến sai thứ tự
  const timelineOnly = stale;

  switch (e.type) {
    case "session_start":
      if (!timelineOnly && !prev) s.state = "idle";
      break;

    case "prompt":
      if (!timelineOnly) {
        s.state = "running";
        s.turnStartedAt = e.ts;
        s.doneAt = undefined;
        s.waitingMessage = undefined;
        s.currentAction = undefined;
        if (e.message) s.taskTitle = e.message;
      }
      addItem(s, { kind: "prompt", ts: e.ts, label: e.message ?? "(prompt)", depth: 0 }, e);
      break;

    case "tool_start": {
      const depth = e.agentId ? 1 : 0;
      const label = [e.toolName, e.toolSummary].filter(Boolean).join(": ") || "tool";
      if (!timelineOnly) {
        s.state = "running"; // quay lại running sau waiting
        s.waitingMessage = undefined;
        s.currentAction = label;
        s.doneAt = undefined;
        if (!s.turnStartedAt) s.turnStartedAt = e.ts;
      }
      s.stats.toolCalls += 1;
      if (isEdit(e.toolName)) {
        if (e.toolLink) {
          const files = (s.stats.editedFiles ??= []);
          if (!files.includes(e.toolLink) && files.length < 500) files.push(e.toolLink);
          s.stats.filesEdited = files.length;
        } else s.stats.filesEdited += 1;
      }
      addItem(s, { kind: "tool", ts: e.ts, label, toolName: e.toolName, toolUseId: e.toolUseId, ...(e.toolLink ? { link: e.toolLink } : {}), depth, open: true }, e);
      break;
    }

    case "tool_end": {
      const item = e.toolUseId ? s.timeline.find((t) => t.toolUseId === e.toolUseId) : undefined;
      if (item) {
        item.endTs = e.durationMs ? item.ts + e.durationMs : e.ts;
        item.ok = e.ok;
        item.open = false;
      } else {
        const depth = e.agentId ? 1 : 0;
        const label = [e.toolName, e.toolSummary].filter(Boolean).join(": ") || "tool";
        addItem(s, { kind: "tool", ts: e.ts, endTs: e.ts, label, toolName: e.toolName, toolUseId: e.toolUseId, ok: e.ok, depth }, e);
      }
      if (!timelineOnly && s.state !== "done" && s.state !== "ended") {
        // Đang chờ duyệt: tool kết thúc mà không còn tool nào đang mở nghĩa là yêu cầu đã được trả lời
        // (tool được duyệt đã chạy xong). Còn tool mở (chính tool đang chờ duyệt) thì vẫn giữ "chờ".
        if (s.state !== "waiting" || !s.timeline.some((t) => t.open)) { s.state = "running"; s.waitingMessage = undefined; }
      }
      break;
    }

    case "notification":
      // Chỉ những thông báo cần người dùng mới chuyển waiting.
      if (!timelineOnly && needsUser(e.notificationType) && s.state !== "ended") {
        s.state = "waiting";
        s.waitingMessage = e.message;
      }
      addItem(s, { kind: "notification", ts: e.ts, label: e.message ?? e.notificationType ?? "thông báo", depth: 0 }, e);
      break;

    case "turn_stop":
      if (!timelineOnly && s.state !== "ended") {
        s.state = "done";
        s.doneAt = e.ts;
        s.currentAction = undefined;
        s.waitingMessage = undefined;
        closeOpenItems(s, e.ts);
      }
      addItem(s, { kind: "stop", ts: e.ts, label: e.message ? `Xong: ${e.message}` : "Xong lượt", depth: 0 }, e);
      break;

    case "interrupt":
      // Người dùng nhấn Esc: không phải "done", chỉ quay về idle.
      if (!timelineOnly && s.state !== "ended") {
        s.state = "idle";
        s.currentAction = undefined;
        s.waitingMessage = undefined;
        closeOpenItems(s, e.ts);
      }
      addItem(s, { kind: "interrupt", ts: e.ts, label: "Bị ngắt", depth: 0 }, e);
      break;

    case "subagent_start":
      if (e.agentId && !s.subagents.some((x) => x.id === e.agentId)) {
        s.subagents.push({ id: e.agentId, type: e.agentType, startedAt: e.ts });
      }
      addItem(s, { kind: "subagent", ts: e.ts, label: `Subagent ${e.agentType ?? ""} bắt đầu`.trim(), depth: 1, open: true }, e);
      break;

    case "subagent_stop": {
      const sub = s.subagents.find((x) => x.id === e.agentId);
      if (sub) sub.endedAt = e.ts;
      const open = s.timeline.find((t) => t.kind === "subagent" && t.open && t.label.startsWith("Subagent"));
      if (open) {
        open.open = false;
        open.endTs = e.ts;
      }
      addItem(s, { kind: "subagent", ts: e.ts, label: `Subagent ${e.agentType ?? ""} xong`.trim(), depth: 1 }, e);
      // Giữ nguyên trạng thái phiên.
      break;
    }

    case "session_end":
      s.state = "ended";
      s.endedAt = e.ts;
      s.currentAction = undefined;
      s.waitingMessage = undefined;
      closeOpenItems(s, e.ts);
      break;
  }

  if (e.title) s.title = e.title;
  if (e.ts > s.lastEventAt) s.lastEventAt = e.ts;
  return s;
}

/** Chuyển trạng thái do đồng hồ (không có sự kiện hook): stale / ended. */
export interface Probe {
  now: number;
  staleMs: number;
  /** true/false nếu biết; undefined nếu không có pid. */
  pidAlive?: boolean;
  /** mtime transcript, nếu đọc được. */
  transcriptMtime?: number;
}

/** Sai lệch cho phép giữa đồng hồ của hook và của app trước khi coi là đồng hồ đã lùi. */
export const CLOCK_SKEW_MS = 60_000;
/** Chờ duyệt mà không biết PID: sau staleMs x hệ số này không có dấu hiệu sống thì coi là stale. */
const WAITING_STALE_FACTOR = 10;

export function tick(s: Session, p: Probe): Session {
  if (s.state === "ended") return s;
  // Đồng hồ máy lùi lại (NTP, đổi giờ tay): lastEventAt ở tương lai làm mọi sự kiện mới bị coi là "cũ"
  // và phiên không bao giờ stale. Đưa về hiện tại.
  if (s.lastEventAt > p.now + CLOCK_SKEW_MS) s = { ...s, lastEventAt: p.now };
  if (p.pidAlive === false) {
    const n = clone(s);
    n.state = "ended";
    n.endedAt = n.endedAt ?? p.now;
    n.currentAction = undefined;
    closeOpenItems(n, p.now);
    return n;
  }
  // Transcript vừa được ghi thì phiên vẫn đang làm việc dù hook im.
  const lastSign = Math.max(s.lastEventAt, p.transcriptMtime ?? 0);
  // Tool còn mở (Bash/build dài): PID sống thì không stale; không rõ PID thì ngưỡng x10.
  const toolOpen = s.timeline.some((t) => t.open);
  const staleMs = toolOpen ? (p.pidAlive === true ? Infinity : p.staleMs * 10) : p.staleMs;
  // Chờ duyệt: PID sống thì chờ bao lâu cũng được; không biết PID thì không được kẹt "chờ bạn" mãi.
  if (s.state === "waiting" && p.pidAlive !== true && p.now - lastSign > p.staleMs * WAITING_STALE_FACTOR) {
    const n = clone(s);
    n.state = "stale";
    n.waitingMessage = undefined;
    return n;
  }
  if (s.state === "running" && p.now - lastSign > staleMs) {
    const n = clone(s);
    n.state = "stale";
    return n;
  }
  if (s.state === "stale" && p.now - lastSign <= staleMs) {
    const n = clone(s);
    n.state = "running";
    return n;
  }
  return s;
}

function fresh(e: AgentEvent): Session {
  const cwd = e.cwd ?? "";
  return {
    id: e.sessionId,
    projectName: cwd ? basename(cwd) : "(không rõ)",
    cwd,
    source: e.source,
    state: "idle",
    pid: e.pid,
    transcriptPath: e.transcriptPath,
    startedAt: e.ts,
    lastEventAt: 0,
    timeline: [],
    subagents: [],
    stats: { toolCalls: 0, filesEdited: 0 },
    host: e.host,
    seen: [],
  };
}

function clone(s: Session): Session {
  return { ...s, timeline: s.timeline.map((t) => ({ ...t })), subagents: s.subagents.map((x) => ({ ...x })), stats: { ...s.stats }, seen: [...s.seen] };
}

let counter = 0;
function addItem(s: Session, it: Omit<TimelineItem, "id">, _e: AgentEvent) {
  // Phiên đã kết thúc: không để lại mục "đang chạy" không bao giờ đóng.
  const item = s.state === "ended" && it.open ? { ...it, open: false, endTs: it.endTs ?? it.ts } : it;
  s.timeline.push({ ...item, id: `${it.ts}-${counter++}` });
  // Giữ theo thứ tự thời gian dù sự kiện đến muộn.
  s.timeline.sort((a, b) => a.ts - b.ts);
  if (s.timeline.length > MAX_TIMELINE) s.timeline.splice(0, s.timeline.length - MAX_TIMELINE);
}

function closeOpenItems(s: Session, ts: number) {
  for (const t of s.timeline) if (t.open) { t.open = false; t.endTs = t.endTs ?? ts; }
}

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const isEdit = (t?: string) => !!t && EDIT_TOOLS.has(t);

/**
 * permission_prompt / elicitation / agent_needs_input cần người dùng.
 * idle_prompt ("Claude đang chờ bạn" ~60 s sau khi xong) bị bỏ qua: phiên đã done/idle rồi.
 */
function needsUser(t?: string): boolean {
  if (!t) return true; // thông báo không phân loại: coi như cần xem
  return t === "permission_prompt" || t === "elicitation_dialog" || t === "elicitation_url_dialog" || t === "agent_needs_input";
}

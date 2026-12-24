import { isBackgroundSession } from "../core/agent-identity";
import type { AgentSource, AgentState, SessionView } from "../core/types";
import type { Key } from "./i18n";

export const STATE_KEY = { idle: "idle", running: "running", waiting: "waiting", done: "done", stale: "stale", ended: "ended" } as const;
export const SOURCE_LABEL: Record<AgentSource, string> = { cli: "CLI", vscode: "VS Code", desktop: "Desktop", codex: "Codex", unknown: "?" };
export const STATE_COLOR: Record<AgentState, string> = {
  running: "#4aa3ff", waiting: "#ffb020", done: "#3ddc84", idle: "#8a8a93", stale: "#e8d36a", ended: "#767680",
};
export const ACTIVE_ORDER: AgentState[] = ["waiting", "running", "stale", "done", "idle"];

export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

export const ago = (ms: number) => (ms < 60_000 ? "vừa xong" : `${Math.round(ms / 60_000)} phút trước`);

/** Thời gian đã chạy: từ đầu lượt hiện tại khi đang làm; nếu không thì từ khi bắt đầu phiên. */
export function elapsed(s: SessionView, now: number): string {
  if (s.state === "running" || s.state === "waiting" || s.state === "stale") return duration(now - (s.turnStartedAt ?? s.startedAt));
  if (s.state === "done" && s.doneAt && s.turnStartedAt) return duration(s.doneAt - s.turnStartedAt);
  if (s.state === "ended") return ago(now - (s.endedAt ?? s.lastEventAt));
  return duration(now - s.startedAt);
}

export function actionText(s: SessionView, now: number, t: (k: Key) => string): string {
  switch (s.state) {
    case "running": return s.currentAction ?? t("thinking");
    case "waiting": return s.waitingMessage ? waitingText(s.waitingMessage, t) : t("needsYou");
    case "done": return s.taskTitle ?? t("doneTurn");
    case "stale": return `${t("stale")}: ${Math.max(1, Math.round((now - s.lastEventAt) / 60_000))} min`;
    case "ended": return t("closed");
    default: return s.title ?? s.taskTitle ?? t("ready");
  }
}

/** Lời chờ do island dựng là "Xin quyền: <công cụ>": dịch phần đầu theo ngôn ngữ (bản lưu giữ nguyên vì reducer còn đọc lại). */
function waitingText(message: string, t: (k: Key) => string): string {
  const tool = /^Xin quyền:\s*(.*)$/s.exec(message)?.[1];
  if (tool === undefined) return message;
  return tool && tool !== "AskUserQuestion" && tool !== "ExitPlanMode" ? `${t("needsYou")}: ${tool}` : t("needsYou");
}

/** Phiên được đếm trên viên thuốc (cùng quy ước bảng agent): bỏ đã đóng, ẩn, chạy nền (trừ khi đang chờ bạn) và lượt xong đã xem. */
export function countedSessions(sessions: SessionView[]): SessionView[] {
  return sessions.filter((s) => s.state !== "ended" && !s.hidden
    && (s.state === "waiting" || !isBackgroundSession(s))
    && !(s.state === "done" && s.seenAt !== undefined && s.seenAt >= (s.doneAt ?? s.lastEventAt)));
}

export function counts(sessions: SessionView[]): Array<[AgentState, number]> {
  const live = countedSessions(sessions);
  return ACTIVE_ORDER.map((st) => [st, live.filter((s) => s.state === st).length] as [AgentState, number]).filter(([, n]) => n > 0);
}

export function tokens(n?: number): string {
  if (n === undefined) return "—";
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

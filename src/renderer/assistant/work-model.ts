import type { AgentRunState, AgentRunView } from "../../core/agent-mode";
import type { WtKey } from "./work-i18n";

/** Hàm thuần của giao diện "Chế độ làm việc" (không React): dễ kiểm thử. */

export const isActiveState = (s: AgentRunState): boolean => s === "starting" || s === "running" || s === "waiting" || s === "followup";
export const isEndedState = (s: AgentRunState): boolean => s === "done" || s === "error" || s === "stopped";

export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

export const stateKey = (s: AgentRunState): WtKey => ({ idle: "stStarting", starting: "stStarting", running: "stRunning", waiting: "stWaiting", followup: "stFollowup", done: "stDone", error: "stError", stopped: "stStopped" } as const)[s];

const NOTE: Record<string, WtKey> = {
  "cu-declined": "noteCuDeclined", "cu-unavailable": "noteCuUnavailable", "codex-ask-readonly": "noteCodexAsk", "codex-no-escalation": "noteCodexNoEsc",
  "provider-fallback": "noteFallback", "api-billed": "noteApi", rate_limited: "noteRate",
  "stop-steps": "noteStopSteps", "stop-minutes": "noteStopMinutes", "stop-screenshots": "noteStopScreenshots", "stop-tokens": "noteStopTokens", "stop-cost": "noteStopCost", "stop-quit": "noteStopQuit",
};
export const noteKey = (code: string): WtKey | null => NOTE[code] ?? null;

const START_FAIL: Record<string, WtKey> = {
  disabled: "startFail_disabled", busy: "startFail_busy", "empty-task": "startFail_empty", "bad-cwd": "startFail_cwd", "cwd-broad": "startFail_broad",
  "no-provider": "startFail_provider", "unsafe-args": "startFail_unsafe", "spawn-failed": "startFail_spawn", "api-not-ready": "startFail_api",
};
export const startFailKey = (code: string): WtKey => START_FAIL[code] ?? "startFail_generic";

const ERR: Record<string, WtKey> = { not_logged_in: "errNotLoggedIn", rate_limited: "errRate", not_installed: "errNotInstalled" };
export const errorKey = (code: string): WtKey => ERR[code] ?? "errFailed";

/** Mô tả ngắn nhà cung cấp + lý do để hiện cạnh tên. */
export function providerLine(v: Pick<AgentRunView, "provider" | "providerReason">): { name: WtKey; reason: WtKey } {
  const name: WtKey = v.provider === "claude" ? "pClaude" : v.provider === "codex" ? "pCodex" : "pApi";
  const reason: WtKey = v.providerReason === "manual" ? "reasonManual" : v.providerReason === "claude-unavailable" ? "reasonFallback" : v.providerReason === "api" ? "reasonApi" : "reasonClaude";
  return { name, reason };
}

/** Nhật ký phiên dạng văn bản (đã làm sạch ở main) để sao chép. */
export function logText(v: AgentRunView): string {
  const lines = [`# ${v.task}`, `provider=${v.provider} level=${v.level} cwd=${v.cwd}`, ""];
  for (const i of v.items) {
    if (i.k === "user") lines.push(`> ${i.text}`);
    else if (i.k === "text") lines.push(i.text);
    else if (i.k === "tool") lines.push(`[${i.tool}] ${i.summary} (${i.status})${i.result ? `: ${i.result}` : ""}`);
    else if (i.k === "perm") lines.push(`[perm] ${i.tool}: ${i.summary} (${i.state})`);
    else lines.push(`[${i.code}] ${i.text}`);
  }
  if (v.summary) lines.push("", `== ${v.summary}`);
  return lines.join("\n");
}

/** Giọng nói không bao giờ được duyệt hành động nguy hiểm (core/voice-intent.ts `voiceConfirmable` áp cho đề xuất; ở đây áp cho thẻ quyền). */
export const voiceApprovable = (p: { danger: boolean }): boolean => !p.danger;

/** Câu đọc to khi xong việc (ngắn, không markdown). */
export function spokenSummary(v: AgentRunView, maxChars = 280): string {
  const t = (v.summary ?? "").replace(/[`*_#>]/g, "").replace(/\s+/g, " ").trim();
  return t.length <= maxChars ? t : `${t.slice(0, maxChars - 1)}…`;
}

/**
 * Renderer → main: những điều CHỈ renderer biết và lõi Island thông minh cần (ghim, trợ lý đang nói chuyện trực tiếp...).
 * Thuần, không import electron. Kênh IPC `orb:report` (xem NOTES/ux-smart-ui.md). Tham số IPC luôn là `unknown` → kiểm chặt ở đây.
 */
import type { SmartAssistantState } from "./smart-types";

export interface OrbReport {
  /** Island đang được ghim (cứng hoặc mềm). */
  pinned: boolean;
  /** Island đang bung (pill/thông báo = false). */
  expanded: boolean;
  /** Phiên nói chuyện trực tiếp với trợ lý đang chạy (mic mở / đang trả lời) — kể cả khi island đã thu về orb. */
  assistantLive: boolean;
  /** Pha hiện tại của trợ lý (nghe/nói/nghĩ), theo tín hiệu thật từ giao diện trợ lý. */
  assistant: SmartAssistantState;
  /** Chế độ renderer đang hiển thị (orb đã vẽ xong chưa). */
  orbShown: boolean;
}

const ASSISTANT: readonly string[] = ["idle", "listening", "speaking", "thinking"];

export const DEFAULT_ORB_REPORT: OrbReport = { pinned: false, expanded: false, assistantLive: false, assistant: "idle", orbShown: false };

/** Kiểm chặt dữ liệu từ renderer: sai kiểu/khóa lạ → null (từ chối). */
export function parseOrbReport(v: unknown): OrbReport | null {
  if (!v || typeof v !== "object" || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype) return null;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length > 5 || keys.some((k) => !(k in DEFAULT_ORB_REPORT))) return null;
  const bool = (k: keyof OrbReport) => { const x = o[k]; return x === undefined ? DEFAULT_ORB_REPORT[k] === true : x === true ? true : x === false ? false : null; };
  const pinned = bool("pinned"), expanded = bool("expanded"), assistantLive = bool("assistantLive"), orbShown = bool("orbShown");
  if (pinned === null || expanded === null || assistantLive === null || orbShown === null) return null;
  const a = o.assistant === undefined ? "idle" : o.assistant;
  if (typeof a !== "string" || !ASSISTANT.includes(a)) return null;
  return { pinned, expanded, assistantLive, orbShown, assistant: a as SmartAssistantState };
}

export const sameOrbReport = (a: OrbReport, b: OrbReport) =>
  a.pinned === b.pinned && a.expanded === b.expanded && a.assistantLive === b.assistantLive && a.assistant === b.assistant && a.orbShown === b.orbShown;

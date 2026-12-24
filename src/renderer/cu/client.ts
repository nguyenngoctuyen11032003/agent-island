// Máy khách IPC `cu:*` (gói h-cu). Bọc window.island.cu; mọi lời gọi lỗi/chưa nối → giá trị rỗng an toàn (giao diện không vỡ).
import type { CuAuditRecord, CuControlView, CuStartResult, CuStatusView, SessionLevel } from "../../core/cu/types";

type Bridge = { invoke<T = unknown>(name: string, ...args: unknown[]): Promise<T>; on(event: string, cb: (data: unknown) => void): () => void };
const bridge = (): Bridge | null => (typeof window !== "undefined" ? ((window as unknown as { island?: { cu?: Bridge } }).island?.cu ?? null) : null);

async function call<T>(name: string, fallback: T, ...args: unknown[]): Promise<T> {
  const b = bridge();
  if (!b) return fallback;
  try { return (await b.invoke<T>(name, ...args)) ?? fallback; } catch { return fallback; }
}
function listen(event: string, cb: (data: unknown) => void): () => void {
  const b = bridge();
  return b ? b.on(event, cb) : () => undefined;
}

export const cuClient = {
  status: () => call<CuStatusView | null>("status", null),
  controlStatus: () => call<CuControlView | null>("control-status", null),
  start: (o: { level?: SessionLevel }) => call<CuStartResult>("session-start", { ok: false, reason: "unsupported", message: "" }, o),
  stop: () => call<CuStatusView | null>("session-stop", null),
  /** Dừng MỌI thứ: điều khiển máy, việc đang chạy/xếp hàng và câu trả lời (bấm bong bóng chat). */
  stopAll: () => call<CuStatusView | null>("stop-all", null),
  approve: (id: string, decision: "allow" | "deny") => call<boolean>("approve", false, { id, decision }),
  voiceHint: (id: string, on: boolean) => call<boolean>("voice-hint", false, { id, on }),
  auditList: (limit = 100) => call<CuAuditRecord[] | null>("audit-list", null, { limit }),
  auditClear: () => call<boolean>("audit-clear", false),
  onState: (cb: (s: CuStatusView) => void): (() => void) => listen("state", (d) => { if (d && typeof d === "object") cb(d as CuStatusView); }),
  onControl: (cb: (v: CuControlView) => void): (() => void) => listen("control", (d) => { if (d && typeof d === "object") cb(d as CuControlView); }),
  /** Vừa dừng hết (bong bóng chat, phím dừng khẩn cấp, Esc hai lần): ngắt đọc to và mic. */
  onStoppedAll: (cb: () => void): (() => void) => listen("stopped-all", () => cb()),
};

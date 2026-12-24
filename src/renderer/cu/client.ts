// Máy khách IPC `cu:*` (gói h-cu). Bọc window.island.cu; mọi lời gọi lỗi/chưa nối → giá trị rỗng an toàn (giao diện không vỡ).
import type { CuAuditRecord, CuStartResult, CuStatusView, SessionLevel } from "../../core/cu/types";
import type { CuOverlayStatus } from "./model";

type Bridge = { invoke<T = unknown>(name: string, ...args: unknown[]): Promise<T>; on(event: string, cb: (data: unknown) => void): () => void };
const bridge = (): Bridge | null => (typeof window !== "undefined" ? ((window as unknown as { island?: { cu?: Bridge } }).island?.cu ?? null) : null);

async function call<T>(name: string, fallback: T, ...args: unknown[]): Promise<T> {
  const b = bridge();
  if (!b) return fallback;
  try { return (await b.invoke<T>(name, ...args)) ?? fallback; } catch { return fallback; }
}

export const cuClient = {
  status: () => call<CuOverlayStatus | null>("status", null),
  start: (o: { level?: SessionLevel; minutes?: number }) => call<CuStartResult>("session-start", { ok: false, reason: "unsupported", message: "" }, o),
  stop: () => call<CuStatusView | null>("session-stop", null),
  extend: (minutes: number) => call<CuStatusView | null>("session-extend", null, { minutes }),
  approve: (id: string, decision: "allow" | "deny") => call<boolean>("approve", false, { id, decision }),
  voiceHint: (id: string, on: boolean) => call<boolean>("voice-hint", false, { id, on }),
  auditList: (limit = 100) => call<CuAuditRecord[] | null>("audit-list", null, { limit }),
  auditClear: () => call<boolean>("audit-clear", false),
  onState: (cb: (s: CuOverlayStatus) => void): (() => void) => { const b = bridge(); return b ? b.on("state", (d) => { if (d && typeof d === "object") cb(d as CuOverlayStatus); }) : () => undefined; },
};

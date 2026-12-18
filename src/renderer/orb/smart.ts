import { useEffect, useState } from "react";
import { DEFAULT_SMART_STATE, type SmartAssistantState, type SmartMode, type SmartReason, type SmartState } from "../../core/smart-types";

/**
 * Trạng thái Island thông minh phía renderer (hợp đồng src/core/smart-types.ts, kênh `smart:*` của ux-smart-core).
 * - `smart:state` (main → renderer) cập nhật; `smart:get` đọc lần đầu; `smart:expand` khi người dùng bấm Orb.
 * - Chưa có namespace `smart` trong preload (người tích hợp chưa nối) → luôn "normal", không lỗi.
 * - Sự kiện cửa sổ `ai:smart-preview` (detail: Partial<SmartState>) chỉ để XEM THỬ/kiểm thử giao diện bằng CDP: nó đổi trạng thái hiển thị
 *   của chính cửa sổ này, không đi qua IPC và không làm gì ngoài việc vẽ.
 */
const MODES: readonly string[] = ["normal", "orb", "hidden"];
const REASONS: readonly string[] = ["none", "game", "capture", "assistant-unpinned", "fullscreen", "user"];
const ASSISTANT: readonly string[] = ["idle", "listening", "speaking", "thinking"];

/** Kiểm chặt dữ liệu từ main (hoặc xem thử): sai dạng → giữ phần mặc định, không bao giờ ném lỗi. */
export function parseSmartState(v: unknown, base: SmartState = DEFAULT_SMART_STATE): SmartState {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ...base };
  const o = v as Record<string, unknown>;
  const s = (k: string, list: readonly string[], d: string) => (typeof o[k] === "string" && list.includes(o[k] as string) ? (o[k] as string) : d);
  const lvl = typeof o.level === "number" && Number.isFinite(o.level) ? Math.min(1, Math.max(0, o.level)) : base.level;
  const att = typeof o.attention === "number" && Number.isFinite(o.attention) ? Math.min(4, Math.max(0, Math.round(o.attention))) : base.attention;
  return {
    mode: s("mode", MODES, base.mode) as SmartMode,
    reason: s("reason", REASONS, base.reason) as SmartReason,
    captureProtected: typeof o.captureProtected === "boolean" ? o.captureProtected : base.captureProtected,
    assistant: s("assistant", ASSISTANT, base.assistant) as SmartAssistantState,
    level: lvl,
    attention: att as SmartState["attention"],
  };
}

const same = (a: SmartState, b: SmartState) => a.mode === b.mode && a.reason === b.reason && a.captureProtected === b.captureProtected && a.assistant === b.assistant && a.attention === b.attention && Math.abs(a.level - b.level) < 0.02;

type SmartBridge = { invoke<T = unknown>(name: string, ...a: unknown[]): Promise<T>; on(event: string, cb: (d: unknown) => void): () => void };
const bridge = (): SmartBridge | null => ((window as unknown as { island?: { smart?: SmartBridge } }).island?.smart) ?? null;

/** Báo main: người dùng bấm Orb để bung lại. Không có cầu nối thì bỏ qua (renderer vẫn tự bung bằng ghi đè cục bộ). */
export function smartExpand(): void { try { void bridge()?.invoke("expand").catch(() => undefined); } catch { /* chưa nối */ } }

export function useSmartState(): SmartState {
  const [s, setS] = useState<SmartState>(DEFAULT_SMART_STATE);
  useEffect(() => {
    let alive = true;
    const apply = (v: unknown, base?: SmartState) => setS((p) => { const n = parseSmartState(v, base ?? p); return same(p, n) ? p : n; });
    const b = bridge();
    const off = b ? b.on("state", (d) => { if (alive) apply(d, DEFAULT_SMART_STATE); }) : () => undefined;
    if (b) void b.invoke("get").then((d) => { if (alive) apply(d, DEFAULT_SMART_STATE); }, () => undefined);
    const preview = (e: Event) => { if (alive) apply((e as CustomEvent).detail); };
    window.addEventListener("ai:smart-preview", preview);
    return () => { alive = false; off(); window.removeEventListener("ai:smart-preview", preview); };
  }, []);
  return s;
}

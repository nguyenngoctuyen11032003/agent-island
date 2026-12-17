import { useCallback, useEffect, useRef, useState } from "react";

type Invoke = (ch: string, ...args: unknown[]) => Promise<unknown>;
interface InputBridge { invoke?: (name: string, ...args: unknown[]) => Promise<unknown>; on?: (event: string, cb: (d: unknown) => void) => () => void }
const bridge = (): InputBridge | undefined => (globalThis as unknown as { window?: { island?: { input?: InputBridge } } }).window?.island?.input;
const rawInvoke = (): Invoke | undefined => (globalThis as unknown as { window?: { island?: { invoke?: Invoke } } }).window?.island?.invoke;

/** Gọi kênh input:<name>. Ưu tiên cầu theo namespace; chưa đăng ký namespace thì dùng invoke chung (main vẫn kiểm tiền tố). */
export function inputInvoke(name: string, ...args: unknown[]): Promise<unknown> {
  const b = bridge();
  if (b?.invoke) return b.invoke(name, ...args);
  const r = rawInvoke();
  return r ? r(`input:${name}`, ...args) : Promise.reject(new Error("Thiếu cầu IPC"));
}

export interface InputStatusView { supported: boolean; hotkey: string; registered: boolean; failed: boolean; phase: "idle" | "entering" | "active" }

/**
 * Trạng thái "đang tập trung vào island" (main gửi `input:focus` { on }). `onChange` cho App ghim/mở island khi vào chế độ
 * và thu lại khi thoát (chỉ nếu chính chế độ này đã ghim). Esc trong island được main xử lý (trả bàn phím), renderer chỉ thu giao diện.
 */
export function useFocusMode(onChange?: (on: boolean) => void): { active: boolean; enter(): Promise<void>; release(): Promise<void> } {
  const [active, setActive] = useState(false);
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    const b = bridge();
    if (!b?.on) return;
    return b.on("focus", (d) => {
      const on = !!(d && typeof d === "object" && (d as { on?: unknown }).on === true);
      setActive(on);
      cb.current?.(on);
    });
  }, []);
  const enter = useCallback(async () => { await inputInvoke("focusIsland").catch(() => undefined); }, []);
  const release = useCallback(async () => { await inputInvoke("releaseFocus", "ipc").catch(() => undefined); }, []);
  return { active, enter, release };
}

/** Đọc trạng thái phím tắt/chế độ từ main (trang Cài đặt). Lỗi → null (giao diện tự xử lý). */
export async function fetchInputStatus(): Promise<InputStatusView | null> {
  try {
    const r = (await inputInvoke("status")) as Partial<InputStatusView> | null;
    if (!r || typeof r !== "object") return null;
    return { supported: r.supported === true, hotkey: typeof r.hotkey === "string" ? r.hotkey : "", registered: r.registered === true, failed: r.failed === true, phase: r.phase === "active" || r.phase === "entering" ? r.phase : "idle" };
  } catch { return null; }
}

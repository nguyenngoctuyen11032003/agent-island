import { useEffect, type RefObject } from "react";
import { exceedsDragThreshold } from "../dock-scroll";

/** Phần của nút mà việc giữ cú bấm cần (để test không cần trình duyệt). */
export interface PressTarget { contains(other: unknown): boolean }
export interface PressEvent { pointerId: number; pointerType: string; button: number; clientX: number; clientY: number }

/**
 * Nút có thể trượt đi dưới con trỏ ĐỨNG YÊN (dock bám mép khung đang đổi cỡ): nhấn trúng nút, lúc nhả thì dưới con trỏ đã là thứ khác,
 * trình duyệt gửi click cho khối cha chung và cú bấm mất (đo thật, nhấn 90 ms lúc đang đổi tab: mất 21/22 cú). Ở đây nhớ nút đã nhấn trúng;
 * nhả mà con trỏ không tự đi đâu thì `up` trả về nút đó để bấm thay. Con trỏ tự kéo đi quá ngưỡng thì thôi, như mọi nút khác.
 * (setPointerCapture không giúp được: Chromium vẫn chọn đích của click theo phần tử nằm dưới con trỏ.)
 * Chỉ chuột: cảm ứng/bút đã được trình duyệt giữ đích sẵn.
 */
export function createSteadyPress<T extends PressTarget>(): { down(e: PressEvent, btn: T | null): void; move(e: PressEvent): void; up(e: PressEvent, under: unknown): T | null; cancel(): void } {
  let held: { id: number; x: number; y: number; btn: T } | null = null;
  const strayed = (e: PressEvent) => !held || e.pointerId !== held.id || exceedsDragThreshold(e.clientX - held.x, e.clientY - held.y);
  return {
    down(e, btn) { held = btn && e.pointerType === "mouse" && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY, btn } : null; },
    move(e) { if (held && strayed(e)) held = null; },
    up(e, under) {
      const h = held, far = strayed(e);
      held = null;
      return h && !far && !h.btn.contains(under) ? h.btn : null; // vẫn nằm dưới con trỏ thì trình duyệt tự sinh click
    },
    cancel() { held = null; },
  };
}

/** Gắn vào một thanh nút (dock): mọi nút khớp `sel` bên trong nhận đúng cú bấm dù trượt đi giữa lúc nhấn. */
export function useSteadyPress(ref: RefObject<HTMLElement | null>, sel = "button"): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const p = createSteadyPress<HTMLElement>();
    const down = (e: PointerEvent) => p.down(e, (e.target as Element | null)?.closest?.<HTMLElement>(sel) ?? null);
    const up = (e: PointerEvent) => { const b = p.up(e, e.target); if (b?.isConnected) b.click(); };
    el.addEventListener("pointerdown", down);
    // Lúc nhả, con trỏ có thể đã nằm ngoài dock: nghe ở document.
    document.addEventListener("pointermove", p.move, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", p.cancel, true);
    return () => { el.removeEventListener("pointerdown", down); document.removeEventListener("pointermove", p.move, true); document.removeEventListener("pointerup", up, true); document.removeEventListener("pointercancel", p.cancel, true); };
  }, [ref, sel]);
}

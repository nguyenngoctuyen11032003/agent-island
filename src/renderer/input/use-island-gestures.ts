import { useCallback, useEffect, useRef } from "react";
import { createTouchRecognizer, createWheelRecognizer, TOUCH_DEFAULTS, type GestureAction, type TouchContext, type WheelContext } from "../../core/gestures";
import { insideScroller, scrollsInside, type OverflowOf, type ScrollNode } from "./scroll-guard";

export interface IslandGestureHandlers {
  /** +1 = tab kế tiếp, -1 = tab trước. */
  onSwipeTab?(dir: 1 | -1): void;
  onExpand?(): void;
  onCollapse?(): void;
  /** Phần trăm âm lượng có dấu (+ tăng). */
  onVolume?(deltaPct: number): void;
  onPeek?(): void;
}

export interface UseIslandGesturesOptions extends IslandGestureHandlers {
  /** Tắt hẳn (ví dụ island đang ẩn): không gắn listener nào. */
  enabled: boolean;
  /** UiSettings.gestures. Mặc định bật cả ba. */
  gestures?: { touchpad: boolean; wheelVolume: boolean; touch: boolean };
  /** Island đang mở rộng (vuốt xuống chỉ mở khi đang thu; vuốt lên chỉ thu khi đang mở). */
  expanded?: boolean;
  /** Đảo chiều theo cài đặt "hướng cuộn" của touchpad. */
  reverse?: { x?: boolean; y?: boolean };
  /** Phần tử đang trỏ có thuộc khối nhạc không. Mặc định: nằm trong `[data-gesture-zone="music"]`. */
  isMusicZone?(target: EventTarget | null): boolean;
}

const DEFAULT_GESTURES = { touchpad: true, wheelVolume: true, touch: true };
const defaultMusic = (t: EventTarget | null) => !!(t as Element | null)?.closest?.('[data-gesture-zone="music"]');
/** Chỉ đầu trang và dock nhận cử chỉ thu island; vuốt dọc bắt đầu trong vùng nội dung là để cuộn (kể cả khi đã tới cuối danh sách). */
const collapseZone = (t: EventTarget | null) => !!(t as Element | null)?.closest?.('[data-gesture-zone="collapse"]');
const overflowOf: OverflowOf = (n) => { const s = getComputedStyle(n as unknown as Element); return { x: s.overflowX, y: s.overflowY }; };
/** Điều khiển có phím/cử chỉ riêng (thanh trượt, ô nhập): cử chỉ của island không được can thiệp. */
const ownsInput = (t: EventTarget | null) => !!(t as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"], [role="slider"], [role="textbox"]');

/**
 * Gắn cử chỉ touchpad / cuộn chuột / cảm ứng vào MỘT phần tử (thường là gốc của island): `<div ref={g.ref}>`.
 * Chỉ nhận khi con trỏ đang ở trên phần tử đó (sự kiện chỉ đến khi con trỏ ở trên island, xem `island:hit`), nên không xung đột
 * với cử chỉ của Windows ở nơi khác. Lõi nhận dạng ở src/core/gestures.ts (thuần, có test); hook này chỉ nối DOM.
 *
 * Giới hạn: wheel trong Electron chỉ đến khi cửa sổ đang bắt chuột (island:hit = true). Trạng thái viên thuốc xuyên chuột
 * (passThrough) không nhận cuộn: xem NOTES/input.md.
 */
export function useIslandGestures(opts: UseIslandGesturesOptions): { ref: (el: HTMLElement | null) => void } {
  const o = useRef(opts);
  o.current = opts;
  const elRef = useRef<HTMLElement | null>(null);
  const attach = useRef<(() => void) | null>(null);

  const ref = useCallback((el: HTMLElement | null) => {
    if (el === elRef.current) return;
    elRef.current = el;
    attach.current?.(); // gỡ bản cũ
    attach.current = null;
    if (el) attach.current = wireGestures(el, o);
  }, []);

  // Bật/tắt theo `enabled` mà không cần gắn lại ref: wire() tự kiểm tra cờ ở từng sự kiện; ở đây chỉ dọn khi gỡ.
  useEffect(() => () => { attach.current?.(); attach.current = null; elRef.current = null; }, []);
  return { ref };
}

export function wireGestures(el: HTMLElement, o: { current: UseIslandGesturesOptions }): () => void {
  // Đảo chiều là tham số của bộ nhận dạng: dựng lại khi cài đặt đổi (hiếm).
  let revKey = "";
  let wheel = createWheelRecognizer();
  const wheelFor = (r: UseIslandGesturesOptions["reverse"]) => {
    const key = `${r?.x ? 1 : 0}${r?.y ? 1 : 0}`;
    if (key !== revKey) { revKey = key; wheel.reset(); wheel = createWheelRecognizer({ reverseX: !!r?.x, reverseY: !!r?.y }); }
    return wheel;
  };
  const touch = createTouchRecognizer();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  // Một "đợt" wheel đã bị vùng cuộn bên trong chiếm thì cả đợt (kể cả quán tính) không phải cử chỉ.
  let blockedUntilQuiet = false;
  let lastWheelT = -Infinity;
  let swallowClickUntil = 0;

  const flags = () => ({ ...DEFAULT_GESTURES, ...o.current.gestures });
  const dispatch = (a: GestureAction | null) => {
    if (!a) return;
    const h = o.current;
    switch (a.type) {
      case "swipe-tab": h.onSwipeTab?.(a.dir); break;
      case "expand": h.onExpand?.(); break;
      case "collapse": h.onCollapse?.(); break;
      case "volume": h.onVolume?.(a.delta); break;
      case "peek": h.onPeek?.(); break;
    }
  };
  const scheduleFlush = () => {
    if (flushTimer !== null) return;
    if (wheel.volumePending() === 0) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      dispatch(wheel.flush(performance.now()));
      scheduleFlush();
    }, Math.max(8, wheel.flushDelay(performance.now())));
  };

  const onWheel = (e: WheelEvent) => {
    const h = o.current, f = flags();
    if (!h.enabled || (!f.touchpad && !f.wheelVolume)) return;
    // Thành phần bên trong đã dùng nấc cuộn (dock cuộn ngang bằng vuốt dọc): không kiêm thu/bung island.
    if (e.defaultPrevented) { wheel.reset(); return; }
    const t = e.timeStamp || performance.now();
    const music = (h.isMusicZone ?? defaultMusic)(e.target);
    if (ownsInput(e.target)) { wheel.reset(); return; }
    if (t - lastWheelT >= 160) blockedUntilQuiet = false;
    lastWheelT = t;
    // Vùng cuộn bên trong (danh sách, hộp thư…) còn cuộn được: thuộc về nó.
    if (!music && scrollsInside(e.target as unknown as ScrollNode, el as unknown as ScrollNode, e.deltaX, e.deltaY, overflowOf)) blockedUntilQuiet = true;
    if (blockedUntilQuiet) { wheel.reset(); return; }
    const ctx: WheelContext = { overIsland: true, overMusic: music, expanded: !!h.expanded, touchpad: f.touchpad, wheelVolume: f.wheelVolume, collapsible: collapseZone(e.target) };
    const action = wheelFor(h.reverse).push({ t, dx: e.deltaX, dy: e.deltaY, mode: e.deltaMode, ctrl: e.ctrlKey }, ctx);
    // Trên khối nhạc, cuộn dọc đã dùng để đổi âm lượng: đừng để nó cuộn nội dung phía dưới.
    if (music && f.wheelVolume && e.cancelable && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) e.preventDefault();
    dispatch(action);
    scheduleFlush();
  };

  // Nơi ngón tay đặt xuống quyết định có được thu island không (giữ nguyên suốt lượt kéo, dù ngón tay kéo sang vùng khác).
  let touchCollapsible = false;
  const touchCtx = (): TouchContext => ({ overIsland: true, expanded: !!o.current.expanded, touch: flags().touch, collapsible: touchCollapsible });
  const clearHold = () => { if (holdTimer !== null) { clearTimeout(holdTimer); holdTimer = null; } };
  const onDown = (e: PointerEvent) => {
    if (!o.current.enabled || e.pointerType === "mouse") return;
    // Chạm vào danh sách cuộn được = để danh sách cuộn; chạm vào ô nhập/thanh trượt = của nó.
    if (ownsInput(e.target) || insideScroller(e.target as unknown as ScrollNode, el as unknown as ScrollNode, overflowOf)) { touch.cancel(); return; }
    touchCollapsible = collapseZone(e.target);
    touch.down({ id: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, t: e.timeStamp }, touchCtx());
    clearHold();
    if (touch.tracking()) holdTimer = setTimeout(() => { holdTimer = null; const a = touch.tick(performance.now(), touchCtx()); if (a) { swallowClickUntil = Date.now() + 500; dispatch(a); } }, TOUCH_DEFAULTS.holdMs + 20);
  };
  const onMove = (e: PointerEvent) => {
    if (!o.current.enabled || e.pointerType === "mouse") return;
    const a = touch.move({ id: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, t: e.timeStamp }, touchCtx());
    if (a) { clearHold(); swallowClickUntil = Date.now() + 500; dispatch(a); }
    else if (!touch.tracking()) clearHold();
  };
  const onUp = (e: PointerEvent) => { clearHold(); touch.up({ id: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, t: e.timeStamp }); };
  const onCancel = () => { clearHold(); touch.cancel(); };
  // Cú nhấn giữ/kéo đã thành cử chỉ thì cú click đi kèm lúc nhả tay không được kích hoạt nút bên dưới.
  const onClickCapture = (e: MouseEvent) => { if (Date.now() < swallowClickUntil) { swallowClickUntil = 0; e.stopPropagation(); e.preventDefault(); } };

  el.addEventListener("wheel", onWheel, { passive: false });
  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onCancel);
  el.addEventListener("click", onClickCapture, true);
  return () => {
    el.removeEventListener("wheel", onWheel);
    el.removeEventListener("pointerdown", onDown);
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onCancel);
    el.removeEventListener("click", onClickCapture, true);
    clearHold();
    if (flushTimer !== null) clearTimeout(flushTimer);
    wheel.reset(); touch.cancel();
  };
}

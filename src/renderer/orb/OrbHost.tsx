import { useCallback, useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react";
import { isWindowExit } from "../../core/hit-zone";
import { ORB_DRAG_SLOP, ORB_DWELL_MS, insideOrb, type OrbAnchor } from "../../core/orb-geometry";
import { orbDragStart, orbDrop } from "./bridge";
import { orbDragState } from "./drag-state";
import { Orb } from "./Orb";
import type { OrbProps } from "./model";

export interface OrbHostProps extends Omit<OrbProps, "mode"> {
  shown: boolean;
  place: "windowed" | "inline";
  inlineTop?: number;
  /** Phần tử nút để App dò chuột (vùng bấm). */
  hitRef: MutableRefObject<HTMLElement | null>;
  /** Bấm (kể cả Enter/Space trên nút) / rê dừng → bung lại island. */
  onExpand(how: "click" | "hover"): void;
  /** Thả sau khi kéo: neo mới (để nhớ vị trí). */
  onAnchor(a: OrbAnchor): void;
  onContextMenu?(): void;
  /** Bóng trò chuyện: phía có bong bóng phụ đề (Orb nằm ở phía đối diện của cửa sổ rộng) và tooltip kèm phím tắt. */
  side?: "left" | "right";
  hint?: string;
}

/**
 * Hành vi của Orb: bấm/Enter/Space → bung; rê chuột dừng ≥ ORB_DWELL_MS → bung; kéo (> ORB_DRAG_SLOP) → main bám con trỏ rồi
 * trượt vào cạnh/góc gần nhất (src/main/placement/orb.ts). Chưa có cầu nối main: không kéo được (orb vẫn bấm/rê được).
 */
export function OrbHost({ shown, place, inlineTop, hitRef, onExpand, onAnchor, onContextMenu, ...p }: OrbHostProps) {
  const btn = useRef<HTMLButtonElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; id: number; moved: boolean; active: boolean } | null>(null);
  const justDragged = useRef(false);
  const setBtn = useCallback((el: HTMLButtonElement | null) => { btn.current = el; hitRef.current = el; }, [hitRef]);

  // Rê dừng: con trỏ nằm yên trên Orb ORB_DWELL_MS thì bung. Dùng mousemove (được chuyển tiếp cả khi cửa sổ đang xuyên chuột).
  const expandRef = useRef(onExpand);
  expandRef.current = onExpand;
  useEffect(() => {
    if (!shown) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false, lx = NaN, ly = NaN;
    const stop = () => { if (timer !== undefined) { clearTimeout(timer); timer = undefined; } };
    const move = (e: MouseEvent) => {
      const el = btn.current;
      if (!el || drag.current) { stop(); return; }
      const r = el.getBoundingClientRect();
      const inside = insideOrb(r, e.clientX, e.clientY, over);
      over = inside;
      if (!inside || e.buttons) { stop(); lx = NaN; return; }
      if (timer === undefined || !(Math.hypot(e.clientX - lx, e.clientY - ly) <= 3)) {
        stop(); lx = e.clientX; ly = e.clientY;
        timer = setTimeout(() => { timer = undefined; if (!drag.current) expandRef.current("hover"); }, ORB_DWELL_MS);
      }
    };
    const leave = (e: MouseEvent) => { if (!isWindowExit(e, window.innerWidth, window.innerHeight)) return; over = false; stop(); lx = NaN; }; // mouseleave giả khi đổi setIgnoreMouseEvents không được huỷ đếm giờ rê dừng
    window.addEventListener("mousemove", move);
    document.addEventListener("mouseleave", leave);
    return () => { stop(); window.removeEventListener("mousemove", move); document.removeEventListener("mouseleave", leave); };
  }, [shown]);

  const finish = useCallback(async () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.active) return;
    setDragging(false);
    const a = await orbDrop();
    orbDragState.active = false;
    if (a) onAnchor(a);
  }, [onAnchor]);

  // Orb bị gỡ giữa lúc kéo: nhả cờ kéo, nếu không App ngừng đổi chế độ bắt chuột cho tới lần kéo sau.
  useEffect(() => () => { if (drag.current?.active) { drag.current = null; orbDragState.active = false; void orbDrop(); } }, []);

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    drag.current = { x: e.screenX, y: e.screenY, id: e.pointerId, moved: false, active: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* không bắt được con trỏ: vẫn bấm được */ }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.active || d.id !== e.pointerId) return;
    if (Math.hypot(e.screenX - d.x, e.screenY - d.y) < ORB_DRAG_SLOP) return;
    d.moved = true; d.active = true;
    justDragged.current = true;
    orbDragState.active = true;
    setDragging(true);
    void orbDragStart().then((ok) => { if (!ok) { setDragging(false); orbDragState.active = false; if (drag.current === d) drag.current = null; } });
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* đã nhả */ }
    if (d.active) void finish(); else drag.current = null;
  };
  const onPointerCancel = () => { if (drag.current?.active) void finish(); else drag.current = null; };

  const onClick = () => {
    // Cú nhả sau khi kéo cũng sinh "click": bỏ qua đúng một lần.
    if (justDragged.current) { justDragged.current = false; return; }
    onExpand("click");
  };

  return (
    <Orb
      {...p} mode="orb" shown={shown} dragging={dragging} place={place} inlineTop={inlineTop} ref={setBtn}
      buttonProps={{ onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture: onPointerCancel, onClick, onContextMenu: (e) => { e.preventDefault(); onContextMenu?.(); } }}
    />
  );
}

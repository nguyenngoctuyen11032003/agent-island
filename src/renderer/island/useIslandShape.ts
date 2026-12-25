import { useLayoutEffect, useRef, type RefObject } from "react";
import { nextShape, type ShapeRect } from "../../core/island-shape";

const send = (r: ShapeRect | null) => void window.island.invoke("island:shape", r);
const rectOf = (el: Element): ShapeRect => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };

/**
 * Báo main vùng hình dạng cửa sổ (setShape). Windows KHÔNG VẼ phần ngoài vùng này, nên vùng phải bao trọn khung trong suốt lúc FLIP:
 * gửi hợp của vùng cũ, cỡ đích và cỡ đang thấy ngay khi đổi cỡ; FLIP xong (IslandFrame gỡ `data-flip`) mới thu về đúng cỡ đích.
 * `off` (Orb/ẩn): trả null để dùng bật/tắt xuyên chuột.
 */
export function useIslandShape(boxRef: RefObject<HTMLElement | null>, off: () => boolean, deps: ReadonlyArray<string | number | boolean>): void {
  const last = useRef<ShapeRect | null>(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const frame = box?.parentElement;
    const update = () => {
      if (!box || !frame || off()) { last.current = null; send(null); return; }
      const next = nextShape(last.current, rectOf(frame), rectOf(box), frame.hasAttribute("data-flip"));
      const p = last.current;
      if (p && p.left === next.left && p.top === next.top && p.right === next.right && p.bottom === next.bottom) return;
      last.current = next;
      send(next);
    };
    update();
    const ro = new ResizeObserver(update);
    const mo = new MutationObserver(update);
    if (frame) { ro.observe(frame); mo.observe(frame, { attributes: true, attributeFilter: ["data-flip", "style"] }); }
    // Đổi căn lề / lề trên: khung dời chỗ trong cửa sổ mà không đổi cỡ, không observer nào ở trên thấy. Không báo lại thì vùng cũ cắt mất island.
    const stage = frame?.closest?.("[data-align]");
    if (stage) mo.observe(stage, { attributes: true, attributeFilter: ["data-align", "style"] });
    window.addEventListener("resize", update);
    return () => { ro.disconnect(); mo.disconnect(); window.removeEventListener("resize", update); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

import { useLayoutEffect, useRef, type RefObject } from "react";
import { motionReduced } from "../live-motion";
import { DUR, EASE } from "./tokens";

/** Danh sách dài hơn mức này thì đổi tức thì (đọc vị trí và chạy hàng chục hoạt ảnh cùng lúc tốn hơn lợi). */
export const LIST_MOTION_MAX = 30;
/** Dịch xa hơn mức này (px) thì chỉ trượt đoạn cuối: hàng bay ngang cả khung trông rối. */
export const LIST_SHIFT_MAX = 160;

export type RowMove = { key: string; kind: "enter" } | { key: string; kind: "move"; dy: number };

/** Thuần: so vị trí trước/sau → hàng nào trượt, hàng nào hiện vào. `prev` rỗng (lần đầu, hoặc trước đó trống) thì không chạy gì: khung đã có hiệu ứng vào trang. */
export function planListMotion(prev: ReadonlyMap<string, number>, next: ReadonlyMap<string, number>): RowMove[] {
  if (prev.size === 0 || next.size > LIST_MOTION_MAX) return [];
  const out: RowMove[] = [];
  for (const [key, top] of next) {
    const was = prev.get(key);
    if (was === undefined) out.push({ key, kind: "enter" });
    else if (Math.abs(was - top) >= 1) out.push({ key, kind: "move", dy: Math.max(-LIST_SHIFT_MAX, Math.min(LIST_SHIFT_MAX, was - top)) });
  }
  return out;
}

export const reducedNow = () => motionReduced({ os: !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, attr: document.documentElement.dataset.motion, stageReduced: !!document.querySelector(".stage.rm") });
const easing = (e: readonly number[]) => `cubic-bezier(${e.join(",")})`;

/** Vị trí bố cục trong khung (offsetTop: không dính transform của hoạt ảnh đang chạy). */
function topIn(el: HTMLElement, root: HTMLElement): number {
  let y = 0;
  let n: HTMLElement | null = el;
  for (; n && n !== root && root.contains(n); n = n.offsetParent as HTMLElement | null) y += n.offsetTop;
  // Khung không định vị: chuỗi offsetParent nhảy qua nó, nên trừ vị trí của chính khung (thứ nằm TRÊN khung cao lên thì không tính là hàng dịch).
  return n === root ? y : y - root.offsetTop;
}

/**
 * Hàng thêm/bớt/đổi chỗ thì trượt tới chỗ mới thay vì nhảy; hàng mới mờ dần vào. Đánh dấu phần tử bằng `data-lm="<khóa ổn định>"`.
 * Chỉ transform/opacity, chạy một lượt bằng Web Animations (compositor). `order` = chuỗi khóa theo thứ tự hiển thị: chỉ khi nó đổi mới tính;
 * vị trí được ghi lại sau MỌI lần vẽ (hàng cao lên vì mở menu không làm lệch lần sau).
 */
export function useListMotion(rootRef: RefObject<HTMLElement | null>, order: string): void {
  const prev = useRef<Map<string, number>>(new Map());
  const last = useRef(order);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) { prev.current = new Map(); return; }
    const els = [...root.querySelectorAll<HTMLElement>("[data-lm]")];
    if (els.length > LIST_MOTION_MAX) { prev.current = new Map(); last.current = order; return; }
    const next = new Map(els.map((e) => [e.dataset.lm!, topIn(e, root)]));
    const changed = last.current !== order;
    const before = prev.current;
    prev.current = next;
    last.current = order;
    if (!changed || reducedNow()) return;
    const byKey = new Map(els.map((e) => [e.dataset.lm!, e]));
    for (const m of planListMotion(before, next)) {
      const el = byKey.get(m.key);
      if (typeof el?.animate !== "function") continue;
      if (m.kind === "enter") el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR.base, easing: easing(EASE.out) });
      else {
        // Đang trượt dở mà đổi tiếp: nối từ chỗ đang THẤY, không giật về chỗ cũ.
        const running = el.getAnimations().filter((a) => a.id === "lm");
        const off = running.length ? new DOMMatrixReadOnly(getComputedStyle(el).transform).m42 : 0;
        running.forEach((a) => a.cancel());
        const a = el.animate([{ transform: `translateY(${m.dy + off}px)` }, { transform: "none" }], { duration: DUR.base, easing: easing(EASE.out) });
        a.id = "lm";
      }
    }
  });
}

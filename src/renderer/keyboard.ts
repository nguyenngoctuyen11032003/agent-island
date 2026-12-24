import { useCallback } from "react";

/** Island không nhận bàn phím mặc định (không cướp focus). Bấm vào ô nhập thì xin bàn phím rồi focus. */
export function useKeyboardGrab(ref: React.RefObject<HTMLElement | null>) {
  return useCallback(() => {
    void window.island.invoke("island:keyboard", true).then(() => setTimeout(() => ref.current?.focus(), 40));
  }, [ref]);
}

const NOT_TEXT = /^(checkbox|radio|range|button|submit|reset|file|color)$/;
const isTextField = (el: Element | null): el is HTMLElement => {
  if (!el) return false;
  if (el.tagName === "TEXTAREA") return true;
  if (el.tagName === "INPUT") return !NOT_TEXT.test((el as HTMLInputElement).type);
  return (el as HTMLElement).isContentEditable === true;
};
/** Mốc xét lại sau cú bấm: ô tự focus ngay (autoFocus) hoặc trễ theo hoạt ảnh (ngăn kéo Lịch sử: 240 ms). */
const FOCUS_CHECKS_MS = [60, 300, 600];

/**
 * Bấm một NÚT mà ô nhập tự hiện con trỏ (tìm trong Lịch sử, đổi tên, sửa việc...): ô không nhận `pointerdown` nên không ai xin bàn phím,
 * con trỏ nhấp nháy nhưng chữ đi sang ứng dụng khác tới khi bấm lần nữa. Ở đây xin bàn phím giúp. Chỉ khi cú bấm đó đưa con trỏ sang
 * MỘT ô nhập MỚI và cửa sổ chưa có bàn phím: không cướp focus của ứng dụng khác vì những cú bấm còn lại. Trả hàm hủy.
 */
export function watchFieldFocus(doc: Document, inside: (el: Element) => boolean, grab: (field: HTMLElement) => void): () => void {
  let before: Element | null = null;
  let timers: ReturnType<typeof setTimeout>[] = [];
  const clear = () => { timers.forEach(clearTimeout); timers = []; };
  const down = () => { before = doc.activeElement; };
  const click = () => {
    clear();
    const was = before;
    timers = FOCUS_CHECKS_MS.map((ms) => setTimeout(() => {
      const el = doc.activeElement;
      if (el === was || !isTextField(el) || !inside(el) || doc.hasFocus()) return;
      clear();
      grab(el);
    }, ms));
  };
  doc.addEventListener("pointerdown", down, true);
  doc.addEventListener("click", click, true);
  return () => { clear(); doc.removeEventListener("pointerdown", down, true); doc.removeEventListener("click", click, true); };
}

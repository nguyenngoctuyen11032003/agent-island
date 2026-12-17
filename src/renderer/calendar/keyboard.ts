import { useCallback, useRef } from "react";

/**
 * Island mặc định không nhận bàn phím (không cướp focus app khác). Tab chỉ xin khi người dùng bấm vào tab (để Tab/mũi tên/Escape
 * trong menu hoặc ô ghi chú chạy) và trả lại khi focus rời tab. Cùng cơ chế với tab Hộp thư.
 */
export function useKeyboardGrab(root: React.RefObject<HTMLElement | null>) {
  const grabbed = useRef(false);
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (grabbed.current) return;
    grabbed.current = true;
    const target = e.target as HTMLElement;
    const wantsFocus = !!target.closest?.("input, textarea");
    void window.island.invoke("island:keyboard", true).then(() => { if (wantsFocus) setTimeout(() => target.focus(), 40); }, () => { grabbed.current = false; });
  }, []);
  const onBlur = useCallback((e: React.FocusEvent) => {
    if (grabbed.current && !root.current?.contains(e.relatedTarget as Node | null)) { grabbed.current = false; void window.island.invoke("island:keyboard", false).catch(() => {}); }
  }, [root]);
  return { onMouseDown, onBlur };
}

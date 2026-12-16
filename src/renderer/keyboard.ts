import { useCallback } from "react";

/** Island không nhận bàn phím mặc định (không cướp focus). Bấm vào ô nhập thì xin bàn phím rồi focus. */
export function useKeyboardGrab(ref: React.RefObject<HTMLElement | null>) {
  return useCallback(() => {
    void window.island.invoke("island:keyboard", true).then(() => setTimeout(() => ref.current?.focus(), 40));
  }, [ref]);
}

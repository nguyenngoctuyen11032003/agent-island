import { useEffect, useRef, type RefObject } from "react";
import { FOCUSABLE, nextFocusIndex } from "./focus-trap";

export interface FocusTrapOpts {
  /** Gọi khi nhấn Esc (không đóng giúp; nơi gọi tự quyết). */
  onEscape?: () => void;
  /** Selector phần tử nhận focus đầu tiên; mặc định `[data-autofocus]` rồi phần tử focus được đầu tiên. */
  initialFocus?: string;
  /** Trả focus về phần tử trước đó khi tắt bẫy (mặc định bật). */
  restoreFocus?: boolean;
}

/**
 * Giữ focus bàn phím trong một hộp thoại/tờ trượt: Tab/Shift+Tab xoay vòng, Esc báo ra ngoài, trả focus khi đóng.
 * Gắn `ref` trả về vào vùng chứa. Không cướp focus khi `active = false`.
 * Lưu ý cửa sổ island `focusable:false`: chỉ dùng trong cửa sổ đã nhận focus (Cài đặt, Launcher, Onboarding) hoặc sau khi
 * người dùng chủ động "tập trung vào island".
 */
export function useFocusTrap<T extends HTMLElement = HTMLElement>(active: boolean, opts: FocusTrapOpts = {}): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;
    const prev = document.activeElement as HTMLElement | null;
    const items = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.offsetParent !== null || e === document.activeElement);
    const { initialFocus } = optsRef.current;
    const first = (initialFocus && root.querySelector<HTMLElement>(initialFocus)) || root.querySelector<HTMLElement>("[data-autofocus]") || items()[0];
    if (first) first.focus();
    else { if (root.tabIndex < 0) root.tabIndex = -1; root.focus(); }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { optsRef.current.onEscape?.(); return; }
      if (e.key !== "Tab") return;
      const list = items();
      if (!list.length) { e.preventDefault(); return; }
      const idx = nextFocusIndex(list.length, list.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      e.preventDefault();
      list[idx]?.focus();
    };
    root.addEventListener("keydown", onKey);
    return () => {
      root.removeEventListener("keydown", onKey);
      if (optsRef.current.restoreFocus !== false && prev && prev.isConnected) prev.focus?.();
    };
  }, [active]);
  return ref;
}

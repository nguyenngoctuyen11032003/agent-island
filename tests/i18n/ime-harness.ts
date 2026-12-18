// Khung dựng nhẹ cho test ô nhập (repo không có jsdom): gọi thành phần hàm với một "dispatcher" hook giả để lấy cây phần tử THẬT
// và các props onKeyDown/onChange thật của nó; tiện ích bắn sự kiện bàn phím giả theo hình dạng sự kiện React.
import * as React from "react";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { vi } from "vitest";

type Slot = { v: unknown };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const internals = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE as { H: unknown };

/** Dựng một thành phần: `render()` chạy lại hàm thành phần với state đã giữ, trả cây phần tử mới (có handler mới nhất). */
export function mount(component: () => ReactNode) {
  const slots: Slot[] = [];
  let i = 0;
  const slot = <T,>(init: () => T): Slot => (slots[i] ??= { v: init() });
  const dispatcher = {
    useState: <T,>(init: T | (() => T)) => { const s = slot(() => (typeof init === "function" ? (init as () => T)() : init)); const set = (n: unknown) => { s.v = typeof n === "function" ? (n as (p: unknown) => unknown)(s.v) : n; }; i++; return [s.v as T, set]; },
    useRef: <T,>(init: T) => { const s = slot(() => ({ current: init })); i++; return s.v; },
    useMemo: <T,>(f: () => T) => { i++; return f(); },
    useCallback: <T,>(f: T) => { i++; return f; },
    useEffect: () => { i++; }, useLayoutEffect: () => { i++; }, useImperativeHandle: () => { i++; },
    useId: () => { i++; return ":r0:"; },
    useContext: (c: { _currentValue: unknown }) => c._currentValue,
    useReducer: () => { throw new Error("useReducer chưa hỗ trợ trong khung test"); },
  };
  return {
    render(): ReactNode {
      i = 0;
      const prev = internals.H;
      internals.H = dispatcher;
      try { return component(); } finally { internals.H = prev; }
    },
  };
}

type El = ReactElement<Record<string, unknown>>;
/** Phần tử "máy chủ" (input/textarea/…) khớp điều kiện; không mở rộng thành phần hàm con. */
export function findHost(node: ReactNode, pred: (e: El) => boolean): El | undefined {
  if (Array.isArray(node)) { for (const c of node) { const r = findHost(c, pred); if (r) return r; } return undefined; }
  if (!isValidElement(node)) return undefined;
  const el = node as El;
  if (typeof el.type === "string" && pred(el)) return el;
  return findHost(el.props?.children as ReactNode, pred);
}

export interface FakeKey { key: string; isComposing?: boolean; keyCode?: number; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean }
/** Sự kiện bàn phím giả theo hình dạng của React.KeyboardEvent (Chromium: nativeEvent.isComposing, keyCode). */
export function keyEvent(k: FakeKey) {
  const target = { value: "", blur: vi.fn() };
  return {
    key: k.key, keyCode: k.keyCode ?? (k.key === "Enter" ? 13 : 0), shiftKey: !!k.shiftKey, ctrlKey: !!k.ctrlKey, altKey: !!k.altKey, metaKey: false, repeat: false,
    nativeEvent: { isComposing: !!k.isComposing, keyCode: k.keyCode ?? (k.key === "Enter" ? 13 : 0) },
    preventDefault: vi.fn(), stopPropagation: vi.fn(), currentTarget: target, target,
  };
}
export const tick = () => new Promise<void>((r) => setTimeout(r, 5));

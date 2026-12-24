// Popover hồ sơ trên trang thấp: mở menu ghi đè phải thấy ngay danh sách hồ sơ, chỉ bằng cách cuộn CHÍNH hộp popover.
// Repo không có jsdom: gọi thành phần bằng dispatcher hook giả (chạy được layout effect) và đưa cho ref một hộp giả có hình học.
import * as React from "react";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { menuScrollTop, ProfilePopoverView, type ProfilePopoverViewProps } from "../../src/renderer/profiles/ProfilePopover";
import { NOW, PROFILES, snap } from "./fixtures";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const internals = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE as { H: unknown };

/**
 * Hộp giả: toạ độ NỘI DUNG (y = 0 là đỉnh vùng cuộn). Đầu 44 px; hàng nút ở 200; danh sách 8 hồ sơ từ 310, mỗi hàng 28 + khe 4.
 * Đóng menu thì không còn danh sách.
 */
function fakePop(clientHeight: number, { live = 0, listTop = 310 } = {}) {
  const pop = { scrollTop: 0, clientHeight, clientTop: 1, menu: true } as unknown as HTMLElement & { menu: boolean };
  const at = (y: number, height: number) => ({ getBoundingClientRect: () => { const top = 101 + y - pop.scrollTop; return { top, bottom: top + height, height }; }, offsetHeight: height });
  const head = { getBoundingClientRect: () => ({ top: 101, bottom: 145, height: 44 }) };
  const list = { ...at(listTop, 8 * 32 - 4), firstElementChild: at(listTop, 28) };
  pop.getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
  pop.querySelector = ((s: string) => (s === ".prf-pop-head" ? head : s === ".prf-acts" ? at(200, 28) : s === ".prf-live" ? { offsetHeight: live } : s === ".prf-menu-list" && pop.menu ? list : null)) as HTMLElement["querySelector"];
  return pop;
}

type El = ReactElement<Record<string, unknown>>;
function find(node: ReactNode, pred: (e: El) => boolean): El | undefined {
  if (Array.isArray(node)) { for (const c of node) { const r = find(c, pred); if (r) return r; } return undefined; }
  if (!isValidElement(node)) return undefined;
  const el = node as El;
  return pred(el) ? el : find(el.props?.children as ReactNode, pred);
}

/** Dựng ProfilePopoverView; `render()` gắn hộp giả vào ref của hộp thoại rồi chạy các layout effect có deps đổi. */
function mount(pop: HTMLElement, props: Partial<ProfilePopoverViewProps> = {}, seen?: (tree: ReactNode) => void) {
  const slots: unknown[] = [];
  let i = 0;
  let effects: Array<() => void> = [];
  const slot = <T,>(init: () => T): T => { if (!(i in slots)) slots[i] = init(); return slots[i++] as T; };
  const dispatcher = {
    useState: <T,>(init: T | (() => T)) => { const s = slot(() => ({ v: typeof init === "function" ? (init as () => T)() : init })); return [s.v, (n: unknown) => { s.v = (typeof n === "function" ? (n as (p: T) => T)(s.v) : n) as T; }]; },
    useRef: <T,>(init: T) => slot(() => ({ current: init })),
    useMemo: <T,>(f: () => T) => { i++; return f(); },
    useEffect: () => { i++; },
    useLayoutEffect: (f: () => void, deps: unknown[]) => { const s = slot(() => ({ deps: null as unknown[] | null })); if (!s.deps || deps.some((d, k) => d !== s.deps![k])) effects.push(f); s.deps = deps; },
    useContext: (c: { _currentValue: unknown }) => c._currentValue,
  };
  const all: ProfilePopoverViewProps = { status: "ready", snap: snap(), profiles: PROFILES, now: NOW, actions: {} as ProfilePopoverViewProps["actions"], onClose: () => {}, ...props };
  return () => {
    i = 0; effects = [];
    const prev = internals.H;
    internals.H = dispatcher;
    let tree: ReactNode;
    try { tree = ProfilePopoverView(all); } finally { internals.H = prev; }
    const box = find(tree, (e) => e.props.role === "dialog")!;
    (box.props.ref as { current: unknown }).current = pop;
    (globalThis as { document?: unknown }).document ??= { activeElement: null };
    (pop as { focus?: unknown }).focus ??= () => {};
    (pop as { contains?: unknown }).contains ??= () => false;
    for (const f of effects) f();
    seen?.(tree);
    return find(tree, (e) => e.props["aria-controls"] === "prf-ov")!;
  };
}

/** Phần của hồ sơ đầu tiên nằm trong khung nhìn (dưới tiêu đề dính, trên đáy hộp). */
const firstVisible = (pop: HTMLElement, live = 0, listTop = 310) => listTop - pop.scrollTop >= 44 && listTop + 28 - pop.scrollTop <= pop.clientHeight - live;

describe("menu ghi đè trên trang thấp", () => {
  it("hộp đủ cao (island đã cao thêm): mở menu không cuộn, nút đứng yên dưới con trỏ", () => {
    expect(menuScrollTop(fakePop(600))).toBe(0);
    expect(menuScrollTop(fakePop(366))).toBe(0);
    let opened = 0;
    const pop = fakePop(366);
    const render = mount(pop, { onMenuOpen: () => { opened++; } });
    (render().props.onClick as () => void)();
    render();
    expect(pop.scrollTop).toBe(0);
    (render().props.onClick as () => void)(); // đóng: không báo mở lại
    render();
    expect(opened).toBe(1);
  });
  it("hộp thấp (chữ lớn): cuộn vừa đủ thấy hồ sơ đầu, đóng menu thì trả về chỗ cũ", () => {
    const pop = fakePop(238);
    const render = mount(pop);
    const btn = render();
    expect(pop.scrollTop).toBe(0); // menu đóng: không đụng gì
    (btn.props.onClick as () => void)();
    render();
    expect(pop.scrollTop).toBe(100);
    expect(firstVisible(pop)).toBe(true);
    (render().props.onClick as () => void)();
    render();
    expect(pop.scrollTop).toBe(0);
  });
  it("hộp quá thấp hoặc có dòng xác nhận dính đáy: hồ sơ đầu vẫn lọt hẳn", () => {
    for (const [h, live, listTop] of [[180, 0, 310], [238, 30, 310], [200, 0, 420]] as const) {
      const pop = fakePop(h, { live, listTop });
      pop.scrollTop = menuScrollTop(pop);
      expect(firstVisible(pop, live, listTop)).toBe(true);
    }
  });
});

describe("nhấp đúp vào nút mở menu không đặt hồ sơ thủ công", () => {
  it("cú bấm chuột vào hồ sơ ngay sau khi menu mở bị bỏ qua; bàn phím và cú bấm sau đó thì nhận", () => {
    const calls: string[] = [];
    const actions = { setOverride: async (id: string) => { calls.push(id); return true; } } as unknown as ProfilePopoverViewProps["actions"];
    const realNow = Date.now;
    let clock = 1_000_000;
    Date.now = () => clock;
    try {
      let tree: ReactNode;
      const render = mount(fakePop(366), { actions }, (t) => { tree = t; });
      (render().props.onClick as () => void)();
      render();
      const row = () => find(tree, (e) => e.type === "button" && String(e.props.className).startsWith("prf-b item"))!.props.onClick as (e: { detail: number }) => void;
      clock += 200; row()({ detail: 1 });
      expect(calls).toHaveLength(0);
      row()({ detail: 0 }); // Enter/Space
      expect(calls).toHaveLength(1);
      render();
      clock += 600; row()({ detail: 1 });
      expect(calls).toHaveLength(2);
    } finally { Date.now = realNow; }
  });
});

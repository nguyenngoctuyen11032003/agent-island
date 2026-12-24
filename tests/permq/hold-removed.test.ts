// "Giữ yên khi đang trỏ": phần tử đang giữ bị gỡ khỏi trang thì React không gửi pointerleave/blur. Giữ phải tự thả, nếu không yêu cầu quyền
// đến sau bị để ngoài thẻ/hàng đợi. Repo không có jsdom: chạy hook thật bằng dispatcher hook giả với phần tử giả.
import * as React from "react";
import { describe, expect, it } from "vitest";
import { useHeld, useHover } from "../../src/renderer/hold";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const internals = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE as { H: unknown };

/** `render()` chạy hook rồi các layout effect, lặp tới khi không còn đổi state (như một lần commit của React). */
function mount<T>(hook: () => T): () => T {
  const slots: unknown[] = [];
  let i = 0, dirty = false;
  let effects: Array<() => void> = [];
  const slot = <S,>(init: () => S): S => { if (!(i in slots)) slots[i] = init(); return slots[i++] as S; };
  const dispatcher = {
    useState: (init: unknown) => { const s = slot(() => ({ v: typeof init === "function" ? (init as () => unknown)() : init })); return [s.v, (n: unknown) => { if (n !== s.v) { s.v = n; dirty = true; } }]; },
    useRef: (init: unknown) => slot(() => ({ current: init })),
    useEffect: () => { i++; },
    useLayoutEffect: (f: () => void) => { i++; effects.push(f); },
  };
  return () => {
    let out!: T;
    for (let n = 0; n < 5; n++) {
      i = 0; effects = []; dirty = false;
      const prev = internals.H;
      internals.H = dispatcher;
      try { out = hook(); } finally { internals.H = prev; }
      for (const f of effects) f();
      if (!dirty) break;
    }
    return out;
  };
}

const body = {};
function fakeEl() {
  const el = { isConnected: true, ownerDocument: { activeElement: body as unknown }, contains: (n: unknown) => n === el.ownerDocument.activeElement && n !== body };
  return el;
}
const focusEvent = (el: ReturnType<typeof fakeEl>) => ({ currentTarget: el, target: { matches: () => true } }) as unknown as React.FocusEvent;

function scene() {
  const state = { live: [{ id: 1 }] };
  const render = mount(() => {
    const [over, hover] = useHover();
    return { over, hover, shown: useHeld(state.live, false, over) };
  });
  return { state, render };
}

describe("useHover: phần tử đang giữ biến mất", () => {
  it("thẻ đang trỏ bị gỡ (bấm Cho phép): thả giữ, yêu cầu đến sau vào đủ hàng đợi", () => {
    const { state, render } = scene();
    const card = fakeEl();
    render().hover.onPointerEnter({ currentTarget: card as unknown as EventTarget });
    expect(render().over).toBe(true);
    card.isConnected = false;
    state.live = [];
    expect(render().over).toBe(false);
    state.live = [{ id: 2 }];
    render();
    state.live = [{ id: 2 }, { id: 3 }];
    expect(render().shown.map((p) => p.id)).toEqual([2, 3]);
  });

  it("hàng đang có tiêu điểm bàn phím bị gỡ, khung bọc còn nguyên (mở chi tiết): thả giữ", () => {
    const { render } = scene();
    const list = fakeEl();
    list.ownerDocument.activeElement = {}; // một hàng trong khung
    render().hover.onFocus(focusEvent(list));
    expect(render().over).toBe(true);
    list.ownerDocument.activeElement = body; // hàng bị gỡ: tiêu điểm rơi về body, không có blur
    expect(render().over).toBe(false);
  });

  it("phần tử còn đó thì vẫn giữ qua các lần dựng lại", () => {
    const { state, render } = scene();
    const card = fakeEl();
    render().hover.onPointerEnter({ currentTarget: card as unknown as EventTarget });
    render();
    state.live = [{ id: 1 }, { id: 2 }];
    const out = render();
    expect(out.over).toBe(true);
    expect(out.shown.map((p) => p.id)).toEqual([1]);
  });
});

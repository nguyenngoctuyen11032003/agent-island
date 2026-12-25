// Đổi căn lề: island dời chỗ trong cửa sổ mà không đổi cỡ. Vùng hình dạng và thân Venom phải được đo lại.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", () => ({ useRef: (v: unknown) => ({ current: v }), useLayoutEffect: (f: () => unknown) => { f(); } }));

import { useIslandShape } from "../../src/renderer/island/useIslandShape";
import { useVenomBody } from "../../src/renderer/venom/useVenomBody";

function setup() {
  const observed: Array<{ el: unknown; filter: string[]; fire: () => void }> = [];
  const sent: unknown[] = [], bodies: unknown[] = [];
  let left = 230;
  const rect = () => ({ left, top: 8, right: left + 200, bottom: 44, x: left, y: 8, width: 200, height: 36 });
  const stage = {};
  const frame = { getBoundingClientRect: rect, hasAttribute: () => false, closest: () => stage };
  const box = { getBoundingClientRect: rect, parentElement: frame, querySelectorAll: () => [] };
  vi.stubGlobal("MutationObserver", class { constructor(private cb: () => void) {} observe(el: unknown, o: { attributeFilter?: string[] }) { observed.push({ el, filter: o.attributeFilter ?? [], fire: this.cb }); } disconnect() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("getComputedStyle", () => ({ backgroundColor: "rgb(0, 0, 0)" }));
  vi.stubGlobal("document", { hidden: false, addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal("window", {
    addEventListener: () => {}, removeEventListener: () => {}, setTimeout, clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    island: { invoke: (_c: string, r: unknown) => { sent.push(r); }, venom: { invoke: (_c: string, r: unknown) => { bodies.push(r); return Promise.resolve(); }, on: () => () => {} } },
  });
  const align = (to: number) => { left = to; for (const o of observed) if (o.el === stage && o.filter.includes("data-align")) o.fire(); };
  return { box: { current: box as never }, stage: { current: stage as never }, sent, bodies, align };
}
afterEach(() => vi.unstubAllGlobals());

describe("đổi căn lề island", () => {
  it("vùng hình dạng cửa sổ được báo lại ở chỗ mới", () => {
    const s = setup();
    useIslandShape(s.box, () => false, []);
    s.align(8);
    expect(s.sent).toHaveLength(2);
    expect(s.sent[1]).toMatchObject({ left: 8, right: 208 });
  });
  it("thân Venom được đo lại", () => {
    const s = setup();
    useVenomBody({ box: s.box, bubble: { current: null }, stage: s.stage }, { on: true, ready: true, mode: "pill", bubbles: false, radius: 18, orbPhase: "off", reduced: false, saving: false, ghost: false, hidden: false, cuBusy: false });
    s.align(8);
    expect(s.bodies).toHaveLength(2);
    expect((s.bodies[1] as { bodies: Array<{ x: number }> }).bodies[0]!.x).toBe(8);
  });
});

// Lỗi vỏ island (NOTES/ux-qa/findings-island.md): mỗi mục một test tái hiện.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { isPackaged: true }, BrowserWindow: class {}, screen: {} }));

import { islandHitBounds, setIslandShape } from "../../src/main/window";
import { resetHolds, holdsNow, watchDrag } from "../../src/renderer/holds";
import { measurePillNatural } from "../../src/renderer/island/pill-measure";
import { createEscTracker } from "../../src/renderer/island/esc-tracker";
import { hasNewHold, nextTab } from "../../src/renderer/island/nav";
import { coalesceTicks } from "../../src/renderer/live-motion";
import { watchSizes } from "../../src/renderer/useMeasured";
import { wireGestures } from "../../src/renderer/input/use-island-gestures";

const css = (f: string) => readFileSync(join(__dirname, "../../src/renderer", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); resetHolds(); });

function fakeWin() {
  const ignore: unknown[][] = [];
  const shapes: Array<Array<{ x: number; width: number; height: number }>> = [];
  const win = {
    isDestroyed: () => false, setShape: (s: never) => shapes.push(s), setIgnoreMouseEvents: (...a: unknown[]) => ignore.push(a),
    getBounds: () => ({ x: 1000, y: 0, width: 660, height: 820 }),
  };
  return { win: win as never, ignore, shapes };
}
const RECT = { left: 100, top: 8, right: 300, bottom: 44 };

describe("vùng chuột cửa sổ island", () => {
  it("IS-01/IS-11: bỏ hình dạng (Orb, viên thuốc xuyên chuột) thì trả cửa sổ về xuyên chuột", () => {
    const f = fakeWin();
    setIslandShape(f.win, RECT);
    f.ignore.length = 0;
    setIslandShape(f.win, null);
    expect(f.ignore).toEqual([[true, { forward: true }]]);
    f.ignore.length = 0;
    setIslandShape(f.win, null); // đang ở Orb, con trỏ trên Orb: không được giật lại quyền bắt chuột
    expect(f.ignore).toEqual([]);
  });
  it("IS-02: pointer-watch so với chữ nhật island, không phải cả cửa sổ", () => {
    const f = fakeWin();
    setIslandShape(f.win, RECT);
    expect(islandHitBounds(f.win)).toEqual({ x: 1086, y: 0, width: 228, height: 58 });
    setIslandShape(f.win, null);
    expect(islandHitBounds(f.win)).toEqual({ x: 1000, y: 0, width: 660, height: 820 });
  });
  it("IS-15: viền chết quanh island không quá 16 px", () => {
    const f = fakeWin();
    setIslandShape(f.win, RECT);
    expect(f.shapes.at(-1)).toEqual([{ x: 84, y: 0, width: 232, height: 60 }]);
  });
});

describe("IS-12: kéo tệp ra khỏi island", () => {
  it("dragleave giữa cửa sổ (ra ngoài vùng hình dạng) thì thả hold khi không còn dragover", () => {
    vi.useFakeTimers();
    const h: Record<string, (e: unknown) => void> = {};
    const off = watchDrag({ innerWidth: 660, innerHeight: 820, addEventListener: (t: string, f: (e: unknown) => void) => { h[t] = f; }, removeEventListener: () => {} } as never);
    const leave = { relatedTarget: null, clientX: 300, clientY: 100 };
    h.dragenter!({});
    h.dragleave!(leave);
    vi.advanceTimersByTime(50);
    h.dragover!({}); // vẫn còn trên island
    vi.advanceTimersByTime(500);
    expect(holdsNow().map((x) => x.reason)).toEqual(["drag"]);
    h.dragleave!(leave);
    vi.advanceTimersByTime(200);
    expect(holdsNow()).toHaveLength(0);
    off();
  });
});

describe("IS-07: phần phụ cạnh viên thuốc được tính vào bề rộng", () => {
  it("cộng anh em nằm trong luồng, bỏ qua huy hiệu định vị tuyệt đối", () => {
    vi.stubGlobal("getComputedStyle", (e: { pos?: string }) => ({ position: e.pos ?? "static", marginLeft: "0", marginRight: "0", columnGap: "8", paddingLeft: "10", paddingRight: "10", maxWidth: "none" }));
    const el = (w: number, pos?: string) => ({ pos, classList: { contains: () => false }, children: [], getBoundingClientRect: () => ({ width: w }) });
    const p = { ...el(0), children: [el(50)], parentElement: null as unknown };
    p.parentElement = { children: [p, el(40), el(30, "absolute")] };
    expect(measurePillNatural(p as never)).toBe(70 + 40 + 8);
  });
});

describe("CSS", () => {
  it("IS-05: quy tắc của viên thuốc/thông báo không áp lên khung .iv-clip (đang mang lớp pill/notice)", () => {
    const island = css("island.css");
    const leaked = island.split("}").map((r) => r.split("{")).filter(([sel, body]) => body && /transition:|transform:|opacity:/.test(body) && sel!.split(",").some((s) => /^\s*\.(pill|notice)(:active)?\s*$/.test(s)));
    expect(leaked.map(([s]) => s!.trim())).toEqual([]);
    expect(island).not.toMatch(/(^|\})\s*\.notice \{/);
  });
  it("IS-08: thông báo cao hơn trần thì cuộn được, hàng nút dính đáy, không căn giữa làm mất đầu", () => {
    const island = css("island.css");
    const rule = island.match(/\.content :where\(\.notice\) \{[^}]*\}/)?.[0] ?? "";
    expect(rule).toMatch(/overflow-y:\s*auto/);
    expect(rule).toMatch(/justify-content:\s*safe center/);
    expect(island).toMatch(/\.content :where\(\.notice\) \.actions \{[^}]*position:\s*sticky/);
  });
});

describe("điều hướng", () => {
  it("IS-16: từ Trang chủ, tab kế là tab đầu, tab trước là tab cuối", () => {
    expect(nextTab(["a", "b", "c"], "home", 1)).toBe("a");
    expect(nextTab(["a", "b", "c"], "home", -1)).toBe("c");
    expect(nextTab(["a", "b", "c"], "c", 1)).toBe("a");
    expect(nextTab([], "home", 1)).toBeUndefined();
  });
  it("IS-03: chỉ hold MỚI mới hủy ý định thu gọn", () => {
    expect(hasNewHold(["reply", "draft"], ["draft"])).toBe(false);
    expect(hasNewHold(["draft"], ["draft", "live"])).toBe(true);
    expect(hasNewHold([], [])).toBe(false);
  });
  it("IS-25: Esc bị thành phần bên trong chặn (stopPropagation hoặc preventDefault) là đã dùng", () => {
    let t = 0;
    const tr = createEscTracker(() => t);
    const ev = (defaultPrevented = false) => ({ key: "Escape", defaultPrevented }) as KeyboardEvent;
    const a = ev(); tr.capture(a);
    expect(tr.consumed()).toBe(true);
    tr.bubble(a);
    expect(tr.consumed()).toBe(false);
    const b = ev(true); tr.capture(b); tr.bubble(b);
    expect(tr.consumed()).toBe(true);
    t = 600;
    expect(tr.consumed()).toBe(false);
  });
});

describe("IS-21: nấc lăn trong lúc chờ đọc âm lượng", () => {
  it("cộng dồn vào một lần đọc", async () => {
    let done!: (v: number) => void;
    const read = vi.fn(() => new Promise<number>((r) => { done = r; }));
    const got: Array<[number | null, number]> = [];
    const push = coalesceTicks(read, (base, ticks) => got.push([base, ticks]));
    push(1); push(1); push(-1); push(1);
    done(40); await Promise.resolve(); await Promise.resolve();
    expect(read).toHaveBeenCalledTimes(1);
    expect(got).toEqual([[40, 2]]);
  });
});

describe("IS-10: đo lại khi nội dung tab đổi", () => {
  it("con mới của .scroll được theo dõi, con cũ được bỏ", () => {
    const seen = new Set<unknown>();
    let mutate!: () => void;
    class RO { observe(e: unknown) { seen.add(e); } unobserve(e: unknown) { seen.delete(e); } disconnect() { seen.clear(); } }
    class MO { constructor(f: () => void) { mutate = f; } observe() {} disconnect() {} }
    const sc = { children: ["skeleton"] as unknown[] };
    const el = { querySelector: () => sc, children: [sc] };
    const measure = vi.fn();
    const off = watchSizes(el as never, measure, RO as never, MO as never);
    expect(seen.has("skeleton")).toBe(true);
    sc.children = ["list"];
    mutate();
    expect(seen.has("list")).toBe(true);
    expect(seen.has("skeleton")).toBe(false);
    off();
  });
});

describe("IS-23: cuộn đã được dock dùng thì không là cử chỉ island", () => {
  it("defaultPrevented ⇒ không thu island", () => {
    const h: Record<string, (e: unknown) => void> = {};
    const onCollapse = vi.fn();
    vi.stubGlobal("getComputedStyle", () => ({ overflowX: "visible", overflowY: "visible" }));
    const el = { addEventListener: (t: string, f: (e: unknown) => void) => { h[t] = f; }, removeEventListener: () => {} };
    const off = wireGestures(el as never, { current: { enabled: true, expanded: true, onCollapse } });
    const wheel = (t: number, defaultPrevented: boolean) => h.wheel!({ timeStamp: t, deltaX: 0, deltaY: -60, deltaMode: 0, ctrlKey: false, target: null, defaultPrevented, cancelable: true, preventDefault: () => {} });
    for (let i = 0; i < 8; i++) wheel(1000 + i * 16, true);
    expect(onCollapse).not.toHaveBeenCalled();
    off();
  });
});

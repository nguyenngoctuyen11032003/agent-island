import { afterEach, describe, expect, it, vi } from "vitest";
import { createTouchRecognizer, createWheelRecognizer, isNotchWheel, type GestureAction, type TouchContext, type WheelContext, type WheelSample } from "../../src/core/gestures";
import { wireGestures } from "../../src/renderer/input/use-island-gestures";

const CTX: WheelContext = { overIsland: true, overMusic: false, expanded: false, touchpad: true, wheelVolume: true };
const MUSIC: WheelContext = { ...CTX, overMusic: true };

/** Cú vuốt touchpad: tăng tốc ngắn rồi quán tính giảm dần (~60 Hz), lẻ giá trị như Windows Precision Touchpad. */
function swipe(axis: "x" | "y", sign: 1 | -1, t0: number, peak = 38, frames = 40): WheelSample[] {
  const out: WheelSample[] = [];
  for (let i = 0; i < frames; i++) {
    const mag = i < 6 ? peak * ((i + 1) / 6) : peak * Math.pow(0.88, i - 5);
    const v = Math.max(1, Math.round(mag * 1.37 + 0.3));
    out.push({ t: t0 + i * 16, dx: axis === "x" ? sign * v : 0, dy: axis === "y" ? sign * v : 0, mode: 0 });
  }
  return out;
}
function run(samples: WheelSample[], ctx: WheelContext = CTX, rec = createWheelRecognizer()): { actions: GestureAction[]; rec: ReturnType<typeof createWheelRecognizer> } {
  const actions: GestureAction[] = [];
  for (const s of samples) { const a = rec.push(s, ctx); if (a) actions.push(a); }
  return { actions, rec };
}

describe("nhận dạng cuộn có nấc", () => {
  it("chuột có nấc: deltaMode dòng/trang hoặc bội 100/120 không có deltaX", () => {
    expect(isNotchWheel({ dx: 0, dy: 100, mode: 0 })).toBe(true);
    expect(isNotchWheel({ dx: 0, dy: -120, mode: 0 })).toBe(true);
    expect(isNotchWheel({ dx: 0, dy: -3, mode: 1 })).toBe(true);
    expect(isNotchWheel({ dx: 0, dy: 1, mode: 2 })).toBe(true);
  });
  it("touchpad: giá trị lẻ, có deltaX, hoặc nhỏ", () => {
    expect(isNotchWheel({ dx: 0, dy: 37, mode: 0 })).toBe(false);
    expect(isNotchWheel({ dx: 12, dy: 100, mode: 0 })).toBe(false);
    expect(isNotchWheel({ dx: 0, dy: 99, mode: 0 })).toBe(false);
  });
  it("mẫu giống nấc ngay sau mẫu touchpad (<30 ms) vẫn là touchpad", () => {
    expect(isNotchWheel({ dx: 0, dy: 100, mode: 0 }, true, 16)).toBe(false);
    expect(isNotchWheel({ dx: 0, dy: 100, mode: 0 }, true, 80)).toBe(true);
  });
});

describe("vuốt hai ngón", () => {
  it("vuốt trái (deltaX dương) → tab kế, bắn ĐÚNG một lần dù quán tính dài", () => {
    const { actions, rec } = run(swipe("x", 1, 1000));
    expect(actions).toEqual([{ type: "swipe-tab", dir: 1 }]);
    expect(rec.locked()).toBe(true);
  });
  it("vuốt phải (deltaX âm) → tab trước", () => {
    expect(run(swipe("x", -1, 0)).actions).toEqual([{ type: "swipe-tab", dir: -1 }]);
  });
  it("reverseX đảo chiều", () => {
    const rec = createWheelRecognizer({ reverseX: true });
    expect(run(swipe("x", 1, 0), CTX, rec).actions).toEqual([{ type: "swipe-tab", dir: -1 }]);
  });
  it("vuốt xuống (deltaY âm) khi đang thu → mở rộng; khi đang mở rộng thì không làm gì", () => {
    expect(run(swipe("y", -1, 0)).actions).toEqual([{ type: "expand" }]);
    expect(run(swipe("y", -1, 0), { ...CTX, expanded: true }).actions).toEqual([]);
  });
  it("vuốt lên (deltaY dương) khi đang mở rộng → thu; khi đang thu thì không làm gì", () => {
    expect(run(swipe("y", 1, 0), { ...CTX, expanded: true }).actions).toEqual([{ type: "collapse" }]);
    expect(run(swipe("y", 1, 0)).actions).toEqual([]);
  });
  it("vuốt lên trong vùng nội dung (collapsible: false) không bao giờ thu, kể cả vuốt lại sau khi im lặng; vuốt ngang vẫn đổi tab", () => {
    const E: WheelContext = { ...CTX, expanded: true, collapsible: false };
    const rec = createWheelRecognizer();
    expect(run([...swipe("y", 1, 0), ...swipe("y", 1, 2000), ...swipe("y", 1, 4000)], E, rec).actions).toEqual([]);
    expect(run(swipe("x", 1, 6000), E, rec).actions).toEqual([{ type: "swipe-tab", dir: 1 }]);
    expect(run(swipe("y", 1, 9000), { ...E, collapsible: true }, rec).actions).toEqual([{ type: "collapse" }]);
  });
  it("reverseY đảo mở/thu", () => {
    const rec = createWheelRecognizer({ reverseY: true });
    expect(run(swipe("y", 1, 0), CTX, rec).actions).toEqual([{ type: "expand" }]);
  });
  it("cú cuộn nhỏ/chậm không đủ ngưỡng thì không bắn", () => {
    const small: WheelSample[] = Array.from({ length: 30 }, (_, i) => ({ t: i * 16, dx: 0, dy: 3, mode: 0 }));
    expect(run(small).actions).toEqual([]);
  });
  it("cuộn chéo (không có trục trội) không bắn", () => {
    const diag: WheelSample[] = Array.from({ length: 30 }, (_, i) => ({ t: i * 16, dx: 11, dy: 11, mode: 0 }));
    expect(run(diag).actions).toEqual([]);
  });
  it("hai cú vuốt cách nhau đủ lâu: bắn hai lần; cách quá gần (còn quán tính): chỉ một", () => {
    const rec = createWheelRecognizer();
    const first = swipe("x", 1, 0);
    const endT = first[first.length - 1]!.t;
    const later = swipe("x", 1, endT + 600);
    expect(run([...first, ...later], CTX, rec).actions).toHaveLength(2);
    const rec2 = createWheelRecognizer();
    // cú thứ hai nối liền ngay sau (khoảng cách 16 ms, không có lúc im lặng): vẫn là phần quán tính của lượt trước
    const tail = swipe("x", 1, endT + 16);
    expect(run([...first, ...tail], CTX, rec2).actions).toHaveLength(1);
  });
  it("khóa luôn có giới hạn cứng: cuộn liên tục đủ lâu thì mở khóa", () => {
    const rec = createWheelRecognizer();
    const samples: WheelSample[] = [];
    for (let i = 0; i < 400; i++) samples.push({ t: i * 16, dx: 40, dy: 0, mode: 0 }); // 6,4 s không ngừng
    const { actions } = run(samples, CTX, rec);
    expect(actions.length).toBeGreaterThanOrEqual(2);
    expect(actions.length).toBeLessThanOrEqual(5);
  });
  it("không ở trên island thì không nhận và quên trạng thái", () => {
    const rec = createWheelRecognizer();
    expect(run(swipe("x", 1, 0), { ...CTX, overIsland: false }, rec).actions).toEqual([]);
    expect(rec.locked()).toBe(false);
  });
  it("tắt cử chỉ touchpad thì không bắn", () => {
    expect(run(swipe("x", 1, 0), { ...CTX, touchpad: false }).actions).toEqual([]);
  });
  it("ctrl + cuộn (zoom/chụm) bị bỏ qua", () => {
    const s = swipe("y", -1, 0).map((x) => ({ ...x, ctrl: true }));
    expect(run(s).actions).toEqual([]);
  });
  it("đầu vào NaN/Infinity bị bỏ qua, đồng hồ đi lùi không làm hỏng", () => {
    const rec = createWheelRecognizer();
    expect(rec.push({ t: NaN, dx: 1, dy: 1 }, CTX)).toBeNull();
    expect(rec.push({ t: 1, dx: Infinity, dy: 1 }, CTX)).toBeNull();
    expect(run([...swipe("x", 1, 5000), ...swipe("x", 1, 100)], CTX, rec).actions.length).toBeGreaterThanOrEqual(1);
  });
  it("sau khi dừng đủ lâu, cú vuốt kế tiếp cùng chiều lại nhận được", () => {
    const rec = createWheelRecognizer();
    const a = run(swipe("x", 1, 0), CTX, rec).actions;
    const b = run(swipe("x", -1, 5000), CTX, rec).actions;
    expect(a).toEqual([{ type: "swipe-tab", dir: 1 }]);
    expect(b).toEqual([{ type: "swipe-tab", dir: -1 }]);
  });
});

describe("cuộn đổi âm lượng", () => {
  const notch = (t: number, dy: number, mode = 0): WheelSample => ({ t, dx: 0, dy, mode });
  it("cuộn lên một nấc trên khối nhạc = +5%, xuống = -5%", () => {
    const rec = createWheelRecognizer();
    expect(rec.push(notch(0, -100), MUSIC)).toEqual({ type: "volume", delta: 5 });
    expect(rec.push(notch(100, 100), MUSIC)).toEqual({ type: "volume", delta: -5 });
  });
  it("deltaMode dòng cũng được", () => {
    expect(createWheelRecognizer().push(notch(0, -3, 1), MUSIC)).toEqual({ type: "volume", delta: 5 });
  });
  it("không trên khối nhạc / tắt wheelVolume thì không đổi âm lượng", () => {
    expect(createWheelRecognizer().push(notch(0, -100), CTX)).toBeNull();
    expect(createWheelRecognizer().push(notch(0, -100), { ...MUSIC, wheelVolume: false })).toBeNull();
    expect(createWheelRecognizer().push(notch(0, -100), { ...MUSIC, overIsland: false })).toBeNull();
  });
  it("giới hạn tốc độ: các nấc dồn lại, phát dần qua flush, không mất và không vượt trần", () => {
    const rec = createWheelRecognizer();
    const out: number[] = [];
    const add = (a: GestureAction | null) => { if (a && a.type === "volume") out.push(a.delta); };
    add(rec.push(notch(0, -100), MUSIC));
    add(rec.push(notch(10, -100), MUSIC)); // quá sát: dồn
    add(rec.push(notch(20, -100), MUSIC));
    expect(out).toEqual([5]);
    expect(rec.volumePending()).toBe(2);
    expect(rec.flushDelay(20)).toBe(25);
    add(rec.flush(30)); // chưa đủ khoảng cách
    expect(out).toEqual([5]);
    add(rec.flush(50));
    expect(out).toEqual([5, 10]);
    expect(rec.volumePending()).toBe(0);
  });
  it("quay chuột cực nhanh: số nấc chờ bị chặn trần", () => {
    const rec = createWheelRecognizer();
    for (let i = 0; i < 100; i++) rec.push(notch(i, -100), MUSIC);
    expect(Math.abs(rec.volumePending())).toBeLessThanOrEqual(6);
  });
  it("mỗi lệnh tối đa 3 nấc (15%)", () => {
    const rec = createWheelRecognizer();
    expect(rec.push(notch(0, -1000), MUSIC)).toEqual({ type: "volume", delta: 15 });
  });
  it("touchpad cuộn dọc trên khối nhạc: cộng dồn điểm ảnh thành nấc, KHÔNG mở rộng/thu", () => {
    const rec = createWheelRecognizer();
    const { actions } = run(swipe("y", -1, 0), MUSIC, rec);
    expect(actions.length).toBeGreaterThan(0);
    expect(actions.every((a) => a.type === "volume" && a.delta > 0)).toBe(true);
  });
  it("touchpad vuốt NGANG trên khối nhạc vẫn đổi tab", () => {
    expect(run(swipe("x", 1, 0), MUSIC).actions).toEqual([{ type: "swipe-tab", dir: 1 }]);
  });
  it("cuộn chuột có nấc ở nơi khác trên island không làm gì (không mở/thu/đổi tab)", () => {
    const rec = createWheelRecognizer();
    for (let i = 0; i < 10; i++) expect(rec.push(notch(i * 200, -100), CTX)).toBeNull();
  });
});

describe("cảm ứng", () => {
  const TC: TouchContext = { overIsland: true, expanded: false, touch: true };
  const p = (x: number, y: number, t: number, id = 1, type = "touch") => ({ id, type, x, y, t });

  it("nhấn giữ yên đủ lâu → peek, chỉ một lần", () => {
    const r = createTouchRecognizer();
    r.down(p(100, 20, 0), TC);
    expect(r.tick(200, TC)).toBeNull();
    expect(r.tick(460, TC)).toEqual({ type: "peek" });
    expect(r.tick(900, TC)).toBeNull();
    expect(r.consumed()).toBe(true);
  });
  it("nhúc nhích quá ngưỡng thì không phải nhấn giữ", () => {
    const r = createTouchRecognizer();
    r.down(p(100, 20, 0), TC);
    r.move(p(100, 34, 100), TC);
    expect(r.tick(600, TC)).toBeNull();
  });
  it("kéo xuống khi đang thu → mở rộng; kéo lên khi đang mở → thu", () => {
    const r = createTouchRecognizer();
    r.down(p(100, 20, 0), TC);
    expect(r.move(p(102, 70, 80), TC)).toEqual({ type: "expand" });
    expect(r.move(p(102, 120, 120), TC)).toBeNull(); // chỉ bắn một lần mỗi lượt chạm
    r.up(p(102, 120, 150));
    const E = { ...TC, expanded: true };
    r.down(p(100, 200, 1000), E);
    expect(r.move(p(100, 150, 1050), E)).toEqual({ type: "collapse" });
  });
  it("kéo lên bắt đầu trong vùng nội dung (collapsible: false) không thu", () => {
    const r = createTouchRecognizer();
    const E: TouchContext = { ...TC, expanded: true, collapsible: false };
    r.down(p(100, 200, 0), E);
    expect(r.move(p(100, 150, 50), E)).toBeNull();
    expect(r.move(p(100, 60, 90), E)).toBeNull();
  });
  it("kéo ngang đổi tab (kéo trái = tab kế)", () => {
    const r = createTouchRecognizer();
    r.down(p(300, 20, 0), TC);
    expect(r.move(p(230, 24, 60), TC)).toEqual({ type: "swipe-tab", dir: 1 });
  });
  it("chuột và hai ngón (chụm) bị bỏ qua", () => {
    const r = createTouchRecognizer();
    r.down(p(0, 0, 0, 1, "mouse"), TC);
    expect(r.tracking()).toBe(false);
    const r2 = createTouchRecognizer();
    r2.down(p(0, 0, 0, 1), TC);
    r2.down(p(50, 0, 10, 2), TC);
    expect(r2.move(p(0, 90, 50, 1), TC)).toBeNull();
    expect(r2.tick(900, TC)).toBeNull();
    r2.up(p(0, 90, 60, 1));
    r2.up(p(50, 0, 60, 2));
    r2.down(p(0, 0, 1000, 3), TC); // lượt mới sau khi nhả hết: nhận lại
    expect(r2.move(p(0, 60, 1050, 3), TC)).toEqual({ type: "expand" });
  });
  it("tắt cảm ứng hoặc không ở trên island thì không nhận", () => {
    const r = createTouchRecognizer();
    r.down(p(0, 0, 0), { ...TC, touch: false });
    expect(r.tracking()).toBe(false);
    r.down(p(0, 0, 0, 5), { ...TC, overIsland: false });
    expect(r.tracking()).toBe(false);
  });
});

describe("nối DOM: chỉ đầu trang và dock nhận cử chỉ thu island", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  /** Phần tử giả: `zone` = nằm trong `[data-gesture-zone="collapse"]`; `list` = danh sách đã cuộn tới cuối. */
  const node = (zone: boolean, list = false) => ({
    closest: (sel: string) => (zone && sel.includes('"collapse"') ? {} : null), parentElement: null, list,
    scrollTop: list ? 400 : 0, scrollLeft: 0, scrollHeight: list ? 700 : 100, clientHeight: list ? 300 : 100, scrollWidth: 100, clientWidth: 100,
  });
  function wire() {
    const h: Record<string, (e: unknown) => void> = {};
    const onCollapse = vi.fn(), onSwipeTab = vi.fn();
    vi.stubGlobal("getComputedStyle", (n: { list?: boolean }) => ({ overflowX: "visible", overflowY: n.list ? "auto" : "visible" }));
    const el = { addEventListener: (t: string, f: (e: unknown) => void) => { h[t] = f; }, removeEventListener: () => {} };
    const off = wireGestures(el as never, { current: { enabled: true, expanded: true, onCollapse, onSwipeTab } });
    const feed = (target: unknown, samples: WheelSample[]) => { for (const s of samples) h.wheel!({ timeStamp: s.t, deltaX: s.dx, deltaY: s.dy, deltaMode: 0, ctrlKey: false, target, defaultPrevented: false, cancelable: true, preventDefault: () => {} }); };
    return { h, onCollapse, onSwipeTab, feed, off };
  }

  it("touchpad: danh sách đã tới cuối, vuốt lên thêm nhiều lần (cách nhau quá 160 ms) vẫn không thu", () => {
    const w = wire();
    const list = node(false, true);
    w.feed(list, [...swipe("y", 1, 1000), ...swipe("y", 1, 3000), ...swipe("y", 1, 5000)]);
    expect(w.onCollapse).not.toHaveBeenCalled();
    w.off();
  });
  it("touchpad: tab quá ngắn để cuộn cũng không thu; vuốt ngang ở đó vẫn đổi tab", () => {
    const w = wire();
    const body = node(false);
    w.feed(body, swipe("y", 1, 1000));
    expect(w.onCollapse).not.toHaveBeenCalled();
    w.feed(body, swipe("x", 1, 3000));
    expect(w.onSwipeTab).toHaveBeenCalledTimes(1);
    w.off();
  });
  it("touchpad: vuốt lên trên đầu trang/dock thì thu, đúng một lần", () => {
    const w = wire();
    w.feed(node(true), swipe("y", 1, 1000));
    expect(w.onCollapse).toHaveBeenCalledTimes(1);
    w.off();
  });
  it("cảm ứng: kéo lên từ vùng nội dung không thu; từ đầu trang/dock thì thu", () => {
    const w = wire();
    const ev = (target: unknown, y: number, t: number) => ({ pointerId: 1, pointerType: "touch", clientX: 100, clientY: y, timeStamp: t, target });
    const body = node(false);
    w.h.pointerdown!(ev(body, 300, 0)); w.h.pointermove!(ev(body, 200, 40)); w.h.pointerup!(ev(body, 200, 60));
    expect(w.onCollapse).not.toHaveBeenCalled();
    const head = node(true);
    w.h.pointerdown!(ev(head, 300, 1000)); w.h.pointermove!(ev(head, 200, 1040)); w.h.pointerup!(ev(head, 200, 1060));
    expect(w.onCollapse).toHaveBeenCalledTimes(1);
    w.off();
  });
});

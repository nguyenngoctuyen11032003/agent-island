import { describe, expect, it, vi } from "vitest";
import { ORB_WINDOW } from "../../src/core/orb-geometry";
import { createPlacementController, type DisplayLike, type PlaceConfig, type ScreenLike } from "../../src/main/placement/controller";
import { createOrbWindowController, toOrbDisplays, type OrbDisplayLike, type OrbScreenLike, type OrbWindowLike } from "../../src/main/placement/orb";

const D1: OrbDisplayLike = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 864 }, workArea: { x: 0, y: 0, width: 1536, height: 824 }, scaleFactor: 1.25 };
const D2: OrbDisplayLike = { id: 2, bounds: { x: 1536, y: -100, width: 1280, height: 720 }, workArea: { x: 1536, y: -100, width: 1280, height: 680 }, scaleFactor: 1.5 };

function screen(displays: OrbDisplayLike[], cursor = { x: 0, y: 0 }) {
  const s: OrbScreenLike & { displays: OrbDisplayLike[]; cursor: { x: number; y: number } } = {
    displays, cursor, getAllDisplays: () => s.displays, getPrimaryDisplay: () => ({ id: s.displays[0]?.id ?? 0 }), getCursorScreenPoint: () => s.cursor,
  };
  return s;
}
function win(init = { x: 436, y: 0, width: 660, height: 820 }, rescale?: (b: typeof init) => typeof init) {
  let b = { ...init };
  const w: OrbWindowLike & { destroyed: boolean; setBounds: ReturnType<typeof vi.fn>; bounds(): typeof init } = {
    destroyed: false, isDestroyed: () => w.destroyed, getBounds: () => ({ ...b }), bounds: () => ({ ...b }),
    setBounds: vi.fn((n: typeof init) => { b = rescale ? rescale({ ...n }) : { ...n }; }),
  };
  return w;
}
/** Bộ hẹn giờ giả: chạy tay từng nhịp. */
function timers() {
  const t = { fns: new Map<number, () => void>(), n: 0, set: vi.fn(), clear: vi.fn(), tick(k = 1) { for (let i = 0; i < k; i++) for (const f of Array.from(t.fns.values())) f(); }, get count() { return t.fns.size; } };
  t.set = vi.fn((fn: () => void) => { const id = ++t.n; t.fns.set(id, fn); return id; });
  t.clear = vi.fn((h: unknown) => { t.fns.delete(h as number); });
  return t;
}
function setup(over: { displays?: OrbDisplayLike[]; win?: ReturnType<typeof win> } = {}) {
  const sc = screen(over.displays ?? [D1, D2]);
  const w = over.win ?? win();
  const tm = timers();
  const restoreIsland = vi.fn();
  const c = createOrbWindowController({ screen: sc, getWindow: () => w, restoreIsland, setTimer: tm.set, clearTimer: tm.clear, now: () => 0, frameMs: 16, snapMs: 160 });
  return { sc, w, tm, c, restoreIsland };
}

describe("enter / leave", () => {
  it("enter: cửa sổ thu về ORB_WINDOW dính mép trên (neo mặc định giữa), active = true", () => {
    const { c, w } = setup();
    const r = c.enter(undefined);
    expect(r.ok).toBe(true);
    expect(w.bounds()).toMatchObject({ y: 0, width: ORB_WINDOW, height: ORB_WINDOW });
    expect(Math.abs(w.bounds().x + ORB_WINDOW / 2 - 768)).toBeLessThanOrEqual(1);
    expect(c.active).toBe(true);
    expect(c.anchor()).toMatchObject({ edge: "top", display: 1 });
  });
  it("không có timer khi nhàn rỗi (CPU = 0)", () => {
    const { c, tm } = setup();
    c.enter({ edge: "right", t: 0.2 });
    expect(tm.count).toBe(0);
  });
  it("neo rác bị bỏ, neo hợp lệ trên màn phụ có DPI khác", () => {
    const a = setup(); a.c.enter({ edge: "bogus", t: "x" });
    expect(a.c.anchor()).toMatchObject({ edge: "top", t: 0.5 });
    const b = setup(); b.c.enter({ edge: "right", t: 0, display: 2 });
    expect(b.w.bounds()).toMatchObject({ x: 1536 + 1280 - ORB_WINDOW, y: -100 });
    expect(b.c.anchor()?.display).toBe(2);
  });
  it("màn hình trong neo đã rút → chuyển sang màn hình gần cửa sổ", () => {
    const { c, w } = setup({ displays: [D1], win: win({ x: 3000, y: 0, width: 660, height: 820 }) });
    expect(c.enter({ edge: "left", t: 0.5, display: 2 }).ok).toBe(true);
    expect(c.anchor()?.display).toBe(1);
    expect(w.bounds().x).toBe(0);
  });
  it("không cửa sổ / không màn hình → lỗi có tên, không ném", () => {
    const sc = screen([D1]);
    const c1 = createOrbWindowController({ screen: sc, getWindow: () => null, restoreIsland: () => undefined });
    expect(c1.enter(undefined)).toEqual({ ok: false, error: "no-window" });
    const w = win(); w.destroyed = true;
    expect(createOrbWindowController({ screen: sc, getWindow: () => w, restoreIsland: () => undefined }).enter(undefined)).toEqual({ ok: false, error: "no-window" });
    expect(createOrbWindowController({ screen: screen([]), getWindow: () => win(), restoreIsland: () => undefined }).enter(undefined)).toEqual({ ok: false, error: "no-display" });
  });
  it("leave: trả cửa sổ về island qua restoreIsland đúng một lần; gọi lại là no-op", () => {
    const { c, restoreIsland } = setup();
    c.enter(undefined);
    expect(c.leave()).toEqual({ ok: true });
    expect(c.active).toBe(false);
    expect(restoreIsland).toHaveBeenCalledTimes(1);
    expect(c.leave()).toEqual({ ok: true });
    expect(restoreIsland).toHaveBeenCalledTimes(1);
  });
  it("restoreIsland ném lỗi → trả ok:false, không ném ra ngoài", () => {
    const sc = screen([D1]), w = win();
    const c = createOrbWindowController({ screen: sc, getWindow: () => w, restoreIsland: () => { throw new Error("boom"); }, log: () => undefined });
    c.enter(undefined);
    expect(c.leave()).toEqual({ ok: false });
    expect(c.active).toBe(false);
  });
  it("Windows co giãn cửa sổ khi đổi DPI → sửa thêm đúng một lần, không lặp vô hạn", () => {
    const w = win({ x: 0, y: 0, width: 660, height: 820 }, (b) => ({ ...b, width: Math.round(b.width * 1.5), height: Math.round(b.height * 1.5) }));
    const { c } = setup({ win: w });
    c.enter(undefined);
    expect(w.setBounds.mock.calls.length).toBe(2);
  });
  it("vị trí không đổi → không gọi setBounds thừa", () => {
    const { c, w } = setup();
    c.enter(undefined);
    const n = w.setBounds.mock.calls.length;
    c.enter(undefined);
    expect(w.setBounds.mock.calls.length).toBe(n);
  });
});

describe("kéo và thả", () => {
  it("dragStart chỉ chạy khi đang ở orb", () => {
    const { c } = setup();
    expect(c.dragStart()).toEqual({ ok: false });
    expect(c.drop()).toEqual({ ok: false });
  });
  it("bám con trỏ bằng timer CHỈ trong lúc kéo; thả thì dừng timer sau khi trượt xong", () => {
    const { c, sc, w, tm } = setup();
    c.enter(undefined);
    const b0 = w.bounds();
    sc.cursor = { x: b0.x + 40, y: b0.y + 30 };
    expect(c.dragStart()).toEqual({ ok: true });
    expect(c.dragging).toBe(true);
    expect(tm.count).toBe(1);
    sc.cursor = { x: 300, y: 400 };
    tm.tick();
    expect(w.bounds()).toMatchObject({ x: 300 - 40, y: 400 - 30, width: ORB_WINDOW, height: ORB_WINDOW });
    // con trỏ đứng yên: không gọi setBounds thừa
    const n = w.setBounds.mock.calls.length;
    tm.tick(3);
    expect(w.setBounds.mock.calls.length).toBe(n);
    c.drop();
    expect(c.dragging).toBe(false);
    tm.tick(20);
    expect(tm.count).toBe(0);
  });
  it("thả gần mép trái → dính mép trái; kết quả trả về khớp vị trí cuối của cửa sổ", () => {
    const { c, sc, w, tm } = setup();
    c.enter(undefined);
    sc.cursor = { x: 436 + 50, y: 50 }; c.dragStart();
    sc.cursor = { x: 70, y: 400 }; tm.tick();
    const r = c.drop();
    expect(r.ok).toBe(true);
    tm.tick(20);
    if (r.ok) {
      expect(r.anchor.edge).toBe("left");
      expect(w.bounds()).toEqual(r.bounds);
      expect(w.bounds().x).toBe(0);
      expect(c.anchor()).toMatchObject({ edge: "left" });
    }
  });
  it("kéo sang màn hình thứ hai → neo ghi nhận màn hình đó", () => {
    const { c, sc, w, tm } = setup();
    c.enter(undefined);
    sc.cursor = { x: 436 + 50, y: 50 }; c.dragStart();
    sc.cursor = { x: 2800, y: 300 }; tm.tick();
    const r = c.drop(); tm.tick(20);
    expect(r.ok && r.anchor.display).toBe(2);
    expect(w.bounds().x).toBeGreaterThanOrEqual(1536);
  });
  it("kéo ra khỏi mọi màn hình bị kẹp lại", () => {
    const { c, sc, w, tm } = setup({ displays: [D1] });
    c.enter(undefined);
    sc.cursor = { x: 480, y: 40 }; c.dragStart();
    sc.cursor = { x: -5000, y: 9000 }; tm.tick();
    expect(w.bounds().x).toBeGreaterThanOrEqual(0);
    expect(w.bounds().y + ORB_WINDOW).toBeLessThanOrEqual(864);
    c.stop();
  });
  it("kéo quá lâu (mất sự kiện nhả chuột) tự thả", () => {
    let t = 0;
    const sc = screen([D1]), w = win(), tm = timers();
    const c = createOrbWindowController({ screen: sc, getWindow: () => w, restoreIsland: () => undefined, setTimer: tm.set, clearTimer: tm.clear, now: () => t, maxDragMs: 1000 });
    c.enter(undefined); c.dragStart();
    t = 2000; tm.tick();
    expect(c.dragging).toBe(false);
    tm.tick(30);
    expect(tm.count).toBe(0);
  });
  it("leave khi đang kéo dừng timer", () => {
    const { c, tm } = setup();
    c.enter(undefined); c.dragStart();
    c.leave();
    expect(tm.count).toBe(0);
    expect(c.dragging).toBe(false);
  });
  it("cửa sổ bị hủy giữa lúc kéo: timer tự dừng, không ném", () => {
    const { c, w, tm } = setup();
    c.enter(undefined); c.dragStart();
    w.destroyed = true;
    expect(() => tm.tick()).not.toThrow();
    expect(tm.count).toBe(0);
  });
});

describe("reapply (màn hình cắm/rút/đổi DPI)", () => {
  it("màn hình chứa orb bị rút → sang màn hình còn lại, vẫn dính cạnh", () => {
    const { c, sc, w } = setup();
    c.enter({ edge: "top", t: 0.5, display: 2 });
    expect(w.bounds().x).toBeGreaterThanOrEqual(1536);
    sc.displays = [D1];
    const r = c.reapply();
    expect(r).not.toBeNull();
    expect(c.anchor()?.display).toBe(1);
    expect(w.bounds().x + ORB_WINDOW).toBeLessThanOrEqual(1536);
    expect(w.bounds().y).toBe(0);
  });
  it("vùng làm việc đổi (thanh tác vụ dời) → đặt lại dính cạnh dưới mới", () => {
    const { c, sc, w } = setup({ displays: [D1] });
    c.enter({ edge: "bottom", t: 0.5 });
    expect(w.bounds().y + ORB_WINDOW).toBe(824);
    sc.displays = [{ ...D1, workArea: { x: 0, y: 0, width: 1536, height: 774 } }];
    c.reapply();
    expect(w.bounds().y + ORB_WINDOW).toBeLessThanOrEqual(774);
    expect(w.bounds().y + ORB_WINDOW).toBeGreaterThan(773);
  });
  it("không ở orb hoặc đang kéo → không làm gì", () => {
    const { c, w } = setup();
    expect(c.reapply()).toBeNull();
    c.enter(undefined); c.dragStart();
    const n = w.setBounds.mock.calls.length;
    expect(c.reapply()).toBeNull();
    expect(w.setBounds.mock.calls.length).toBe(n);
  });
  it("toOrbDisplays đánh dấu màn chính", () => {
    const ds = toOrbDisplays(screen([D2, D1]));
    expect(ds.map((d) => d.primary)).toEqual([true, false]);
  });
});

describe("placement controller nhường cửa sổ khi orb đang giữ", () => {
  const cfg: PlaceConfig = { choice: "primary", prefs: { align: "center", offsetX: 0, offsetY: 0, avoidNotch: false }, hotZone: { widthPx: 320, heightPx: 6 } };
  const dl = (d: OrbDisplayLike): DisplayLike => ({ ...d });
  function psetup(hold?: () => boolean, onHeld?: () => void) {
    const ds = [dl(D1)];
    const screenLike: ScreenLike = { getAllDisplays: () => ds, getPrimaryDisplay: () => ({ id: 1 }), getCursorScreenPoint: () => ({ x: 0, y: 0 }), on: () => screenLike, removeListener: () => screenLike };
    const w = win({ x: 0, y: 0, width: 104, height: 104 });
    const pc = createPlacementController({ screen: screenLike, getWindow: () => w, getConfig: () => cfg, hold, onHeld });
    return { pc, w };
  }
  it("hold() = true: không setBounds, gọi onHeld, refresh trả null", () => {
    const onHeld = vi.fn();
    const { pc, w } = psetup(() => true, onHeld);
    expect(pc.refresh()).toBeNull();
    expect(w.setBounds).not.toHaveBeenCalled();
    expect(onHeld).toHaveBeenCalledTimes(1);
  });
  it("onHeld ném lỗi cũng không làm hỏng", () => {
    const { pc } = psetup(() => true, () => { throw new Error("x"); });
    expect(() => pc.refresh()).not.toThrow();
  });
  it("hold() = false (hoặc không có): đặt island như cũ (660 rộng)", () => {
    const a = psetup(() => false); a.pc.refresh();
    expect(a.w.bounds().width).toBe(660);
    const b = psetup(); b.pc.refresh();
    expect(b.w.bounds().width).toBe(660);
  });
  it("tích hợp: orb giữ → màn hình đổi → island KHÔNG phình ra; nhả giữ → island trở lại", () => {
    const sc = screen([D1]);
    const w = win();
    const ctl = createOrbWindowController({ screen: sc, getWindow: () => w, restoreIsland: () => pc.refresh() });
    const screenLike: ScreenLike = { getAllDisplays: () => sc.displays.map(dl), getPrimaryDisplay: () => ({ id: 1 }), getCursorScreenPoint: () => ({ x: 0, y: 0 }), on: () => screenLike, removeListener: () => screenLike };
    const pc = createPlacementController({ screen: screenLike, getWindow: () => w, getConfig: () => cfg, hold: () => ctl.active, onHeld: () => { ctl.reapply(); } });
    ctl.enter(undefined);
    expect(w.bounds().width).toBe(ORB_WINDOW);
    pc.refresh();
    expect(w.bounds().width).toBe(ORB_WINDOW);
    ctl.leave();
    expect(w.bounds().width).toBe(660);
  });
});

describe("bóng trò chuyện (enter chat)", () => {
  it("enter({chat}): cửa sổ rộng thêm về phía có chỗ, Orb đứng đúng chỗ cũ; leave trả side về null", async () => {
    const { ORB_CHAT_EXTRA, orbBoxOf } = await import("../../src/core/orb-geometry");
    const plain = setup();
    const p = plain.c.enter(undefined);
    expect(p.ok && p.side).toBeFalsy();
    const { c, w, restoreIsland } = setup();
    const r = c.enter(undefined, { chat: true });
    expect(r.ok && r.side).toBe("right");
    expect(w.bounds()).toMatchObject({ y: 0, width: ORB_WINDOW + ORB_CHAT_EXTRA, height: ORB_WINDOW });
    expect(orbBoxOf(w.bounds(), c.chatSide)).toEqual(plain.w.bounds());
    expect(c.chatSide).toBe("right");
    c.leave();
    expect(c.chatSide).toBeNull();
    expect(restoreIsland).toHaveBeenCalled();
  });
  it("vào lại không chat thì cửa sổ co về ORB_WINDOW (bỏ bong bóng, Orb đứng nguyên)", () => {
    const { c, w } = setup();
    c.enter(undefined, { chat: true });
    c.enter(undefined);
    expect(w.bounds()).toMatchObject({ width: ORB_WINDOW, height: ORB_WINDOW });
    expect(c.chatSide).toBeNull();
  });
  it("kéo thả ở chế độ chat: giữ cỡ rộng, neo theo tâm ORB (không theo tâm cửa sổ rộng), trả side", () => {
    const { c, w, sc, tm } = setup();
    c.enter({ edge: "top", t: 0.5, display: 1 }, { chat: true });
    sc.cursor = { x: 200, y: 400 };
    expect(c.dragStart().ok).toBe(true);
    tm.tick();
    const mid = w.bounds();
    expect(mid.width).toBeGreaterThan(ORB_WINDOW);
    const d = c.drop();
    expect(d.ok).toBe(true);
    if (d.ok) { expect(d.side).toBeDefined(); expect(d.bounds.width).toBeGreaterThan(ORB_WINDOW); }
    tm.tick(20);
    const f = w.bounds();
    expect(f.x).toBeGreaterThanOrEqual(0);
    expect(f.x + f.width).toBeLessThanOrEqual(1536);
  });
  it("reapply (đổi màn hình) giữ cỡ chat", () => {
    const { c, w } = setup();
    c.enter(undefined, { chat: true });
    const before = w.bounds();
    expect(c.reapply()).not.toBeNull();
    expect(w.bounds()).toEqual(before);
  });
});

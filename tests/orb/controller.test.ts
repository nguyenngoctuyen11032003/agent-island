import { describe, expect, it, vi } from "vitest";
import { ORB_CHAT_EDGE, ORB_CHAT_H, ORB_CHAT_W, ORB_EDGES, ORB_WINDOW, orbBoxOf, orbCenter, type OrbRect } from "../../src/core/orb-geometry";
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
  const onSpot = vi.fn();
  const c = createOrbWindowController({ screen: sc, getWindow: () => w, restoreIsland, setTimer: tm.set, clearTimer: tm.clear, now: () => 0, frameMs: 16, snapMs: 160, onSpot });
  return { sc, w, tm, c, restoreIsland, onSpot };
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
  /** Màn phụ bên trái/trên (gốc âm) và màn 175%. */
  const NEG: OrbDisplayLike = { id: 3, bounds: { x: -1920, y: -200, width: 1920, height: 1080 }, workArea: { x: -1920, y: -200, width: 1920, height: 1040 }, scaleFactor: 1.5 };
  const SMALL: OrbDisplayLike = { id: 4, bounds: { x: 0, y: 0, width: 1097, height: 617 }, workArea: { x: 0, y: 0, width: 1097, height: 577 }, scaleFactor: 1.75 };
  const half = ORB_CHAT_W / 2, near = ORB_WINDOW / 2;
  /** Quả cầu lúc trò chuyện = quả cầu thường, riêng chiều ngang cách mép ít nhất ORB_CHAT_EDGE (dịch theo bội của 4). */
  const inward = (plain: OrbRect, d: OrbDisplayLike, got: OrbRect) => {
    const wa = d.workArea, cx = plain.x + plain.width / 2, want = Math.min(Math.max(cx, wa.x + ORB_CHAT_EDGE), wa.x + wa.width - ORB_CHAT_EDGE);
    expect(Math.abs(got.x + got.width / 2 - want), `x ${got.x}`).toBeLessThan(4);
    expect((got.x - plain.x) % 4).toBeCloseTo(0, 6);
    near1({ ...got, x: plain.x }, plain);
  };
  type S = ReturnType<typeof setup>;
  /** Hộp quả cầu trên màn hình, suy từ cửa sổ thật và phía khung chữ hiện tại. */
  const orbNow = (s: S) => orbBoxOf(s.w.bounds(), s.c.chatSide);
  /** Nắm đúng tâm quả cầu rồi đưa con trỏ tới `to` (chưa thả). */
  const drag = (s: S, to: { x: number; y: number }) => { s.sc.cursor = orbCenter(orbNow(s)); expect(s.c.dragStart()).toEqual({ ok: true }); s.sc.cursor = to; s.tm.tick(); };
  const near1 = (a: OrbRect, b: OrbRect, tol = 1e-6) => { for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(a[k] - b[k]), `${k}: ${a[k]} ≠ ${b[k]}`).toBeLessThanOrEqual(tol); };

  it("enter({chat}): cửa sổ lớn ra quanh Orb, Orb đứng đúng chỗ cũ, trả side và room; leave trả side về null", () => {
    const plain = setup();
    const p = plain.c.enter(undefined);
    expect(p.ok && (p.side ?? p.room)).toBeFalsy();
    const { c, w, restoreIsland } = setup();
    const r = c.enter(undefined, { chat: true });
    expect(r).toMatchObject({ ok: true, side: "below", room: { left: half, right: half } });
    expect(r.ok && r.bounds).toEqual(w.bounds());
    expect(w.bounds()).toMatchObject({ y: 0, width: ORB_CHAT_W, height: ORB_CHAT_H });
    expect(orbBoxOf(w.bounds(), c.chatSide)).toEqual(plain.w.bounds());
    expect(c.chatSide).toBe("below");
    c.leave();
    expect(c.chatSide).toBeNull();
    expect(restoreIsland).toHaveBeenCalled();
  });
  it("mọi cạnh, mọi màn hình (125/150/175%, gốc âm): Orb ở chế độ chat đứng đúng chỗ của Orb thường, chỉ dịch khỏi mép trái/phải", () => {
    for (const d of [D1, D2, NEG, SMALL]) for (const edge of ORB_EDGES) for (const t of [0, 0.3, 0.5, 1]) {
      const a = setup({ displays: [d] }), b = setup({ displays: [d] });
      a.c.enter({ edge, t }); b.c.enter({ edge, t }, { chat: true });
      inward(a.w.bounds(), d, orbNow(b));
      if (edge === "bottom") expect(b.c.chatSide).toBe("above");
      if (edge === "top") expect(b.c.chatSide).toBe("below");
    }
  });
  it("vào lại không chat thì cửa sổ co về ORB_WINDOW (bỏ khung chữ, Orb đứng nguyên)", () => {
    const s = setup();
    s.c.enter({ edge: "bottom", t: 0.3 }, { chat: true });
    const orb = orbNow(s);
    s.c.enter({ edge: "bottom", t: 0.3 });
    near1(s.w.bounds(), orb);
    expect(s.w.bounds()).toMatchObject({ width: ORB_WINDOW, height: ORB_WINDOW });
    expect(s.c.chatSide).toBeNull();
  });
  it("kéo thả ở chế độ chat: giữ cỡ lớn, neo theo tâm ORB (không theo tâm cửa sổ lớn), trả side và room", () => {
    const s = setup();
    s.c.enter({ edge: "top", t: 0.5, display: 1 }, { chat: true });
    drag(s, { x: 200, y: 400 });
    expect(s.w.bounds()).toMatchObject({ width: ORB_CHAT_W, height: ORB_CHAT_H });
    expect(orbCenter(orbNow(s))).toEqual({ x: 200, y: 400 }); // tâm quả cầu đúng dưới con trỏ
    const d = s.c.drop();
    // Tâm Orb cách mép trái 200, mép trên 400 → mép trái. (Tâm CỬA SỔ ở y = 500, cũng trái nhưng t khác.)
    expect(d).toMatchObject({ ok: true, anchor: { edge: "left", display: 1 }, side: "below", room: { left: ORB_CHAT_EDGE, right: half } });
    expect(d.ok && d.anchor.t).toBeCloseTo((400 - near) / (824 - ORB_WINDOW), 3);
    s.tm.tick(20);
    expect(d.ok && d.bounds).toEqual(s.w.bounds());
    expect(orbNow(s)).toMatchObject({ x: ORB_CHAT_EDGE - near, width: ORB_WINDOW, height: ORB_WINDOW });
    expect(s.tm.count).toBe(0);
  });
  it("kéo tới được sát MỌI mép màn hình rồi thả thì neo đúng cạnh đó, y như Orb thường (kể cả gốc âm, 175%)", () => {
    const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;
    for (const d of [D1, NEG, SMALL]) for (const edge of ORB_EDGES) {
      const b = d.bounds, wa = d.workArea, mx = b.x + b.width / 2, my = b.y + b.height / 2;
      const out = { top: { x: mx, y: b.y - 500 }, bottom: { x: mx, y: b.y + b.height + 500 }, left: { x: b.x - 500, y: my }, right: { x: b.x + b.width + 500, y: my } }[edge];
      const chat = setup({ displays: [d] }), plain = setup({ displays: [d] });
      chat.c.enter({ edge: opposite[edge], t: 0.5 }, { chat: true }); plain.c.enter({ edge: opposite[edge], t: 0.5 });
      drag(chat, out); drag(plain, out);
      const o = orbNow(chat), at = `màn ${d.id} ${edge}`;
      // Quả cầu chạm đúng mép MÀN HÌNH (cửa sổ trò chuyện thì được phép lọt ra ngoài).
      const gap = { top: o.y - b.y, bottom: b.y + b.height - (o.y + o.height), left: o.x - b.x, right: b.x + b.width - (o.x + o.width) }[edge];
      expect(gap, at).toBeCloseTo(0, 6);
      near1(o, plain.w.bounds());
      const r = chat.c.drop(), p = plain.c.drop();
      expect(r.ok && r.anchor.edge, at).toBe(edge);
      expect(r.ok && r.anchor).toEqual(p.ok && p.anchor);
      chat.tm.tick(20); plain.tm.tick(20);
      const f = orbNow(chat);
      inward(plain.w.bounds(), d, f);
      const end = { top: f.y - wa.y, bottom: wa.y + wa.height - (f.y + f.height), left: f.x - wa.x, right: wa.x + wa.width - (f.x + f.width) }[edge];
      expect(end, at).toBeGreaterThanOrEqual(-1e-6);
      if (edge === "top" || edge === "bottom") expect(end, at).toBeLessThan(1); // nhiều nhất một điểm ảnh vật lý do làm tròn
    }
  });
  it("thả xuống đáy: trượt với bố cục cũ (quả cầu tiến đều về đích), chỉ lần đặt cuối mới lật khung chữ lên trên", () => {
    const s = setup();
    s.c.enter(undefined, { chat: true });
    drag(s, { x: 768, y: 700 });
    const n0 = s.w.setBounds.mock.calls.length;
    expect(s.c.drop()).toMatchObject({ ok: true, anchor: { edge: "bottom" }, side: "above" });
    s.tm.tick(20);
    const calls = s.w.setBounds.mock.calls.slice(n0).map((c) => c[0] as OrbRect);
    expect(calls.length).toBeGreaterThan(2);
    for (const r of calls) expect(r).toMatchObject({ width: ORB_CHAT_W, height: ORB_CHAT_H });
    const glide = calls.slice(0, -1).map((r) => orbBoxOf(r, "below").y);
    let prev = 700 - near;
    for (const y of glide) { expect(y).toBeGreaterThanOrEqual(prev); prev = y; }
    const last = orbBoxOf(calls[calls.length - 1]!, "above");
    expect(last.y).toBe(824 - ORB_WINDOW);
    expect(Math.abs(prev - last.y)).toBeLessThanOrEqual(1); // lật bố cục mà quả cầu không nhúc nhích
    expect(s.tm.count).toBe(0);
  });
  it("thả vào góc: neo đã lưu là góc đó, cửa sổ đứng đúng chỗ khung trượt cuối (quả cầu không nhảy sau cú trượt)", () => {
    const s = setup({ displays: [D1] });
    s.c.enter(undefined, { chat: true });
    drag(s, { x: 0, y: 0 });
    const n0 = s.w.setBounds.mock.calls.length;
    const r = s.c.drop();
    expect(r.ok && r.anchor.t).toBe(0);
    s.tm.tick(20);
    const calls = s.w.setBounds.mock.calls.slice(n0).map((c) => c[0] as OrbRect);
    expect(calls.length).toBeGreaterThan(2);
    expect(calls.at(-1)!.x).toBe(calls.at(-2)!.x);
    expect(s.w.bounds().x).toBe(calls.at(-1)!.x);
    // Đóng bóng: quả cầu về đúng góc.
    expect(s.c.enter(r.ok ? r.anchor : undefined)).toMatchObject({ ok: true });
    expect(s.w.bounds()).toMatchObject({ x: 0, y: 0 });
  });
  it("thả ở giữa mép trái: giữ phía khung chữ đang có khi còn đủ chỗ (không lật qua lật lại)", () => {
    for (const [from, side] of [["top", "below"], ["bottom", "above"]] as const) {
      const s = setup();
      s.c.enter({ edge: from, t: 0.5 }, { chat: true });
      drag(s, { x: 20, y: 412 });
      expect(s.c.drop()).toMatchObject({ ok: true, anchor: { edge: "left" }, side });
      s.tm.tick(20);
      expect(s.c.chatSide).toBe(side);
    }
  });
  it("reapply (đổi màn hình) giữ cỡ chat; Orb vẫn dính cạnh và lật phía khung chữ khi màn hình mới thấp hơn", () => {
    const s = setup({ displays: [D1] });
    s.c.enter(undefined, { chat: true });
    const before = s.w.bounds();
    expect(s.c.reapply()).toEqual(before);
    expect(s.w.bounds()).toEqual(before);
    s.c.enter({ edge: "left", t: 0.52 }, { chat: true });
    expect(s.c.chatSide).toBe("below");
    s.sc.displays = [SMALL];
    const small = s.c.reapply()!;
    expect(small.width).toBe(ORB_CHAT_W);
    expect(small.height).toBeLessThan(ORB_CHAT_H); // màn hình thấp: co lại cho vừa, không tràn
    expect(small.y + small.height).toBeLessThanOrEqual(SMALL.workArea.height + 1e-6);
    expect(s.c.chatSide).toBe("above");
    expect(orbNow(s).x).toBeCloseTo(ORB_CHAT_EDGE - near, 6);
    expect(s.w.bounds().y).toBeGreaterThanOrEqual(0);
  });

  it("onSpot: chỉ báo khi cửa sổ đã đứng yên ở chỗ mới (cuối cú trượt, đổi màn hình), không báo giữa chừng hay khi không chat", () => {
    const s = setup({ displays: [D1] });
    s.c.enter(undefined, { chat: true });
    drag(s, { x: 768, y: 800 });
    const r = s.c.drop();
    expect(r).toMatchObject({ side: "above" });
    s.tm.tick(3);
    expect(s.onSpot).not.toHaveBeenCalled();
    expect(s.c.chatSide).toBe("below"); // còn trượt với bố cục cũ
    s.tm.tick(20);
    expect(s.onSpot).toHaveBeenCalledTimes(1);
    expect(s.onSpot).toHaveBeenLastCalledWith(r.ok ? { side: r.side, room: r.room } : null);
    expect(s.c.chatSide).toBe("above");
    s.sc.displays = [SMALL];
    s.c.reapply();
    expect(s.onSpot).toHaveBeenCalledTimes(2);
    s.c.enter();
    drag(s, { x: 20, y: 300 }); s.c.drop(); s.tm.tick(20); s.c.reapply();
    expect(s.onSpot).toHaveBeenCalledTimes(2);
  });
  it("nắm lại Orb giữa cú trượt có lật phía: quả cầu vẫn ở dưới con trỏ", () => {
    const s = setup();
    s.c.enter(undefined, { chat: true });
    drag(s, { x: 768, y: 700 });
    s.c.drop();
    s.tm.tick(4); // cửa sổ còn trượt với bố cục cũ (below)
    s.sc.cursor = orbCenter(orbBoxOf(s.w.bounds(), "below"));
    s.c.dragStart();
    s.sc.cursor = { x: 768, y: 400 };
    s.tm.tick();
    expect(orbCenter(orbNow(s)).y).toBeCloseTo(400, 0);
  });
  it("đổi màn hình giữa cú trượt: cửa sổ dừng ở chỗ reapply đặt, không bị cú trượt cũ kéo ra ngoài màn hình mới", () => {
    const s = setup({ displays: [D1] });
    s.c.enter(undefined, { chat: true });
    drag(s, { x: 1536, y: 400 });
    s.c.drop();
    s.tm.tick(3);
    s.sc.displays = [SMALL];
    const want = s.c.reapply();
    s.tm.tick(20);
    expect(s.w.bounds()).toEqual(want);
  });
});

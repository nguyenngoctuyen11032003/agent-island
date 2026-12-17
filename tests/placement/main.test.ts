import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_WINDOW } from "../../src/core/placement";
import {
  applyPlacement, configFromSettings, createPlacementController, listDisplays, parseChoice,
  type DisplayLike, type PlaceConfig, type ScreenLike, type WindowLike,
} from "../../src/main/placement/controller";
import { createPlaceService, parsePlaceArgs } from "../../src/main/placement/service";

const D1: DisplayLike = { id: 1, label: "Built-in", bounds: { x: 0, y: 0, width: 1536, height: 864 }, workArea: { x: 0, y: 0, width: 1536, height: 824 }, scaleFactor: 1.25, internal: true };
const D2: DisplayLike = { id: 2, label: "", bounds: { x: 1536, y: -100, width: 1280, height: 720 }, workArea: { x: 1536, y: -100, width: 1280, height: 680 }, scaleFactor: 1.5 };

function fakeScreen(displays: DisplayLike[], cursor = { x: 10, y: 10 }) {
  const handlers = new Map<string, Set<(...a: unknown[]) => void>>();
  const s: ScreenLike & { displays: DisplayLike[]; cursor: { x: number; y: number }; emit(e: string): void; count(e: string): number } = {
    displays, cursor,
    getAllDisplays: () => s.displays,
    getPrimaryDisplay: () => ({ id: s.displays[0]!.id }),
    getCursorScreenPoint: () => s.cursor,
    on: (e, cb) => { (handlers.get(e) ?? handlers.set(e, new Set()).get(e)!).add(cb); return s; },
    removeListener: (e, cb) => { handlers.get(e)?.delete(cb); return s; },
    emit: (e) => handlers.get(e)?.forEach((cb) => cb()),
    count: (e) => handlers.get(e)?.size ?? 0,
  };
  return s;
}
function fakeWin(init = { x: 0, y: 0, width: 1, height: 1 }, rescale?: (b: typeof init) => typeof init) {
  let b = { ...init };
  const w: WindowLike & { setBounds: ReturnType<typeof vi.fn>; destroyed: boolean } = {
    destroyed: false, isDestroyed: () => w.destroyed, getBounds: () => ({ ...b }),
    setBounds: vi.fn((n: typeof init) => { b = rescale ? rescale({ ...n }) : { ...n }; }),
  };
  return w;
}
const cfg = (over: Partial<PlaceConfig> = {}): PlaceConfig => ({ choice: "primary", prefs: { align: "center", offsetX: 0, offsetY: 0, avoidNotch: false }, hotZone: { widthPx: 320, heightPx: 6 }, ...over });

describe("kích thước cửa sổ khớp window.ts", () => {
  it("DEFAULT_WINDOW = WIN_TALL_W/WIN_TALL_H/WIN_H", () => {
    const src = readFileSync("src/main/window.ts", "utf8");
    const n = (name: string) => Number(new RegExp(`export const ${name} = (\\d+)`).exec(src)?.[1]);
    expect(DEFAULT_WINDOW.width).toBe(n("WIN_TALL_W"));
    expect(DEFAULT_WINDOW.height).toBe(n("WIN_TALL_H"));
    expect(DEFAULT_WINDOW.minHeight).toBe(n("WIN_H"));
  });
});

describe("configFromSettings", () => {
  it("không có mảnh ui → mặc định; có thì kẹp giá trị", () => {
    expect(configFromSettings({ display: "primary", features: {} })).toEqual(cfg());
    const c = configFromSettings({ display: 3, features: { ui: { placement: { align: "left", offsetX: 99999, offsetY: -4, avoidNotch: true }, hotzone: { widthPx: 500, heightPx: 8 } } } });
    expect(c).toEqual({ choice: 3, prefs: { align: "left", offsetX: 600, offsetY: 0, avoidNotch: true }, hotZone: { widthPx: 500, heightPx: 8 } });
    expect(configFromSettings({ display: "weird", features: null }).choice).toBe("primary");
  });
  it("parseChoice", () => {
    expect(parseChoice("cursor")).toBe("cursor");
    expect(parseChoice(0)).toBe(0);
    for (const bad of [-1, 1.5, Number.NaN, "2", null, undefined, {}]) expect(parseChoice(bad)).toBeNull();
  });
});

describe("applyPlacement", () => {
  it("đúng MỘT setBounds; gọi lại cùng cấu hình thì không gọi nữa", () => {
    const s = fakeScreen([D1, D2]), w = fakeWin();
    const r = applyPlacement(w, s, cfg())!;
    expect(w.setBounds).toHaveBeenCalledTimes(1);
    expect(w.setBounds).toHaveBeenCalledWith(r.bounds);
    applyPlacement(w, s, cfg());
    expect(w.setBounds).toHaveBeenCalledTimes(1);
  });
  it("cửa sổ đã hủy: không làm gì", () => {
    const w = fakeWin(); w.destroyed = true;
    expect(applyPlacement(w, fakeScreen([D1]), cfg())).toBeNull();
    expect(w.setBounds).not.toHaveBeenCalled();
  });
  it("Windows co giãn cửa sổ khi đổi tỷ lệ DPI: sửa đúng thêm một lần, không lặp", () => {
    const w = fakeWin(undefined, (b) => ({ ...b, width: Math.round(b.width * 1.2), height: Math.round(b.height * 1.2) }));
    applyPlacement(w, fakeScreen([D1]), cfg());
    expect(w.setBounds).toHaveBeenCalledTimes(2);
  });
  it("chọn màn hình đã rút: quay về màn chính", () => {
    const r = applyPlacement(fakeWin(), fakeScreen([D1]), cfg({ choice: 2 }))!;
    expect(r.fellBack).toBe(true);
    expect(r.displayId).toBe(1);
  });
  it("choice cursor theo vị trí con trỏ hiện tại", () => {
    const s = fakeScreen([D1, D2], { x: 2000, y: 100 });
    expect(applyPlacement(fakeWin(), s, cfg({ choice: "cursor" }))!.displayId).toBe(2);
  });
});

describe("controller: sự kiện màn hình có debounce", () => {
  function setup() {
    vi.useFakeTimers();
    const screen = fakeScreen([D1]); const win = fakeWin();
    const onPlaced = vi.fn(), onDisplays = vi.fn();
    const c = createPlacementController({ screen, getWindow: () => win, getConfig: () => cfg(), onPlaced, onDisplays, debounceMs: 100 });
    c.start();
    return { screen, win, c, onPlaced, onDisplays };
  }
  it("một loạt sự kiện dồn dập → một lần áp", () => {
    const { screen, win, onPlaced, onDisplays } = setup();
    for (let i = 0; i < 10; i++) { screen.emit("display-metrics-changed"); screen.emit("display-added"); }
    expect(win.setBounds).not.toHaveBeenCalled();
    vi.advanceTimersByTime(99);
    expect(win.setBounds).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(win.setBounds).toHaveBeenCalledTimes(1);
    expect(onPlaced).toHaveBeenCalledTimes(1);
    expect(onDisplays).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
  it("rút màn hình: island chuyển về màn còn lại", () => {
    vi.useFakeTimers();
    const screen = fakeScreen([D1, D2]); const win = fakeWin();
    let choice: PlaceConfig["choice"] = 2;
    const c = createPlacementController({ screen, getWindow: () => win, getConfig: () => cfg({ choice }), debounceMs: 50 });
    c.start(); c.refresh();
    expect(c.last()!.displayId).toBe(2);
    screen.displays = [D1]; screen.emit("display-removed");
    vi.advanceTimersByTime(60);
    expect(c.last()).toMatchObject({ displayId: 1, fellBack: true });
    expect(win.getBounds().x).toBeLessThan(1536);
    choice = "primary";
    vi.useRealTimers();
  });
  it("stop gỡ người nghe và hủy hẹn giờ; start hai lần không nghe đúp", () => {
    const { screen, win, c } = setup();
    c.start();
    expect(screen.count("display-added")).toBe(1);
    screen.emit("display-added");
    c.stop();
    expect(["display-added", "display-removed", "display-metrics-changed"].map((e) => screen.count(e))).toEqual([0, 0, 0]);
    vi.advanceTimersByTime(500);
    expect(win.setBounds).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
  it("applyOverride áp cấu hình tạm; refresh quay về cấu hình lưu", () => {
    const { win, c } = setup();
    c.applyOverride(cfg({ prefs: { align: "left", offsetX: 0, offsetY: 0, avoidNotch: false } }));
    const left = win.getBounds().x;
    c.refresh();
    expect(win.getBounds().x).toBeGreaterThan(left);
    vi.useRealTimers();
  });
  it("người nghe ném lỗi không làm hỏng vị trí", () => {
    vi.useFakeTimers();
    const win = fakeWin();
    const c = createPlacementController({ screen: fakeScreen([D1]), getWindow: () => win, getConfig: () => cfg(), onPlaced: () => { throw new Error("x"); } });
    expect(() => c.refresh()).not.toThrow();
    expect(win.setBounds).toHaveBeenCalled();
    vi.useRealTimers();
  });
  it("chưa có cửa sổ → không làm gì", () => {
    const c = createPlacementController({ screen: fakeScreen([D1]), getWindow: () => null, getConfig: () => cfg() });
    expect(c.refresh()).toBeNull();
  });
});

describe("listDisplays", () => {
  it("nhãn rỗng → #id; cờ primary/internal", () => {
    const l = listDisplays(fakeScreen([D1, D2]));
    expect(l).toEqual([
      { id: 1, label: "Built-in", primary: true, scaleFactor: 1.25, bounds: D1.bounds, internal: true },
      { id: 2, label: "#2", primary: false, scaleFactor: 1.5, bounds: D2.bounds, internal: false },
    ]);
  });
});

describe("service place:* (kiểm tham số chặt)", () => {
  const mk = (ctl = null as ReturnType<typeof createPlacementController> | null, settings: { display?: unknown; features?: unknown } = { display: "primary", features: {} }) =>
    createPlaceService({ screen: () => fakeScreen([D1, D2]), controller: () => ctl, settings: () => settings });
  it("từ chối kiểu sai / khóa lạ / đối tượng không thuần", () => {
    const svc = mk();
    const bad: unknown[] = [null, 5, "x", [], { align: "top" }, { align: 3 }, { offsetX: "5" }, { offsetX: Number.NaN }, { offsetY: Infinity }, { avoidNotch: 1 }, { pushWindows: "no" }, { evil: true }, Object.create({ align: "left" }), JSON.parse('{"__proto__":{"a":1}}')];
    for (const b of bad) {
      expect(svc.preview(b)).toEqual({ ok: false, error: "bad-args" });
      expect(svc.apply(b)).toEqual({ ok: false, error: "bad-args" });
    }
    for (const d of [-1, 1.5, "2", {}, "all"]) expect(svc.preview({}, d)).toEqual({ ok: false, error: "bad-display" });
  });
  it("kẹp giá trị ngoài miền và trả placement đã chuẩn hóa", () => {
    const r = mk().preview({ align: "right", offsetX: 99999, offsetY: -50, avoidNotch: true });
    expect(r).toMatchObject({ ok: true, placement: { align: "right", offsetX: 600, offsetY: 0, avoidNotch: true }, display: "primary" });
  });
  it("thiếu trường → giữ giá trị đang lưu; display số/cursor hợp lệ", () => {
    const svc = mk(null, { display: 2, features: { ui: { placement: { align: "left", offsetX: 10, offsetY: 5, avoidNotch: false } } } });
    const r = svc.preview({ offsetY: 20 });
    expect(r).toMatchObject({ ok: true, placement: { align: "left", offsetX: 10, offsetY: 20 }, display: 2 });
    expect((r as { result: { displayId: number } }).result.displayId).toBe(2);
    expect(svc.preview({}, "cursor")).toMatchObject({ ok: true, display: "cursor" });
  });
  it("preview không đụng cửa sổ; apply gọi controller đúng một lần; chưa gắn controller → applied:false", () => {
    const win = fakeWin();
    const c = createPlacementController({ screen: fakeScreen([D1, D2]), getWindow: () => win, getConfig: () => cfg() });
    const svc = mk(c);
    svc.preview({ align: "left" });
    expect(win.setBounds).not.toHaveBeenCalled();
    const r = svc.apply({ align: "left" });
    expect(win.setBounds).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: true, applied: true });
    expect(mk(null).apply({ align: "left" })).toMatchObject({ ok: true, applied: false });
  });
  it("parsePlaceArgs: giá trị thập phân được làm tròn", () => {
    const p = parsePlaceArgs({ offsetX: 10.6 }, undefined, cfg());
    expect(p.ok && p.cfg.prefs.offsetX).toBe(11);
  });
});

describe("feature place: đăng ký kênh", () => {
  it("đăng ký đúng PLACE_CHANNELS trong tiền tố place:, và displays trả DisplayInfo[]", async () => {
    vi.resetModules();
    vi.doMock("electron", () => ({ screen: { getAllDisplays: () => [D1], getPrimaryDisplay: () => ({ id: 1 }), getCursorScreenPoint: () => ({ x: 0, y: 0 }), on: () => {}, removeListener: () => {} } }));
    const { PLACE_CHANNELS } = await import("../../src/core/m7-types");
    const { register } = await import("../../src/main/features/place");
    const handlers = new Map<string, (...a: unknown[]) => unknown>();
    const f = { id: "place", settings: () => ({ display: "primary", features: {} }), handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn); }, broadcast: vi.fn(), onSettings: () => () => {} };
    register(f as never);
    expect([...handlers.keys()].sort()).toEqual(PLACE_CHANNELS.map((c) => `place:${c}`).sort());
    expect(handlers.get("place:displays")!({})).toEqual([expect.objectContaining({ id: 1, primary: true, internal: true })]);
    expect(handlers.get("place:apply")!({}, "bad")).toEqual({ ok: false, error: "bad-args" });
    vi.doUnmock("electron");
  });
});

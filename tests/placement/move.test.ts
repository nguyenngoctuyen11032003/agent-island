// Dời island: đúng chỗ, ngay lập tức, không bị cắt mất, không cần tắt/bật lại.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { isPackaged: true }, BrowserWindow: class {}, screen: {} }));

import { computePlacement, type PlaceDisplay, type PlacementPrefs } from "../../src/core/placement";
import { createPlacementController, wirePlacementPower, type DisplayLike, type PlaceConfig, type ScreenLike } from "../../src/main/placement/controller";
import { createOrbWindowController } from "../../src/main/placement/orb";
import { setIslandShape, settleIsland } from "../../src/main/window";
import { makeTl } from "../../src/renderer/placement/i18n";
import { PlacementSettings } from "../../src/renderer/placement/PlacementSettings";
import { PlacementView } from "../../src/renderer/placement/PlacementView";
import { mount } from "../i18n/ime-harness";

afterEach(() => vi.useRealTimers());

const area = (x: number) => ({ x, y: 0, width: 1920, height: 1080 });
const D1: DisplayLike = { id: 1, bounds: area(0), workArea: area(0), scaleFactor: 1 };
const D2: DisplayLike = { id: 2, bounds: area(1920), workArea: area(1920), scaleFactor: 1.5 };
const prefs: PlacementPrefs = { align: "center", offsetX: 0, offsetY: 0, avoidNotch: false };

function env(choice: PlaceConfig["choice"] = "cursor") {
  const cursor = { x: 10, y: 10 };
  const handlers = new Map<string, () => void>();
  const screen: ScreenLike = { getAllDisplays: () => [D1, D2], getPrimaryDisplay: () => ({ id: 1 }), getCursorScreenPoint: () => ({ ...cursor }), on: (e, cb) => handlers.set(e, cb), removeListener: (e) => handlers.delete(e) };
  let b = { x: 0, y: 0, width: 1, height: 1 };
  const win = { isDestroyed: () => false, getBounds: () => b, setBounds: vi.fn((n: typeof b) => { b = n; }) };
  const cfg: PlaceConfig = { choice, prefs, hotZone: { widthPx: 320, heightPx: 6 } };
  const state = { expanded: false };
  const onPlaced = vi.fn();
  const c = createPlacementController({ screen, getWindow: () => win, getConfig: () => cfg, canFollow: () => !state.expanded, onPlaced });
  return { c, cursor, win, cfg, state, onPlaced, emit: (e: string) => handlers.get(e)?.() };
}

describe("màn hình có chuột", () => {
  it("chuột sang màn khác thì island đi theo; đang bung, khóa máy hoặc đã dừng thì không", () => {
    vi.useFakeTimers();
    const e = env();
    e.c.refresh(); e.c.start();
    const move = (x: number) => { e.cursor.x = x; vi.advanceTimersByTime(500); return e.c.last()!.displayId; };
    expect(move(2500)).toBe(2);
    e.state.expanded = true;
    expect(move(10)).toBe(2);
    e.state.expanded = false; e.c.pause(true);
    expect(move(10)).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
    e.c.pause(false);
    expect(move(10)).toBe(1);
    e.c.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("lựa chọn khác thì không có hẹn giờ nào", () => {
    vi.useFakeTimers();
    const e = env("primary");
    e.c.refresh(); e.c.start();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("máy dậy, mở khóa, màn hình đổi", () => {
  it("áp lại lần hai nếu Windows dời cửa sổ sau lượt đầu", () => {
    vi.useFakeTimers();
    const e = env("primary");
    e.c.start(); e.c.refresh();
    const want = e.win.getBounds();
    const on = new Map<string, () => void>();
    wirePlacementPower({ on: (ev, f) => on.set(ev, f), removeListener: (ev) => on.delete(ev) }, e.c);
    for (const trigger of [() => on.get("resume")!(), () => on.get("unlock-screen")!(), () => e.emit("display-added")]) {
      trigger();
      vi.advanceTimersByTime(300);
      e.win.setBounds({ ...want, x: 0 }); // Windows dời muộn
      vi.advanceTimersByTime(1500);
      expect(e.win.getBounds()).toEqual(want);
    }
  });
});

describe("cửa sổ island sau khi đặt chỗ", () => {
  it("đặt lại vùng hình dạng đang lưu (ngay và sau 150 ms) và giành lại trên cùng; đang ẩn thì không động vào thứ tự", () => {
    vi.useFakeTimers();
    let visible = true;
    const shapes: unknown[] = [];
    const win = { isDestroyed: () => false, isVisible: () => visible, setShape: (s: unknown) => shapes.push(s), setIgnoreMouseEvents: () => {}, setAlwaysOnTop: vi.fn(), moveTop: vi.fn() };
    setIslandShape(win as never, { left: 100, top: 8, right: 300, bottom: 44 });
    settleIsland(win as never);
    vi.advanceTimersByTime(200);
    expect(shapes).toHaveLength(3);
    expect(shapes[2]).toEqual(shapes[0]);
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true, "screen-saver");
    expect(win.moveTop).toHaveBeenCalledTimes(1);
    visible = false;
    settleIsland(win as never);
    expect(win.moveTop).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(200);
    setIslandShape(win as never, null);
  });
});

describe("đổi màn hình lúc Orb đang hiện", () => {
  it("Orb chuyển sang màn mới; neo cũ renderer còn giữ không kéo nó về", () => {
    let b = { x: 800, y: 0, width: 660, height: 820 };
    const orb = createOrbWindowController({ screen: { getAllDisplays: () => [D1, D2], getPrimaryDisplay: () => ({ id: 1 }), getCursorScreenPoint: () => ({ x: 0, y: 0 }) }, getWindow: () => ({ isDestroyed: () => false, getBounds: () => b, setBounds: (n) => { b = n; } }), restoreIsland: () => {} });
    const old = { edge: "right" as const, t: 0.5, display: 1 };
    orb.enter(old);
    orb.moveTo(2);
    expect(b.x).toBeGreaterThanOrEqual(1920);
    const r = orb.enter(old);
    expect(r).toMatchObject({ ok: true, anchor: { display: 2 } });
    expect(b.x).toBeGreaterThanOrEqual(1920);
  });
});

describe("thanh trượt vị trí", () => {
  it("kéo: island dời theo nhịp ngắn, cài đặt chỉ lưu một lần khi ngừng kéo", async () => {
    vi.useFakeTimers();
    const apply = vi.fn(async () => ({ ok: false as const, error: "x" }));
    const onPlacement = vi.fn();
    const api = { displays: async () => [], preview: apply, apply, onDisplays: () => () => {} };
    const placement = { align: "center" as const, offsetX: 0, offsetY: 0, avoidNotch: false, pushWindows: false };
    const c = mount(() => PlacementSettings({ placement, display: "primary", onPlacement, api }));
    type View = { props: { placement: typeof placement; onPlacement(p: typeof placement): void } };
    for (let i = 1; i <= 20; i++) {
      (c.render() as unknown as View).props.onPlacement({ ...placement, offsetX: i * 4 });
      vi.advanceTimersByTime(16);
    }
    expect(apply.mock.calls.length).toBeGreaterThan(3);
    expect(onPlacement).not.toHaveBeenCalled();
    expect((c.render() as unknown as View).props.placement.offsetX).toBe(80);
    vi.advanceTimersByTime(300);
    expect(onPlacement).toHaveBeenCalledTimes(1);
    expect(onPlacement).toHaveBeenCalledWith({ ...placement, offsetX: 80 });
    expect(apply).toHaveBeenLastCalledWith({ ...placement, offsetX: 80 }, "primary");
  });

  const narrow: PlaceDisplay = { id: 1, bounds: { x: 0, y: 0, width: 1366, height: 768 }, workArea: { x: 0, y: 0, width: 1366, height: 728 }, scaleFactor: 1, internal: false, primary: true };
  const place = (align: PlacementPrefs["align"], d = narrow) => computePlacement({ displays: [d], choice: "primary", prefs: { ...prefs, align }, respectWorkAreaTop: true })!;

  it("miền trượt đúng bằng miền island nhúc nhích được", () => {
    expect(place("center").offsetXRange).toEqual({ min: -353, max: 353 });
    expect(place("left").offsetXRange).toEqual({ min: -8, max: 600 });
    expect(place("right").offsetXRange).toEqual({ min: -600, max: 8 });
    const html = renderToStaticMarkup(createElement(PlacementView, { t: makeTl("vi"), status: "ready", displays: [], choice: "primary", placement: { ...prefs, offsetX: 600, pushWindows: false }, result: place("center"), onChoice: () => {}, onPlacement: () => {}, onReset: () => {}, onRetry: () => {} }));
    expect(html).toContain('min="-352"');
    expect(html).toContain('max="352"');
  });
  it("thanh tác vụ đặt dọc: căn trái/phải đứng cạnh thanh, không đè lên", () => {
    const leftBar = { ...narrow, workArea: { x: 60, y: 0, width: 1306, height: 768 } };
    const rightBar = { ...narrow, workArea: { x: 0, y: 0, width: 1306, height: 768 } };
    expect(place("left", leftBar).bounds.x).toBe(68);
    const r = place("right", rightBar).bounds;
    expect(r.x + r.width).toBe(1298);
    expect(place("center", leftBar).bounds.x).toBe(place("center").bounds.x);
    expect(computePlacement({ displays: [leftBar], choice: "primary", prefs: { ...prefs, align: "left", offsetX: -600 }, respectWorkAreaTop: true })!.bounds.x).toBe(60);
  });
});

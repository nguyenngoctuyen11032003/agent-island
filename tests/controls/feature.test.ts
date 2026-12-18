import { afterEach, describe, expect, it, vi } from "vitest";
import { allowMedia, register, settingsUri, startCapture } from "../../src/main/features/controls";
import type { CaptureGuard } from "../../src/main/modules/controls-win/capture-guard";
import type { FeatureContext } from "../../src/main/ipc-registry";
import { mainModule } from "../../src/main/modules/controls";
import { loadFeatures } from "../../src/main/settings-fragments";

process.env.AGENT_ISLAND_MOCK_CONTROLS = "1";

function ctx() {
  const handlers = new Map<string, (...a: unknown[]) => unknown>();
  const send = vi.fn();
  const settings = { features: loadFeatures(undefined), modules: { controls: true } };
  const c = { id: "controls", settings: () => settings, onSettings: () => () => {}, host: {} as never, handle: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn), send, broadcast: vi.fn(), log: vi.fn() } as unknown as FeatureContext;
  register(c);
  const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!({} as never, ...a);
  return { handlers, send, call, settings };
}

afterEach(() => { void mainModule?.stop(); });

describe("feature controls (IPC)", () => {
  it("chỉ đăng ký kênh trong tiền tố controls:/mirror:", () => {
    const { handlers } = ctx();
    expect([...handlers.keys()].sort()).toEqual(["controls:capture", "controls:cmd", "controls:config", "controls:open-settings", "controls:state", "controls:watch"]);
  });

  it("module tắt → trạng thái module-off, lệnh bị từ chối", async () => {
    const { call } = ctx();
    expect((call("controls:state") as { audio: { reason: string } }).audio.reason).toBe("module-off");
    await expect(call("controls:cmd", { type: "mute", muted: true })).resolves.toEqual({ ok: false, reason: "module-off" });
    expect(call("controls:watch", true)).toBe(false);
  });

  it("module bật → lệnh chạy, trạng thái phát qua controls:state", async () => {
    const { call, send, settings } = ctx();
    await mainModule!.start({ settings: () => settings } as never);
    await expect(call("controls:cmd", { type: "mute", muted: true })).resolves.toEqual({ ok: true });
    const last = send.mock.calls.filter((c) => c[0] === "controls:state").at(-1)?.[1] as { audio: { master: { muted: boolean } } };
    expect(last.audio.master.muted).toBe(true);
  });

  it("watch chỉ nhận boolean", async () => {
    const { call, settings } = ctx();
    await mainModule!.start({ settings: () => settings } as never);
    expect(call("controls:watch", "yes")).toBe(false);
    expect(call("controls:watch", true)).toBe(true);
    expect(call("controls:watch", false)).toBe(true);
  });

  it("config trả mảnh cài đặt đã kiểm tra", () => {
    const { call } = ctx();
    expect(call("controls:config")).toEqual({ mirrorFlip: true, wifiScan: true, appVolumes: true });
  });
});

describe("settingsUri", () => {
  it("chỉ URI ms-settings cố định", () => {
    expect(settingsUri("wifi")).toBe("ms-settings:network-wifi");
    expect(settingsUri("bluetooth")).toBe("ms-settings:bluetooth");
    expect(settingsUri("sound")).toBe("ms-settings:sound");
    expect(settingsUri("https://evil.example")).toBeNull();
    expect(settingsUri({ toString: () => "wifi" })).toBeNull();
  });
});

describe("allowMedia (quyền camera/mic)", () => {
  it("chỉ cửa sổ island; camera chỉ khi module controls bật; mic giữ như cũ", () => {
    expect(allowMedia({ permission: "media", isIsland: true, mediaTypes: ["audio"], controlsOn: false })).toBe(true);
    expect(allowMedia({ permission: "media", isIsland: true, mediaTypes: ["video"], controlsOn: false })).toBe(false);
    expect(allowMedia({ permission: "media", isIsland: true, mediaTypes: ["video"], controlsOn: true })).toBe(true);
    expect(allowMedia({ permission: "media", isIsland: false, mediaTypes: ["audio"], controlsOn: true })).toBe(false);
    expect(allowMedia({ permission: "geolocation", isIsland: true, mediaTypes: [], controlsOn: true })).toBe(false);
    expect(allowMedia({ permission: "media", isIsland: true, mediaTypes: undefined, controlsOn: true })).toBe(true);
    expect(allowMedia({ permission: "media", isIsland: true, mediaTypes: ["unknown"], controlsOn: false })).toBe(true);
    expect(allowMedia({ permission: "media", isIsland: true, mediaTypes: ["audio", "video"], controlsOn: false })).toBe(false);
  });
});

describe("controls:capture", () => {
  const guard = () => ({ begin: vi.fn(), end: vi.fn(), active: vi.fn(() => false), dispose: vi.fn() }) satisfies CaptureGuard;
  const sender = () => ({ isDestroyed: () => false, send: vi.fn() }) as never;
  const win = () => ({ isDestroyed: () => false, setContentProtection: vi.fn() }) as never;

  it("chế độ lạ → invalid, không mở gì, không bật bảo vệ", async () => {
    const g = guard();
    for (const bad of [undefined, null, "video", "SHOT", 1, { mode: "shot" }, ["shot"]]) await expect(startCapture(g, sender(), bad, () => win())).resolves.toEqual({ ok: false, reason: "invalid" });
    expect(g.begin).not.toHaveBeenCalled();
  });

  it("module tắt → module-off", async () => {
    const g = guard();
    await expect(startCapture(g, sender(), "shot", () => win())).resolves.toEqual({ ok: false, reason: "module-off" });
    expect(g.begin).not.toHaveBeenCalled();
  });

  it("module bật: bật bảo vệ TRƯỚC khi mở Snipping Tool, thu gọn island khi thành công; quay giữ lâu hơn chụp", async () => {
    const { settings } = ctx();
    await mainModule!.start({ settings: () => settings } as never);
    const g = guard(); const s = sender();
    await expect(startCapture(g, s, "shot", () => win())).resolves.toEqual({ ok: true });
    expect(g.begin).toHaveBeenCalledTimes(1);
    expect((s as unknown as { send: { mock: { calls: unknown[][] } } }).send.mock.calls).toEqual([["collapse", "capture"]]);
    expect(g.end).not.toHaveBeenCalled();
    const g2 = guard();
    await startCapture(g2, sender(), "record", () => win());
    expect(g2.begin.mock.calls[0]![0]).toBeGreaterThan(g.begin.mock.calls[0]![0] as number);
  });

  it("mở thất bại → tắt bảo vệ ngay và không thu gọn island", async () => {
    const { settings } = ctx();
    process.env.AGENT_ISLAND_MOCK_CONTROLS_OPTS = JSON.stringify({ capture: { status: "ok", shot: true, record: false } });
    await mainModule!.start({ settings: () => settings } as never);
    delete process.env.AGENT_ISLAND_MOCK_CONTROLS_OPTS;
    const g = guard(); const s = sender();
    await expect(startCapture(g, s, "record", () => win())).resolves.toEqual({ ok: false, reason: "unsupported" });
    expect(g.begin).toHaveBeenCalledTimes(1);
    expect(g.end).toHaveBeenCalledTimes(1);
    expect((s as unknown as { send: { mock: { calls: unknown[][] } } }).send.mock.calls).toEqual([]);
  });
});

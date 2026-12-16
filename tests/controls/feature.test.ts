import { afterEach, describe, expect, it, vi } from "vitest";
import { allowMedia, register, settingsUri } from "../../src/main/features/controls";
import type { FeatureContext } from "../../src/main/ipc-registry";
import { mainModule } from "../../src/main/modules/controls";
import { loadFeatures } from "../../src/main/settings-fragments";

process.env.AGENT_ISLAND_MOCK_CONTROLS = "1";

function ctx() {
  const handlers = new Map<string, (...a: unknown[]) => unknown>();
  const send = vi.fn();
  const settings = { features: loadFeatures(undefined), modules: { controls: true } };
  const c = { id: "controls", settings: () => settings, host: {} as never, handle: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn), send, broadcast: vi.fn(), log: vi.fn() } as unknown as FeatureContext;
  register(c);
  const call = (ch: string, ...a: unknown[]) => handlers.get(ch)!({} as never, ...a);
  return { handlers, send, call, settings };
}

afterEach(() => { void mainModule?.stop(); });

describe("feature controls (IPC)", () => {
  it("chỉ đăng ký kênh trong tiền tố controls:/mirror:", () => {
    const { handlers } = ctx();
    expect([...handlers.keys()].sort()).toEqual(["controls:cmd", "controls:config", "controls:open-settings", "controls:state", "controls:watch"]);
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

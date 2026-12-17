import { afterEach, describe, expect, it, vi } from "vitest";
import { onProfileChanged, profile } from "../../src/renderer/profiles/client";
import { mergeSettings } from "../../src/renderer/profiles/settings/usePrefs";
import { sanitizeSnapshot } from "../../src/renderer/profiles/useProfile";
import { DEFAULT_PROFILE_SETTINGS } from "../../src/core/profile-types";
import { snap } from "./fixtures";

type G = { window?: unknown };
afterEach(() => { delete (globalThis as G).window; });

describe("client IPC", () => {
  it("thiếu cầu window.island.profile → lời gọi reject (giao diện hiện trạng thái lỗi, không vỡ)", async () => {
    await expect(profile.state()).rejects.toThrow(/bridge missing/);
    expect(onProfileChanged(() => {})).toBeTypeOf("function");
  });
  it("có cầu: gọi đúng tên kênh với đúng tham số, và đăng ký sự kiện 'changed'", async () => {
    const invoke = vi.fn(async () => true);
    const on = vi.fn(() => () => {});
    (globalThis as G).window = { island: { profile: { invoke, on } } };
    await profile.setOverride("movie", 60);
    await profile.excludeApp("movie", "vlc");
    expect(invoke).toHaveBeenNthCalledWith(1, "setOverride", "movie", 60);
    expect(invoke).toHaveBeenNthCalledWith(2, "excludeApp", "movie", "vlc");
    onProfileChanged(() => {});
    expect(on).toHaveBeenCalledWith("changed", expect.any(Function));
  });
  it("proxy không bị coi là Promise khi await (không gọi nhầm kênh 'then')", async () => {
    expect((profile as unknown as { then?: unknown }).then).toBeUndefined();
  });
});

describe("sanitizeSnapshot", () => {
  it("dữ liệu hợp lệ giữ nguyên; trường mảng/số hỏng được sửa", () => {
    const s = sanitizeSnapshot({ ...snap(), overlays: undefined, aftercare: null, hiddenCount: "x", because: 5 });
    expect(s).not.toBeNull();
    expect(s!.overlays).toEqual([]);
    expect(s!.aftercare).toEqual([]);
    expect(s!.hiddenCount).toBe(0);
    expect(s!.because).toBe("");
    expect(sanitizeSnapshot(snap())!.primary.id).toBe("meeting");
  });
  it("rác → null", () => {
    for (const x of [null, undefined, 5, "x", {}, { state: {}, primary: {} }]) expect(sanitizeSnapshot(x)).toBeNull();
  });
});

describe("mergeSettings", () => {
  it("rỗng/thiếu → mặc định; không chia sẻ tham chiếu với mặc định", () => {
    const s = mergeSettings(null);
    expect(s).toEqual(DEFAULT_PROFILE_SETTINGS);
    expect(s.playerApps).not.toBe(DEFAULT_PROFILE_SETTINGS.playerApps);
    s.playerApps.push("zzz");
    expect(DEFAULT_PROFILE_SETTINGS.playerApps).not.toContain("zzz");
  });
  it("trường sai kiểu được thay bằng mặc định, trường đúng được giữ", () => {
    const s = mergeSettings({ enabled: false, gameApps: "x" as never, hotkey: 5 as never, corrections: null as never, excludedApps: { movie: ["vlc"] } });
    expect(s.enabled).toBe(false);
    expect(s.gameApps).toEqual([]);
    expect(s.hotkey).toBe("");
    expect(s.corrections).toEqual([]);
    expect(s.excludedApps).toEqual({ movie: ["vlc"] });
  });
});

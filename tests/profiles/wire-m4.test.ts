import { describe, expect, it } from "vitest";
import { arbitrate } from "../../src/core/arbiter";
import type { Activity } from "../../src/core/activity";
import { mergeProfiles } from "../../src/core/profile-detect";
import { initialEngineState, profileView, step } from "../../src/core/profile-engine";
import { DEFAULT_PROFILE_SETTINGS, PROFILE_CHANNELS, type Signals } from "../../src/core/profile-types";
import { loadFeatures, mergeFeatures } from "../../src/main/settings-fragments";
import profiles from "../../src/main/settings-fragments/profiles";

const sig = (o: Partial<Signals> = {}): Signals => ({
  now: 1_000_000, minuteOfDay: 600, weekday: 2, calendarMeeting: "none", callApps: [], foreground: null, qns: 5, media: null, focusSession: false,
  screenShare: "no", captureApps: [], captureApps_: undefined, idleSec: 0, locked: false, battery: null, manualPrivacy: false, ...o,
} as unknown as Signals);
const act = (o: Partial<Activity>): Activity => ({ moduleId: "x", key: "k", priority: 1, persistent: true, createdAt: 1, summary: { icon: "bell", text: "t" }, ...o });

describe("fragment profiles", () => {
  it("mặc định hợp lệ và có trong FRAGMENTS", () => {
    const f = loadFeatures({});
    expect(f.profiles).toEqual(profiles.defaults);
  });
  it("loại hồ sơ riêng sai id, tên rỗng, chính sách lạ; kẹp số", () => {
    const p = profiles.validate({
      custom: [
        { id: "custom:abcdef01", name: "  Học  ", icon: "book", policy: { display: "hidden", urgent: "nope", normal: "inbox" }, rule: { apps: ["Code.exe", "../x"] }, enterMs: 9e9 },
        { id: "bad", name: "x" }, { id: "custom:abcdef02", name: "" },
      ],
      gameApps: ["Game.EXE", "a\\b", "x".repeat(100)], hotkey: "Ctrl+Alt+P", priority: ["meeting", "low-battery", "zzz", "meeting", "custom:abcdef01"],
    }, profiles.defaults);
    expect(p.custom).toHaveLength(1);
    expect(p.custom[0]).toMatchObject({ name: "Học", policy: { display: "hidden", urgent: "show", normal: "inbox" }, enterMs: 600_000, kind: "primary", builtin: false });
    expect(p.custom[0]!.rule.apps).toEqual(["code"]);
    expect(p.gameApps[0]).toBe("game");
    expect(p.gameApps.every((x) => x.length <= 64 && !x.includes("\\"))).toBe(true);
    expect(p.hotkey).toBe("Ctrl+Alt+P");
    expect(p.priority).toEqual(["meeting", "custom:abcdef01"]);
  });
  it("mergeFeatures vá từng trường; hotkey sai bị bỏ", () => {
    const a = loadFeatures({});
    const b = mergeFeatures(a, { profiles: { hotkey: "<script>", aftercare: false } });
    expect((b.profiles as { aftercare: boolean; hotkey: string }).aftercare).toBe(false);
    expect((b.profiles as { hotkey: string }).hotkey).toBe("");
  });
  it("builtinPatch chỉ nhận hồ sơ dựng sẵn, normal luôn bật", () => {
    const p = profiles.validate({ builtinPatch: { normal: { enabled: false }, zzz: { enabled: false }, movie: { exitMs: 1234, name: "Phim" } } }, profiles.defaults);
    expect(Object.keys(p.builtinPatch).sort()).toEqual(["movie", "normal"]);
    expect(p.builtinPatch.normal?.enabled).toBe(true);
    expect(mergeProfiles(p).find((x) => x.id === "movie")).toMatchObject({ name: "Phim", exitMs: 1234 });
  });
  it("kênh IPC khai báo đủ và tên hợp lệ với preload", () => {
    for (const c of PROFILE_CHANNELS) expect(c).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9:-]{0,62}$/);
    expect(PROFILE_CHANNELS).toContain("foreground");
  });
});

describe("hồ sơ → trọng tài (đường nối như snapshot.ts)", () => {
  const run = (signals: Signals, e = initialEngineState(signals.now - 60_000)) => {
    const s = DEFAULT_PROFILE_SETTINGS;
    const r = step(e, signals, s, []);
    return { view: profileView(r.state, mergeProfiles(s)), state: r.state };
  };
  it("họp (lịch chắc chắn): tin thường xuống hộp thư, cuộc gọi vẫn hiện", () => {
    const { view, state } = run(sig({ calendarMeeting: "certain" }));
    expect(state.primary).toBe("meeting");
    const arb = arbitrate({ activities: [act({ moduleId: "media", key: "now", priority: 1 }), act({ moduleId: "calls", key: "incall", priority: 3 })], now: 1_000_000, dnd: false, profile: view });
    expect(arb.primary?.moduleId).toBe("calls");
    expect("hidden" in arb && arb.hidden.some((h) => h.moduleId === "media" && !h.shown)).toBe(true);
  });
  it("agent xin quyền trong phim vẫn thấy được (chip, không bung)", () => {
    const fg = { exe: "vlc", path: "", cls: "", covers: true, zoomed: false, onIslandMonitor: true, ignored: false };
    const e0 = initialEngineState(0);
    let r = step(e0, sig({ now: 1000, foreground: fg, media: { playing: true, hasVideo: true, exe: "vlc" } }), DEFAULT_PROFILE_SETTINGS, []);
    r = step(r.next, sig({ now: 5000, foreground: fg, media: { playing: true, hasVideo: true, exe: "vlc" } }), DEFAULT_PROFILE_SETTINGS, []);
    expect(r.state.primary).toBe("movie");
    const view = profileView(r.state, mergeProfiles(DEFAULT_PROFILE_SETTINGS));
    const arb = arbitrate({ activities: [act({ moduleId: "agents", key: "wait:1", priority: 4 })], now: 6000, dnd: false, profile: view });
    expect(arb.primary?.key).toBe("wait:1");
    expect(arb.mode).not.toBe("notice");
    expect("chips" in arb && arb.chips).toContain("wait:1");
  });
  it("không có hồ sơ → kết quả giống trọng tài cũ (không có trường M4)", () => {
    const arb = arbitrate({ activities: [act({ priority: 2 })], now: 1_000_000, dnd: false });
    expect("hidden" in arb).toBe(false);
  });
});

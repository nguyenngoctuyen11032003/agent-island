import { describe, expect, it } from "vitest";
import { BUILTIN_OVERLAYS, BUILTIN_PRIMARY, type Profile, type ProfileId, type ProfileSettings, type Signals } from "../../src/core/profile-types";
import { builtinProfiles, enabledProfiles, evidenceFor, mergeProfiles, normApp, orderedPrimaries } from "../../src/core/profile-detect";
import { deepFreeze, fg, settings, sig } from "./core-helpers";

const prof = (id: ProfileId, st: ProfileSettings = settings()): Profile => {
  const p = mergeProfiles(st).find((x) => x.id === id);
  if (!p) throw new Error(`thiếu hồ sơ ${id}`);
  return p;
};
const ev = (id: ProfileId, s: Partial<Signals>, st: ProfileSettings = settings(), libs: string[] = []) => evidenceFor(prof(id, st), sig(s), st, libs);
const kinds = (id: ProfileId, s: Partial<Signals>, st?: ProfileSettings, libs?: string[]) => ev(id, s, st, libs).map((e) => e.kind);
const yes = (id: ProfileId, s: Partial<Signals>, st?: ProfileSettings, libs?: string[]) => expect(ev(id, s, st, libs).length).toBeGreaterThan(0);
const no = (id: ProfileId, s: Partial<Signals>, st?: ProfileSettings, libs?: string[]) => expect(ev(id, s, st, libs)).toEqual([]);

describe("hồ sơ dựng sẵn (bảng 8.3, trễ mục 8.2)", () => {
  const list = builtinProfiles(settings());
  const get = (id: string) => list.find((p) => p.id === id) as Profile;

  it("đủ 8 hồ sơ chính và 2 lớp phủ, đúng loại", () => {
    expect(list.map((p) => p.id)).toEqual([...BUILTIN_PRIMARY, ...BUILTIN_OVERLAYS]);
    for (const id of BUILTIN_PRIMARY) expect(get(id).kind).toBe("primary");
    for (const id of BUILTIN_OVERLAYS) expect(get(id).kind).toBe("overlay");
    expect(list).toHaveLength(10);
    expect(list.every((p) => p.builtin && p.enabled)).toBe(true);
  });

  it("chính sách mặc định đúng bảng", () => {
    const p = (id: string) => get(id).policy;
    expect(p("normal")).toMatchObject({ display: "full", urgent: "show", normal: "show", aftercare: "none" });
    expect(p("meeting")).toMatchObject({ display: "meeting-tools", urgent: "name-only", normal: "inbox-silent", aftercare: "after-meeting", hidePrivate: true });
    expect(p("focus")).toMatchObject({ display: "timer-only", urgent: "brief", normal: "inbox-silent", aftercare: "after-focus" });
    expect(p("presenting")).toMatchObject({ display: "hidden", urgent: "flag-only", normal: "inbox-silent", aftercare: "after-presentation", permission: "chip" });
    expect(p("movie")).toMatchObject({ display: "edge-reveal", urgent: "chip", normal: "inbox-silent", aftercare: "after-movie", permission: "chip" });
    expect(p("game")).toMatchObject({ display: "hud-optional", urgent: "sound-chip", normal: "inbox-silent", aftercare: "after-game", permission: "chip" });
    expect(p("sleep")).toMatchObject({ display: "hidden", urgent: "alarm-only", normal: "inbox-silent", aftercare: "morning" });
    expect(p("away")).toMatchObject({ display: "hidden", urgent: "per-settings", normal: "inbox", aftercare: "on-return" });
    expect(p("low-battery").sound).toBe("minimal");
    expect(p("private-share")).toMatchObject({ hidePrivate: true, sound: "minimal" });
  });

  it("enterMs/exitMs đúng mục 8.2", () => {
    const t = (id: string) => [get(id).enterMs, get(id).exitMs];
    expect(t("movie")).toEqual([3000, 10000]);
    expect(t("game")).toEqual([3000, 10000]);
    expect(t("meeting")).toEqual([0, 30000]);
    expect(t("presenting")).toEqual([0, 30000]);
    for (const id of ["normal", "focus", "sleep", "away", "low-battery"]) expect(t(id)).toEqual([0, 0]);
    expect(t("private-share")).toEqual([0, 10000]);
  });

  it("builtinPatch: đổi tên, tắt, trễ, rule, policy (một phần); normal không tắt được; không đổi đầu vào", () => {
    const st = deepFreeze(settings({
      builtinPatch: {
        movie: { name: "Phim của tôi", enterMs: 500, policy: { display: "hidden" } as never },
        game: { enabled: false }, normal: { enabled: false, exitMs: 999 },
        away: { rule: { apps: [], idleMinutes: 10 } },
      },
    }));
    const l = builtinProfiles(st);
    const g = (id: string) => l.find((p) => p.id === id) as Profile;
    expect(g("movie")).toMatchObject({ name: "Phim của tôi", enterMs: 500, exitMs: 10000 });
    expect(g("movie").policy).toMatchObject({ display: "hidden", urgent: "chip" }); // giữ phần còn lại
    expect(g("game").enabled).toBe(false);
    expect(g("normal")).toMatchObject({ enabled: true, exitMs: 0 });
    expect(g("away").rule.idleMinutes).toBe(10);
    expect(enabledProfiles(st).map((p) => p.id)).not.toContain("game");
    expect(mergeProfiles(st).map((p) => p.id)).toContain("game"); // danh sách đầy đủ vẫn có để hiện trong cài đặt
  });

  it("mergeProfiles nối hồ sơ riêng (builtin=false), bỏ id trùng", () => {
    const custom: Profile = { id: "custom:abc12345", name: "Code", icon: "tools", kind: "primary", builtin: true, enabled: true, rule: { apps: ["code"] }, policy: get("focus").policy, enterMs: 0, exitMs: 0 };
    const dup: Profile = { ...custom, id: "meeting", name: "Giả" };
    const m = mergeProfiles(settings({ custom: [custom, dup] }));
    expect(m).toHaveLength(11);
    expect(m.find((p) => p.id === "custom:abc12345")?.builtin).toBe(false);
    expect(m.find((p) => p.id === "meeting")?.name).toBe("Họp");
  });

  it("orderedPrimaries: theo priority, nối phần thiếu theo mặc định, normal luôn có, không phụ thuộc thứ tự custom", () => {
    const mk = (n: string): Profile => ({ id: `custom:${n}`, name: n, icon: "x", kind: "primary", builtin: false, enabled: true, rule: { apps: [n] }, policy: get("focus").policy, enterMs: 0, exitMs: 0 });
    const a = settings({ priority: ["game", "movie"], custom: [mk("bbbbbbbb"), mk("aaaaaaaa")] });
    const b = settings({ priority: ["game", "movie"], custom: [mk("aaaaaaaa"), mk("bbbbbbbb")] });
    const ids = (s: ProfileSettings) => orderedPrimaries(s).map((p) => p.id);
    expect(ids(a)).toEqual(["game", "movie", "presenting", "meeting", "focus", "sleep", "away", "custom:aaaaaaaa", "custom:bbbbbbbb", "normal"]);
    expect(ids(a)).toEqual(ids(b));
    expect(ids(settings({ priority: [] }))).toEqual(["presenting", "meeting", "game", "movie", "focus", "sleep", "away", "normal"]);
    expect(ids(settings({ priority: ["nope" as never, "low-battery", "game"] }))[0]).toBe("game");
  });
});

describe("chuẩn hóa tên", () => {
  it("chữ thường, bỏ .exe và đường dẫn", () => {
    expect(normApp("Teams.EXE")).toBe("teams");
    expect(normApp("C:\\Program Files\\VLC\\vlc.exe")).toBe("vlc");
    expect(normApp("  Zoom ")).toBe("zoom");
  });
});

describe("Họp", () => {
  it("lịch chắc chắn thì khớp", () => { expect(kinds("meeting", { calendarMeeting: "certain" })).toEqual(["calendar"]); });
  it("lịch có thể: chỉ khi có thêm mic/cam", () => {
    no("meeting", { calendarMeeting: "possible" });
    yes("meeting", { calendarMeeting: "possible", callApps: [{ exe: "obs64", kind: "cam" }] });
  });
  it("mic/cam do app họp dùng thì khớp; do app khác dùng thì không", () => {
    expect(ev("meeting", { callApps: [{ exe: "Teams.exe", kind: "mic" }] })).toEqual([{ kind: "call-app", detail: "teams" }]);
    no("meeting", { callApps: [{ exe: "audacity", kind: "mic" }] });
    no("meeting", { callApps: [{ exe: "recorder", kind: "cam" }], foreground: fg("code") });
  });
  it("app họp ở tiền cảnh: cần mic/cam; một mình thì không", () => {
    no("meeting", { foreground: fg("zoom") });
    expect(kinds("meeting", { foreground: fg("zoom"), callApps: [{ exe: "audiodg", kind: "mic" }] })).toEqual(["meeting-app-foreground"]);
  });
  it("tiền cảnh bị loại (ignored) thì không tính", () => {
    no("meeting", { foreground: fg("zoom", { ignored: true }), callApps: [{ exe: "audiodg", kind: "mic" }] });
  });
  it("meetingApps tùy chỉnh và rule.apps cộng thêm", () => {
    no("meeting", { callApps: [{ exe: "gather", kind: "mic" }] });
    yes("meeting", { callApps: [{ exe: "gather", kind: "mic" }] }, settings({ meetingApps: ["gather"] }));
    yes("meeting", { callApps: [{ exe: "gather", kind: "mic" }] }, settings({ builtinPatch: { meeting: { rule: { apps: ["gather"] } } } }));
  });
  it("bằng chứng theo thứ tự cố định (lịch, mic, tiền cảnh)", () => {
    expect(kinds("meeting", { calendarMeeting: "certain", foreground: fg("teams"), callApps: [{ exe: "teams", kind: "mic" }] }))
      .toEqual(["calendar", "call-app", "meeting-app-foreground"]);
  });
});

describe("Tập trung", () => {
  it("chỉ khi phiên Focus của island chạy", () => {
    yes("focus", { focusSession: true });
    no("focus", { focusSession: false, qns: 6 });
  });
});

describe("Trình chiếu", () => {
  it("QUNS_PRESENTATION_MODE (4)", () => { expect(kinds("presenting", { qns: 4 })).toEqual(["qns-presentation"]); });
  it("cửa sổ slideshow PowerPoint (lớp screenClass)", () => {
    expect(ev("presenting", { foreground: fg("POWERPNT.EXE", { cls: "screenClass", covers: true }) })).toEqual([{ kind: "slideshow-window", detail: "powerpnt" }]);
    no("presenting", { foreground: fg("powerpnt", { cls: "PPTFrameClass", covers: true }) });
  });
  it("chia sẻ màn hình chắc chắn kèm app chụp", () => {
    expect(ev("presenting", { screenShare: "yes", captureApps: ["Zoom.exe"] })).toEqual([{ kind: "capture-app", detail: "zoom" }]);
    no("presenting", { screenShare: "yes", captureApps: [] });
    no("presenting", { screenShare: "maybe", captureApps: ["zoom"] });
    no("presenting", { screenShare: "no", captureApps: ["zoom"] });
  });
  it("toàn màn hình ở màn hình khác một mình thì không đủ", () => {
    no("presenting", { foreground: fg("chrome", { covers: true, onIslandMonitor: false }) });
  });
});

describe("Xem phim", () => {
  const full = (exe: string, o: Parameters<typeof fg>[1] = {}) => fg(exe, { covers: true, ...o });
  it("toàn màn hình kèm video đang phát (SMTC)", () => {
    yes("movie", { foreground: full("somevideoapp"), media: { playing: true, hasVideo: true } });
    no("movie", { foreground: full("word"), media: { playing: true, hasVideo: false } }); // nhạc nền
    no("movie", { foreground: full("somevideoapp"), media: { playing: false, hasVideo: true } });
    no("movie", { foreground: fg("somevideoapp", { zoomed: true }), media: { playing: true, hasVideo: true } }); // không toàn màn hình
  });
  it("trình phát quen thuộc toàn màn hình (kể cả không có SMTC)", () => {
    expect(kinds("movie", { foreground: full("vlc") })).toEqual(["player-app", "fullscreen-video"]);
    yes("movie", { foreground: full("MPC-HC64.exe") });
    no("movie", { foreground: fg("vlc") }); // cửa sổ thường
  });
  it("trình duyệt (YouTube…) KHÔNG phải xem phim: island vẫn đầy đủ, kể cả toàn màn hình và đang phát video", () => {
    for (const b of ["chrome", "msedge", "firefox", "brave", "Chrome.exe"]) {
      no("movie", { foreground: full(b), media: { playing: true } });
      no("movie", { foreground: full(b), media: { playing: true, hasVideo: true } });
    }
  });
  it("người dùng chủ động thêm trình duyệt vào playerApps thì mới tính là trình phát", () => {
    yes("movie", { foreground: full("chrome"), media: { playing: true } }, settings({ playerApps: ["chrome"] }));
  });
  it("game thì không phải phim", () => {
    no("movie", { foreground: full("eldenring"), media: { playing: true, hasVideo: true } });
    no("movie", { foreground: full("othergame", { path: "D:\\Games\\Steam\\steamapps\\common\\X\\x.exe" }), media: { playing: true, hasVideo: true } }, settings(), ["D:\\Games\\Steam"]);
  });
  it("playerApps tùy chỉnh", () => {
    no("movie", { foreground: full("kodi") });
    yes("movie", { foreground: full("kodi") }, settings({ playerApps: ["kodi"] }));
  });
});

describe("Chơi game", () => {
  const full = (exe: string, o: Parameters<typeof fg>[1] = {}) => fg(exe, { covers: true, ...o });
  it("tiến trình thuộc danh sách game (không cần toàn màn hình)", () => {
    expect(ev("game", { foreground: fg("EldenRing.exe") })).toEqual([{ kind: "game-app", detail: "eldenring" }]);
    no("game", { foreground: fg("notepad") });
  });
  it("đường dẫn nằm trong thư mục thư viện game", () => {
    const f = fg("hades", { path: "D:\\SteamLibrary\\steamapps\\common\\Hades\\x64\\Hades.exe" });
    yes("game", { foreground: f }, settings(), ["d:/steamlibrary"]);
    yes("game", { foreground: f }, settings(), ["D:\\SteamLibrary\\"]);
    no("game", { foreground: f }, settings(), ["D:\\SteamLibrary2"]); // khác thư mục, chỉ trùng tiền tố chữ
    no("game", { foreground: f }, settings(), []);
    no("game", { foreground: fg("hades", { path: "" }) }, settings(), ["D:\\SteamLibrary"]);
  });
  it("D3D toàn màn hình (qns 3) + che kín thì là game; không che kín thì không", () => {
    expect(kinds("game", { qns: 3, foreground: full("unknowngame") })).toEqual(["qns-d3d"]);
    no("game", { qns: 3, foreground: fg("unknowngame") });
    no("game", { qns: 3, foreground: null });
  });
  it("qns 3 nhưng là trình phát/trình duyệt thì không là game", () => {
    no("game", { qns: 3, foreground: full("vlc"), media: { playing: true, hasVideo: true } });
    no("game", { qns: 3, foreground: full("chrome"), media: { playing: true, hasVideo: true } });
    no("game", { qns: 3, foreground: full("chrome") });
  });
  it("trình duyệt/trình phát nằm trong gameApps vẫn không bao giờ là game", () => {
    const st = settings({ gameApps: ["chrome", "vlc"] });
    no("game", { foreground: fg("chrome") }, st);
    no("game", { foreground: fg("vlc") }, st);
    no("game", { foreground: fg("chrome", { path: "D:\\Games\\chrome.exe" }) }, st, ["D:\\Games"]);
  });
});

describe("Ngủ", () => {
  const sleep = (extra: Partial<ProfileSettings["builtinPatch"]> = {}) => settings({ builtinPatch: { sleep: { rule: { apps: [], schedule: { startMin: 23 * 60, endMin: 7 * 60, days: [0, 1, 2, 3, 4, 5, 6] } } }, ...extra } });
  it("mặc định chưa có khung giờ thì không bao giờ khớp", () => { no("sleep", { minuteOfDay: 2 * 60 }); });
  it("qua nửa đêm: tối và sáng sớm khớp, ban ngày thì không", () => {
    const st = sleep();
    yes("sleep", { minuteOfDay: 23 * 60 }, st);
    yes("sleep", { minuteOfDay: 23 * 60 + 59 }, st);
    yes("sleep", { minuteOfDay: 0 }, st);
    yes("sleep", { minuteOfDay: 6 * 60 + 59 }, st);
    no("sleep", { minuteOfDay: 7 * 60 }, st);
    no("sleep", { minuteOfDay: 12 * 60 }, st);
    no("sleep", { minuteOfDay: 22 * 60 + 59 }, st);
  });
  it("qua nửa đêm theo ngày: sáng sớm tính theo ngày đã bắt đầu đêm đó", () => {
    const st = settings({ builtinPatch: { sleep: { rule: { apps: [], schedule: { startMin: 23 * 60, endMin: 7 * 60, days: [5] } } } } }); // chỉ đêm thứ Sáu
    yes("sleep", { weekday: 5, minuteOfDay: 23 * 60 + 30 }, st); // tối thứ Sáu
    yes("sleep", { weekday: 6, minuteOfDay: 3 * 60 }, st); // 3 giờ sáng thứ Bảy (vẫn là đêm thứ Sáu)
    no("sleep", { weekday: 5, minuteOfDay: 3 * 60 }, st); // 3 giờ sáng thứ Sáu thuộc đêm thứ Năm
    no("sleep", { weekday: 6, minuteOfDay: 23 * 60 + 30 }, st);
    yes("sleep", { weekday: 0, minuteOfDay: 3 * 60 }, sleep()); // Chủ nhật sáng sớm với mọi ngày
    const sun = settings({ builtinPatch: { sleep: { rule: { apps: [], schedule: { startMin: 23 * 60, endMin: 7 * 60, days: [0] } } } } });
    yes("sleep", { weekday: 1, minuteOfDay: 60 }, sun); // 1 giờ sáng thứ Hai = đêm Chủ nhật
  });
  it("khung trong cùng một ngày", () => {
    const st = settings({ builtinPatch: { sleep: { rule: { apps: [], schedule: { startMin: 13 * 60, endMin: 14 * 60, days: [1] } } } } });
    yes("sleep", { weekday: 1, minuteOfDay: 13 * 60 }, st);
    no("sleep", { weekday: 1, minuteOfDay: 14 * 60 }, st);
    no("sleep", { weekday: 2, minuteOfDay: 13 * 60 + 30 }, st);
  });
  it("khung rỗng (start = end) hoặc không có ngày thì không khớp", () => {
    no("sleep", { minuteOfDay: 60 }, settings({ builtinPatch: { sleep: { rule: { apps: [], schedule: { startMin: 60, endMin: 60, days: [1] } } } } }));
    no("sleep", { minuteOfDay: 60 }, settings({ builtinPatch: { sleep: { rule: { apps: [], schedule: { startMin: 0, endMin: 120, days: [] } } } } }));
  });
});

describe("Vắng mặt", () => {
  it("máy khóa", () => { expect(kinds("away", { locked: true })).toEqual(["locked"]); });
  it("không thao tác ≥ 5 phút (mặc định), đổi được", () => {
    no("away", { idleSec: 299 });
    yes("away", { idleSec: 300 });
    no("away", { idleSec: null });
    no("away", { idleSec: 300 }, settings({ builtinPatch: { away: { rule: { apps: [], idleMinutes: 10 } } } }));
    yes("away", { idleSec: 600 }, settings({ builtinPatch: { away: { rule: { apps: [], idleMinutes: 10 } } } }));
  });
});

describe("Lớp phủ", () => {
  it("Pin yếu: dưới 20% và không sạc", () => {
    yes("low-battery", { battery: { percent: 19, charging: false } });
    no("low-battery", { battery: { percent: 20, charging: false } });
    no("low-battery", { battery: { percent: 5, charging: true } });
    no("low-battery", { battery: null });
    yes("low-battery", { battery: { percent: 29, charging: false } }, settings({ builtinPatch: { "low-battery": { rule: { apps: [], batteryBelow: 30 } } } }));
  });
  it("Riêng tư khi chia sẻ: chia sẻ yes/maybe hoặc bật thủ công", () => {
    yes("private-share", { screenShare: "yes" });
    yes("private-share", { screenShare: "maybe" });
    expect(kinds("private-share", { manualPrivacy: true })).toEqual(["manual-privacy"]);
    no("private-share", { screenShare: "no" });
    expect(ev("private-share", { screenShare: "yes", captureApps: ["Zoom.exe", "obs64"] }).map((e) => e.detail)).toEqual(["obs64", "zoom"]);
  });
});

describe("bỏ qua tiền cảnh ignored, loại ứng dụng, sửa 'Sai rồi'", () => {
  it("foreground.ignored bị coi như không có tiền cảnh", () => {
    no("game", { foreground: fg("eldenring", { ignored: true }) });
    no("movie", { foreground: fg("vlc", { covers: true, ignored: true }) });
    no("presenting", { foreground: fg("powerpnt", { cls: "screenClass", ignored: true }) });
  });
  it("excludedApps theo hồ sơ: tiền cảnh bị loại thì không khớp; app chỉ trong bằng chứng bị loại thì bỏ bằng chứng đó", () => {
    const st = settings({ excludedApps: { game: ["EldenRing.exe"], meeting: ["discord"] } });
    no("game", { foreground: fg("eldenring") }, st);
    yes("movie", { foreground: fg("vlc", { covers: true }) }, st); // loại ở hồ sơ khác không ảnh hưởng
    no("meeting", { callApps: [{ exe: "discord", kind: "mic" }] }, st);
    expect(ev("meeting", { callApps: [{ exe: "discord", kind: "mic" }, { exe: "teams", kind: "mic" }] }, st)).toEqual([{ kind: "call-app", detail: "teams" }]);
  });
  it("correction (≥1 lần, cùng exe và cùng bằng chứng chính) thì không khớp", () => {
    const corr = { profile: "movie" as const, exe: "somevideoapp", instead: "normal" as const, count: 1, evidence: "media-playing" as const, at: 1 };
    const st = settings({ corrections: [corr] });
    const s = { foreground: fg("somevideoapp", { covers: true }), media: { playing: true, hasVideo: true } };
    expect(kinds("movie", s, st)).toEqual([]);
    yes("movie", s, settings()); // không có correction thì khớp
    yes("movie", { ...s, foreground: fg("othervideoapp", { covers: true }) }, st); // exe khác vẫn khớp
    yes("movie", { foreground: fg("vlc", { covers: true }) }, st); // bằng chứng chính khác (player-app)
    no("movie", { foreground: fg("othervideoapp", { covers: true }), media: { playing: true } }, settings({ corrections: [{ ...corr, exe: "" }] })); // exe rỗng = mọi ứng dụng
    yes("movie", s, settings({ corrections: [{ ...corr, count: 0 }] }));
  });
});

describe("hồ sơ riêng", () => {
  const mk = (rule: Profile["rule"]): Profile => ({ id: "custom:deadbeef", name: "Code", icon: "tools", kind: "primary", builtin: false, enabled: true, rule, policy: builtinProfiles(settings())[2]!.policy, enterMs: 0, exitMs: 0 });
  const evc = (rule: Profile["rule"], s: Partial<Signals>) => { const st = settings({ custom: [mk(rule)] }); return evidenceFor(prof("custom:deadbeef", st), sig(s), st); };
  it("khớp khi tiền cảnh thuộc apps", () => {
    expect(evc({ apps: ["Figma.exe"] }, { foreground: fg("figma") })).toHaveLength(1);
    expect(evc({ apps: ["figma"] }, { foreground: fg("code") })).toEqual([]);
  });
  it("khung giờ, vắng mặt, pin yếu (OR); luật rỗng không bao giờ khớp", () => {
    expect(evc({ apps: [], schedule: { startMin: 540, endMin: 600, days: [1] } }, {}).map((e) => e.kind)).toEqual(["schedule"]);
    expect(evc({ apps: [], idleMinutes: 1 }, { idleSec: 60 }).map((e) => e.kind)).toEqual(["idle"]);
    expect(evc({ apps: [], batteryBelow: 50 }, { battery: { percent: 10, charging: false } }).map((e) => e.kind)).toEqual(["battery"]);
    expect(evc({ apps: [] }, { idleSec: 99999, locked: true })).toEqual([]);
  });
});

describe("tính xác định và không đột biến", () => {
  const shuffle = <T>(a: T[], seed: number): T[] => {
    const r = [...a]; let x = seed;
    for (let i = r.length - 1; i > 0; i--) { x = (x * 1103515245 + 12345) & 0x7fffffff; const j = x % (i + 1); [r[i], r[j]] = [r[j] as T, r[i] as T]; }
    return r;
  };
  it("đảo thứ tự mảng đầu vào cho cùng bằng chứng", () => {
    const base = sig({
      calendarMeeting: "certain", foreground: fg("teams"), screenShare: "yes",
      callApps: [{ exe: "zoom", kind: "mic" }, { exe: "teams", kind: "cam" }, { exe: "discord", kind: "mic" }, { exe: "teams", kind: "mic" }],
      captureApps: ["obs64", "zoom", "teams"],
    });
    const st = settings();
    const ids: ProfileId[] = ["meeting", "presenting", "private-share", "game", "movie"];
    const ref = ids.map((id) => evidenceFor(prof(id, st), base, st));
    for (let seed = 1; seed <= 25; seed++) {
      const s2 = { ...base, callApps: shuffle(base.callApps, seed), captureApps: shuffle(base.captureApps, seed + 7) };
      const st2 = { ...st, meetingApps: shuffle(st.meetingApps, seed), gameApps: shuffle(st.gameApps, seed), playerApps: shuffle(st.playerApps, seed) };
      expect(ids.map((id) => evidenceFor(prof(id, st2), s2, st2))).toEqual(ref);
    }
  });
  it("không đổi đầu vào (đóng băng sâu)", () => {
    const st = deepFreeze(settings({ excludedApps: { game: ["x"] }, corrections: [{ profile: "game", exe: "y", instead: "normal", count: 1, evidence: "game-app", at: 1 }] }));
    const s = deepFreeze(sig({ foreground: fg("eldenring", { covers: true }), callApps: [{ exe: "teams", kind: "mic" }], captureApps: ["zoom"], media: { playing: true, hasVideo: true } }));
    const libs = deepFreeze(["D:\\Games"]);
    for (const p of mergeProfiles(st)) expect(() => evidenceFor(p, s, st, libs)).not.toThrow();
    expect(() => { builtinProfiles(st); enabledProfiles(st); orderedPrimaries(st); }).not.toThrow();
  });
  it("trả bản sao mới mỗi lần (sửa kết quả không ảnh hưởng lần sau)", () => {
    const a = builtinProfiles(settings());
    a[1]!.policy.urgent = "show"; a[1]!.rule.apps.push("x");
    const b = builtinProfiles(settings());
    expect(b[1]!.policy.urgent).toBe("name-only");
    expect(b[1]!.rule.apps).toEqual([]);
  });
});

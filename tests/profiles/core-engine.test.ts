import { describe, expect, it } from "vitest";
import type { Profile, ProfileSettings, Signals } from "../../src/core/profile-types";
import {
  clearOverride, cycleOverride, restoreOverride, excludeApp, explainBecause, explainOverlays, initialEngineState, learnWrong, profileView, resolvePolicy, setOverride, step,
} from "../../src/core/profile-engine";
import { mergeProfiles } from "../../src/core/profile-detect";
import { deepFreeze, fg, settings, sig, Sim, T0 } from "./core-helpers";

const S = 1000;
const MIN = 60 * S;
const MEET: Partial<Signals> = { calendarMeeting: "certain" };
const MOVIE: Partial<Signals> = { foreground: fg("vlc", { covers: true }) };
const GAME: Partial<Signals> = { foreground: fg("eldenring", { covers: true }) };
const SLEEP_ST = (days = [0, 1, 2, 3, 4, 5, 6]): ProfileSettings => settings({ builtinPatch: { sleep: { rule: { apps: [], schedule: { startMin: 23 * 60, endMin: 7 * 60, days } } } } });

describe("trạng thái ban đầu và hồ sơ mặc định", () => {
  it("không có tín hiệu thì ở Bình thường, lý do mặc định, không chờ gì", () => {
    const r = step(initialEngineState(T0), sig(), settings());
    expect(r.state).toEqual({ primary: "normal", overlays: [], since: T0, reasons: [{ kind: "default" }] });
    expect(r.wakeAt).toBeUndefined();
  });
  it("engine tắt (settings.enabled=false) thì luôn Bình thường", () => {
    const sim = new Sim(settings({ enabled: false }));
    sim.at(0, { ...MEET, screenShare: "yes" });
    expect(sim.last.state.primary).toBe("normal");
    expect(sim.last.state.overlays).toEqual([]);
  });
  it("hồ sơ bị tắt không bao giờ được chọn", () => {
    const sim = new Sim(settings({ builtinPatch: { meeting: { enabled: false } } }));
    sim.at(0, MEET);
    expect(sim.primary).toBe("normal");
  });
});

describe("trễ vào và ra từng hồ sơ (đồng hồ giả)", () => {
  it("Tập trung và Vắng mặt: vào và ra tức thì (0 ms)", () => {
    const sim = new Sim();
    expect(sim.at(0, { focusSession: true }).state.primary).toBe("focus");
    expect(sim.at(500, { focusSession: false }).state.primary).toBe("normal");
    expect(sim.at(600, { idleSec: 300 }).state.primary).toBe("away");
    expect(sim.at(700, { idleSec: 0 }).state.primary).toBe("normal");
    expect(sim.at(800, { locked: true }).state.primary).toBe("away");
  });

  it("Họp: vào ngay, rời sau đúng 30 giây không còn tín hiệu", () => {
    const sim = new Sim();
    expect(sim.at(0, MEET).state.primary).toBe("meeting");
    expect(sim.at(5 * S).state.primary).toBe("meeting");
    expect(sim.last.state.pending).toEqual({ to: "normal", at: T0 + 35 * S, mode: "exit" });
    expect(sim.last.wakeAt).toBe(T0 + 35 * S);
    expect(sim.at(35 * S - 1).state.primary).toBe("meeting");
    expect(sim.at(35 * S).state.primary).toBe("normal");
    expect(sim.last.state.pending).toBeUndefined();
    expect(sim.last.state.ended).toEqual({ id: "meeting", from: T0, to: T0 + 35 * S });
  });

  it("Họp: tín hiệu quay lại trong lúc chờ thì hủy chờ và đếm lại từ đầu", () => {
    const sim = new Sim();
    sim.at(0, MEET);
    sim.at(5 * S);
    expect(sim.at(10 * S, MEET).state.pending).toBeUndefined();
    sim.at(12 * S);
    expect(sim.last.state.pending?.at).toBe(T0 + 42 * S);
    expect(sim.at(41 * S).state.primary).toBe("meeting");
    expect(sim.at(42 * S).state.primary).toBe("normal");
  });

  it("Trình chiếu: vào ngay, rời sau 30 giây", () => {
    const sim = new Sim();
    expect(sim.at(0, { qns: 4 }).state.primary).toBe("presenting");
    sim.at(1 * S);
    expect(sim.last.wakeAt).toBe(T0 + 31 * S);
    expect(sim.at(30 * S).state.primary).toBe("presenting");
    expect(sim.at(31 * S).state.primary).toBe("normal");
  });

  it("Xem phim: vào sau 3 giây ổn định, rời sau 10 giây", () => {
    const sim = new Sim();
    expect(sim.at(0, MOVIE).state.primary).toBe("normal");
    expect(sim.last.state.pending).toEqual({ to: "movie", at: T0 + 3 * S, mode: "enter" });
    expect(sim.last.wakeAt).toBe(T0 + 3 * S);
    expect(sim.at(2999, MOVIE).state.primary).toBe("normal");
    expect(sim.at(3 * S, MOVIE).state.primary).toBe("movie");
    expect(sim.last.state.since).toBe(T0 + 3 * S);
    expect(sim.last.state.reasons.map((r) => r.kind)).toEqual(["player-app", "fullscreen-video"]);
    expect(sim.at(20 * S).state.primary).toBe("movie");
    expect(sim.last.wakeAt).toBe(T0 + 30 * S);
    expect(sim.at(30 * S - 1).state.primary).toBe("movie");
    expect(sim.at(30 * S).state.primary).toBe("normal");
  });

  it("Xem phim: tín hiệu chập chờn trước 3 giây thì không vào", () => {
    const sim = new Sim();
    sim.at(0, MOVIE);
    sim.at(1 * S); // mất tín hiệu → đếm lại
    sim.at(2 * S, MOVIE);
    expect(sim.at(4999, MOVIE).state.primary).toBe("normal");
    expect(sim.at(5 * S, MOVIE).state.primary).toBe("movie");
  });

  it("Chơi game: vào sau 3 giây, rời sau 10 giây", () => {
    const sim = new Sim();
    sim.at(0, GAME);
    expect(sim.primary).toBe("normal");
    expect(sim.at(3 * S, GAME).state.primary).toBe("game");
    sim.at(4 * S);
    expect(sim.last.state.pending).toEqual({ to: "normal", at: T0 + 14 * S, mode: "exit" });
    expect(sim.at(14 * S - 1).state.primary).toBe("game");
    expect(sim.at(14 * S).state.primary).toBe("normal");
    expect(sim.last.state.ended?.id).toBe("game");
  });

  it("Ngủ: vào/ra theo khung giờ, qua nửa đêm không bị gián đoạn", () => {
    const sim = new Sim(SLEEP_ST());
    expect(sim.at(0, { minuteOfDay: 22 * 60 + 59 }).state.primary).toBe("normal");
    expect(sim.at(1 * MIN, { minuteOfDay: 23 * 60, weekday: 1 }).state.primary).toBe("sleep");
    const since = sim.last.state.since;
    expect(sim.at(61 * MIN, { minuteOfDay: 0, weekday: 2 }).state.primary).toBe("sleep");
    expect(sim.last.state.since).toBe(since); // qua nửa đêm không vào lại
    expect(sim.at(7 * 60 * MIN, { minuteOfDay: 6 * 60 + 59, weekday: 2 }).state.primary).toBe("sleep");
    expect(sim.at(7 * 60 * MIN + MIN, { minuteOfDay: 7 * 60, weekday: 2 }).state.primary).toBe("normal");
    expect(sim.last.state.ended?.id).toBe("sleep");
  });

  it("Ngủ theo ngày: đêm không thuộc ngày đã chọn thì không ngủ", () => {
    const sim = new Sim(SLEEP_ST([5])); // chỉ đêm thứ Sáu
    expect(sim.at(0, { minuteOfDay: 23 * 60 + 30, weekday: 4 }).state.primary).toBe("normal");
    expect(sim.at(1 * S, { minuteOfDay: 23 * 60 + 30, weekday: 5 }).state.primary).toBe("sleep");
    expect(sim.at(2 * S, { minuteOfDay: 3 * 60, weekday: 6 }).state.primary).toBe("sleep");
  });
});

describe("độ ưu tiên", () => {
  it("nhiều hồ sơ cùng khớp thì chọn theo thứ tự mặc định (Trình chiếu > Họp > Game > Phim > Tập trung > Ngủ > Vắng mặt)", () => {
    const sim = new Sim(SLEEP_ST());
    const all: Partial<Signals> = { qns: 4, ...MEET, ...GAME, focusSession: true, idleSec: 9999, minuteOfDay: 23 * 60 + 30 };
    sim.at(0, all);
    sim.at(5 * S, all);
    expect(sim.primary).toBe("presenting");
    sim.at(6 * S, { ...all, qns: 3 });
    expect(sim.primary).toBe("presenting"); // đang giữ, rời phải chờ 30 giây
    const sim2 = new Sim(SLEEP_ST());
    const noPres = { ...all, qns: 5 };
    sim2.at(0, noPres); sim2.at(5 * S, noPres);
    expect(sim2.primary).toBe("meeting");
    const sim3 = new Sim(SLEEP_ST());
    const noMeet = { ...noPres, calendarMeeting: "none" as const };
    sim3.at(0, noMeet); sim3.at(5 * S, noMeet);
    expect(sim3.primary).toBe("game");
    const sim4 = new Sim(SLEEP_ST());
    const noGame = { ...noMeet, foreground: fg("code") };
    sim4.at(0, noGame);
    expect(sim4.primary).toBe("focus");
    sim4.at(1 * S, { ...noGame, focusSession: false });
    expect(sim4.primary).toBe("sleep");
    sim4.at(2 * S, { ...noGame, focusSession: false, minuteOfDay: 12 * 60 });
    expect(sim4.primary).toBe("away");
  });

  it("đổi settings.priority thì đổi người thắng", () => {
    const both: Partial<Signals> = { ...MEET, ...GAME };
    const def = new Sim();
    def.at(0, both); def.at(4 * S, both);
    expect(def.primary).toBe("meeting");
    const sim = new Sim(settings({ priority: ["game", "meeting"] }));
    sim.at(0, MEET);
    expect(sim.primary).toBe("meeting");
    sim.at(1 * S, both);
    expect(sim.at(3999 + 0, both).state.primary).toBe("meeting"); // game chưa ổn định 3 giây (từ giây 1)
    expect(sim.at(4 * S, both).state.primary).toBe("game");
  });

  it("hồ sơ ưu tiên cao hơn đã ổn định thì chiếm chỗ ngay, không chờ hồ sơ đang giữ rời", () => {
    const sim = new Sim();
    sim.at(0, GAME); sim.at(3 * S, GAME);
    expect(sim.primary).toBe("game");
    expect(sim.at(4 * S, { ...GAME, qns: 4 }).state.primary).toBe("presenting"); // Trình chiếu vào 0 ms
    expect(sim.last.state.ended?.id).toBe("game");
  });

  it("hồ sơ ưu tiên thấp hơn không giành chỗ của hồ sơ đang giữ", () => {
    const sim = new Sim();
    sim.at(0, MEET);
    const both = { ...MEET, ...GAME };
    sim.at(1 * S, both);
    sim.at(10 * S, both);
    expect(sim.primary).toBe("meeting");
    expect(sim.last.state.pending).toBeUndefined();
  });

  it("khi hồ sơ đang giữ hết hạn chờ thì rơi xuống hồ sơ ổn định kế tiếp, pending ghi đúng đích", () => {
    const sim = new Sim();
    sim.at(0, MEET);
    sim.at(1 * S, { ...MEET, ...GAME });
    sim.at(10 * S, GAME); // họp hết, game đã ổn định
    expect(sim.primary).toBe("meeting");
    expect(sim.last.state.pending).toEqual({ to: "game", at: T0 + 40 * S, mode: "exit" });
    expect(sim.at(40 * S, GAME).state.primary).toBe("game");
    expect(sim.last.state.since).toBe(T0 + 40 * S);
  });

  it("wakeAt = mốc sớm nhất trong nhiều hồ sơ đang chờ vào (hồ sơ có trễ vào khác nhau)", () => {
    const sim = new Sim(settings({ builtinPatch: { meeting: { enterMs: 5 * S } } }));
    const s = { ...MEET, ...MOVIE };
    sim.at(0, s);
    expect(sim.primary).toBe("normal");
    expect(sim.last.state.pending).toEqual({ to: "meeting", at: T0 + 5 * S, mode: "enter" }); // cái quan trọng nhất theo thứ tự
    expect(sim.last.wakeAt).toBe(T0 + 3 * S);
    expect(sim.at(3 * S, s).state.primary).toBe("movie");
    expect(sim.last.state.pending).toEqual({ to: "meeting", at: T0 + 5 * S, mode: "enter" });
    expect(sim.last.wakeAt).toBe(T0 + 5 * S);
    expect(sim.at(5 * S, s).state.primary).toBe("meeting");
    expect(sim.last.state.ended?.id).toBe("movie");
  });

  it("hồ sơ riêng nằm trong priority được chọn theo thứ tự", () => {
    const custom: Profile = { id: "custom:cafe0001", name: "Thiết kế", icon: "palette", kind: "primary", builtin: false, enabled: true, rule: { apps: ["figma"] }, policy: mergeProfiles(settings())[2]!.policy, enterMs: 0, exitMs: 0 };
    const sim = new Sim(settings({ custom: [custom], priority: ["custom:cafe0001"] }));
    sim.at(0, { foreground: fg("figma") });
    expect(sim.primary).toBe("custom:cafe0001");
    sim.at(1 * S, { foreground: fg("code") });
    expect(sim.primary).toBe("normal");
  });
});

describe("Alt+Tab không làm island nhấp nháy", () => {
  it("đang chơi game: Alt+Tab 200 lần xen kẽ vẫn ở Chơi game, không có hồ sơ nào kết thúc", () => {
    const sim = new Sim();
    sim.at(0, GAME); sim.at(3 * S, GAME);
    expect(sim.primary).toBe("game");
    const since = sim.last.state.since;
    for (let i = 1; i <= 200; i++) {
      const r = sim.at(3 * S + i * 200, i % 2 ? { foreground: fg("chrome") } : GAME);
      expect(r.state.primary).toBe("game");
      expect(r.state.since).toBe(since);
      expect(r.state.ended).toBeUndefined();
    }
  });

  it("đang xem phim: Alt+Tab 200 lần xen kẽ vẫn ở Xem phim", () => {
    const sim = new Sim();
    sim.at(0, MOVIE); sim.at(3 * S, MOVIE);
    for (let i = 1; i <= 200; i++) {
      const r = sim.at(3 * S + i * 300, i % 2 ? { foreground: fg("word") } : MOVIE);
      expect(r.state.primary).toBe("movie");
      expect(r.state.ended).toBeUndefined();
    }
  });

  it("đang ở Bình thường: chuyển qua lại với game 200 lần (mỗi lần dưới 3 giây) không bao giờ vào Chơi game", () => {
    const sim = new Sim();
    for (let i = 0; i < 200; i++) {
      const r = sim.at(i * 500, i % 2 ? { foreground: fg("chrome") } : GAME);
      expect(r.state.primary).toBe("normal");
      expect(r.state.ended).toBeUndefined();
    }
  });

  it("rời game đủ 10 giây liên tục thì mới thoát; quay lại sát giờ thì không", () => {
    const sim = new Sim();
    sim.at(0, GAME); sim.at(3 * S, GAME);
    sim.at(4 * S);
    expect(sim.at(14 * S - 1, GAME).state.primary).toBe("game"); // quay lại trước mốc
    sim.at(15 * S);
    expect(sim.at(25 * S - 1).state.primary).toBe("game");
    expect(sim.at(25 * S).state.primary).toBe("normal");
  });
});

describe("ghi đè thủ công", () => {
  it("setOverride thắng mọi thứ cho tới until, hết hạn thì tự về tự động", () => {
    const sim = new Sim();
    sim.at(0, MEET);
    expect(sim.primary).toBe("meeting");
    sim.eng = setOverride(sim.eng, "movie", 60, T0 + 1 * S);
    const r = sim.at(2 * S, MEET);
    expect(r.state.primary).toBe("movie");
    expect(r.state.reasons).toEqual([{ kind: "override", detail: "movie" }]);
    expect(r.state.override).toEqual({ profile: "movie", until: T0 + 1 * S + 60 * MIN, setAt: T0 + 1 * S });
    expect(r.state.pending).toBeUndefined();
    expect(r.wakeAt).toBe(T0 + 1 * S + 60 * MIN);
    expect(sim.at(30 * MIN, { ...MEET, qns: 4 }).state.primary).toBe("movie"); // trình chiếu cũng không thắng được
    sim.at(31 * MIN, MEET); // trình chiếu tự động đã hết sau 30 giây chờ
    const until = T0 + 1 * S + 60 * MIN - T0;
    expect(sim.at(until - 1, MEET).state.primary).toBe("movie");
    const e = sim.at(until, MEET);
    expect(e.state.primary).toBe("meeting"); // hết hạn → về tự động
    expect(e.state.override).toBeUndefined();
    expect(e.next.override).toBeUndefined();
    expect(e.state.ended).toEqual({ id: "movie", from: T0 + 2 * S, to: T0 + until });
  });

  it("hết hạn về hồ sơ tự động đang ổn định ngay (không phải chờ trễ vào lại)", () => {
    const sim = new Sim();
    sim.eng = setOverride(sim.eng, "focus", 1, T0);
    sim.at(S, GAME);
    sim.at(30 * S, GAME);
    expect(sim.primary).toBe("focus");
    expect(sim.at(MIN, GAME).state.primary).toBe("game"); // game đã khớp từ giây 1, ổn định từ lâu
  });

  it("clearOverride bỏ ngay; không đổi trạng thái cũ", () => {
    const sim = new Sim();
    const withOv = setOverride(sim.eng, "game", 30, T0);
    expect(withOv.override?.profile).toBe("game");
    expect(sim.eng.override).toBeUndefined(); // không đột biến bản cũ
    const cleared = clearOverride(withOv);
    expect(cleared.override).toBeUndefined();
    expect(withOv.override).toBeDefined();
    sim.eng = withOv;
    expect(sim.at(S).state.primary).toBe("game");
    sim.eng = clearOverride(sim.eng);
    expect(sim.at(2 * S).state.primary).toBe("normal");
  });

  it("số phút bị kẹp 1..720; NaN → 60", () => {
    const e = initialEngineState(T0);
    expect(setOverride(e, "focus", 0, T0).override?.until).toBe(T0 + 1 * MIN);
    expect(setOverride(e, "focus", 99999, T0).override?.until).toBe(T0 + 720 * MIN);
    expect(setOverride(e, "focus", Number.NaN, T0).override?.until).toBe(T0 + 60 * MIN);
  });

  it("ghi đè vào hồ sơ không tồn tại/lớp phủ/đã tắt thì bị bỏ qua", () => {
    const sim = new Sim(settings({ builtinPatch: { game: { enabled: false } } }));
    for (const id of ["low-battery", "game", "custom:nope0000"] as const) {
      sim.eng = setOverride(initialEngineState(T0), id, 60, T0);
      const r = sim.at(S);
      expect(r.state.primary).toBe("normal");
      expect(r.state.override).toBeUndefined();
    }
  });

  it("lớp phủ vẫn tính khi đang bị ghi đè (bảo vệ riêng tư)", () => {
    const sim = new Sim();
    sim.eng = setOverride(sim.eng, "movie", 60, T0);
    expect(sim.at(S, { screenShare: "yes" }).state.overlays).toEqual(["private-share"]);
  });

  it("cycleOverride: tự động → các hồ sơ theo thứ tự → tự động", () => {
    const st = settings({ builtinPatch: { sleep: { enabled: false } } });
    let e = initialEngineState(T0);
    const seen: string[] = [];
    for (let i = 0; i < 9; i++) {
      e = cycleOverride(e, st, T0 + i);
      seen.push(e.override?.profile ?? "auto");
    }
    expect(seen).toEqual(["normal", "meeting", "focus", "presenting", "movie", "game", "away", "auto", "normal"]);
    expect(cycleOverride(initialEngineState(T0), st, T0).override?.until).toBe(T0 + 60 * MIN);
    // ghi đè đã hết hạn coi như không có
    const old = setOverride(initialEngineState(T0), "movie", 1, T0);
    expect(cycleOverride(old, st, T0 + 5 * MIN).override?.profile).toBe("normal");
  });
});

describe("lớp phủ", () => {
  it("Pin yếu: bật/tắt tức thì, độc lập hồ sơ chính", () => {
    const sim = new Sim();
    sim.at(0, { ...MEET, battery: { percent: 15, charging: false } });
    expect(sim.last.state).toMatchObject({ primary: "meeting", overlays: ["low-battery"] });
    sim.at(S, { ...MEET, battery: { percent: 15, charging: true } });
    expect(sim.last.state.overlays).toEqual([]);
    expect(sim.last.state.primary).toBe("meeting");
  });

  it("Riêng tư khi chia sẻ: bật tức thì, rời sau đúng 10 giây", () => {
    const sim = new Sim();
    expect(sim.at(0, { screenShare: "yes" }).state.overlays).toEqual(["private-share"]);
    expect(sim.at(1 * S).state.overlays).toEqual(["private-share"]);
    expect(sim.last.wakeAt).toBe(T0 + 11 * S);
    expect(sim.at(11 * S - 1).state.overlays).toEqual(["private-share"]);
    expect(explainOverlays(sim.eng)).toEqual([{ overlay: "private-share", lines: [{ key: "profile.because.capture-app", kind: "capture-app", detail: "yes", profile: "private-share" }] }]);
    expect(sim.at(11 * S).state.overlays).toEqual([]);
    expect(sim.last.wakeAt).toBeUndefined();
  });

  it("Riêng tư: chia sẻ quay lại trong 10 giây thì giữ nguyên, đếm lại khi mất lần nữa", () => {
    const sim = new Sim();
    sim.at(0, { screenShare: "yes" });
    sim.at(5 * S);
    sim.at(8 * S, { screenShare: "maybe" });
    sim.at(9 * S);
    expect(sim.last.wakeAt).toBe(T0 + 19 * S);
    expect(sim.at(18 * S).state.overlays).toEqual(["private-share"]);
    expect(sim.at(19 * S).state.overlays).toEqual([]);
  });

  it("che riêng tư thủ công bật lớp phủ", () => {
    expect(new Sim().at(0, { manualPrivacy: true }).state.overlays).toEqual(["private-share"]);
  });

  it("wakeAt khi bị ghi đè là min(hết ghi đè, trễ lớp phủ)", () => {
    const sim = new Sim();
    sim.eng = setOverride(sim.eng, "focus", 60, T0);
    sim.at(0, { screenShare: "yes" });
    sim.at(2 * S);
    expect(sim.last.wakeAt).toBe(T0 + 12 * S);
    sim.at(30 * S);
    expect(sim.last.wakeAt).toBe(T0 + 60 * MIN);
  });
});

describe("học 'Sai rồi' và loại ứng dụng", () => {
  const inMovieViaApp = (st: ProfileSettings) => {
    const sim = new Sim(st);
    const s: Partial<Signals> = { foreground: fg("somevideoapp", { covers: true }), media: { playing: true, hasVideo: true } };
    sim.at(0, s); sim.at(3 * S, s);
    return { sim, s };
  };

  it("thêm correction (hồ sơ hiện tại, exe tiền cảnh, bằng chứng chính, instead=normal), lần sau tăng count", () => {
    const st = deepFreeze(settings());
    const { sim } = inMovieViaApp(st);
    expect(sim.primary).toBe("movie");
    const c1 = learnWrong(st, sim.last.state, "SomeVideoApp.exe", T0 + 10 * S);
    expect(c1).toEqual([{ profile: "movie", exe: "somevideoapp", instead: "normal", count: 1, evidence: "media-playing", at: T0 + 10 * S }]);
    expect(st.corrections).toEqual([]); // không đổi đầu vào
    const c2 = learnWrong({ ...st, corrections: c1 }, sim.last.state, "somevideoapp", T0 + 20 * S);
    expect(c2).toEqual([{ profile: "movie", exe: "somevideoapp", instead: "normal", count: 2, evidence: "media-playing", at: T0 + 20 * S }]);
    expect(c1[0]?.count).toBe(1); // bản cũ nguyên vẹn
    const c3 = learnWrong({ ...st, corrections: c2 }, sim.last.state, "othervideoapp", T0 + 30 * S);
    expect(c3).toHaveLength(2);
  });

  it("sau khi học thì lần sau không vào hồ sơ đó với cùng ứng dụng và bằng chứng", () => {
    const { sim } = inMovieViaApp(settings());
    const corrections = learnWrong(sim.st, sim.last.state, "somevideoapp", T0 + 5 * S);
    const { sim: sim2, s } = inMovieViaApp(settings({ corrections }));
    expect(sim2.primary).toBe("normal");
    sim2.at(60 * S, s);
    expect(sim2.primary).toBe("normal");
    // ứng dụng khác vẫn vào bình thường
    const sim3 = new Sim(settings({ corrections }));
    const s3: Partial<Signals> = { foreground: fg("othervideoapp", { covers: true }), media: { playing: true, hasVideo: true } };
    sim3.at(0, s3); sim3.at(3 * S, s3);
    expect(sim3.primary).toBe("movie");
  });

  it("không học khi đang ở Bình thường, đang bị ghi đè, hay không có bằng chứng chính", () => {
    const st = settings();
    const normal = new Sim(st);
    expect(learnWrong(st, normal.last.state, "chrome", T0)).toEqual([]);
    const sim = new Sim(st);
    sim.eng = setOverride(sim.eng, "movie", 60, T0);
    sim.at(S, MOVIE);
    expect(learnWrong(st, sim.last.state, "vlc", T0)).toEqual([]);
    expect(learnWrong(st, { primary: "game", overlays: [], since: T0, reasons: [] }, "x", T0)).toEqual([]);
  });

  it("excludeApp thêm exe chuẩn hóa, không trùng, không đổi bản cũ; engine tôn trọng", () => {
    const st = deepFreeze(settings());
    const ex = excludeApp(st, "game", "EldenRing.exe");
    expect(ex).toEqual({ game: ["eldenring"] });
    expect(excludeApp({ ...st, excludedApps: ex }, "game", "eldenring")).toEqual({ game: ["eldenring"] });
    expect(excludeApp({ ...st, excludedApps: ex }, "movie", "vlc")).toEqual({ game: ["eldenring"], movie: ["vlc"] });
    expect(st.excludedApps).toEqual({});
    const sim = new Sim(settings({ excludedApps: ex }));
    sim.at(0, GAME); sim.at(5 * S, GAME);
    expect(sim.primary).toBe("normal");
  });
});

describe("giải thích 'Bật vì' và chính sách hợp", () => {
  it("explainBecause trả cấu trúc, không chuỗi cứng", () => {
    const sim = new Sim();
    sim.at(0, { ...MEET, foreground: fg("teams"), callApps: [{ exe: "Teams", kind: "mic" }] });
    expect(explainBecause(sim.last.state)).toEqual([
      { key: "profile.because.calendar", kind: "calendar", detail: "certain", profile: "meeting" },
      { key: "profile.because.call-app", kind: "call-app", detail: "teams", profile: "meeting" },
      { key: "profile.because.meeting-app-foreground", kind: "meeting-app-foreground", detail: "teams", profile: "meeting" },
    ]);
    expect(explainBecause(new Sim().last.state)).toEqual([{ key: "profile.because.default", kind: "default", profile: "normal" }]);
  });

  it("lý do cập nhật theo thời gian trong khi vẫn ở cùng hồ sơ (since giữ nguyên)", () => {
    const sim = new Sim();
    sim.at(0, MEET);
    sim.at(S, { ...MEET, callApps: [{ exe: "zoom", kind: "cam" }] });
    expect(sim.last.state.reasons.map((r) => r.kind)).toEqual(["calendar", "call-app"]);
    expect(sim.last.state.since).toBe(T0);
  });

  it("resolvePolicy: lớp phủ chỉ siết (hidePrivate OR, sound nhỏ hơn, permission chip)", () => {
    const st = settings();
    const profiles = mergeProfiles(st);
    const sim = new Sim(st);
    sim.at(0, { focusSession: true, screenShare: "yes" });
    const p = resolvePolicy(sim.last.state, profiles);
    expect(p).toMatchObject({ display: "timer-only", urgent: "brief", normal: "inbox-silent", hidePrivate: true, sound: "minimal" });
    sim.at(1 * S, { qns: 4 });
    expect(resolvePolicy(sim.last.state, profiles).sound).toBe("off"); // Trình chiếu "off" không bị lớp phủ nới lên "minimal"
    const view = profileView(sim.last.state, profiles);
    expect(view).toMatchObject({ primary: "presenting", overlays: ["private-share"], overridden: false });
    sim.eng = setOverride(sim.eng, "game", 5, T0);
    expect(profileView(sim.at(2 * S).state, profiles)).toMatchObject({ primary: "game", overridden: true });
  });
});

describe("tính xác định, tuần tự hóa, không đột biến", () => {
  const script: Array<[number, Partial<Signals>]> = [
    [0, { ...MEET, callApps: [{ exe: "teams", kind: "mic" }, { exe: "zoom", kind: "cam" }], captureApps: ["zoom", "obs64"], screenShare: "yes" }],
    [2 * S, { ...GAME, callApps: [{ exe: "zoom", kind: "cam" }, { exe: "teams", kind: "mic" }], captureApps: ["obs64", "zoom"], screenShare: "yes" }],
    [6 * S, { ...GAME, battery: { percent: 10, charging: false } }],
    [40 * S, { ...MOVIE, media: { playing: true, hasVideo: true } }],
    [45 * S, { ...MOVIE, media: { playing: true, hasVideo: true }, focusSession: true }],
    [70 * S, { focusSession: true }],
  ];
  it("đảo thứ tự mảng đầu vào cho cùng kết quả từng bước", () => {
    const a = new Sim(settings());
    const rev = <T>(x: T[]): T[] => [...x].reverse();
    const st2 = settings();
    st2.meetingApps = rev(st2.meetingApps); st2.gameApps = rev(st2.gameApps); st2.playerApps = rev(st2.playerApps);
    const b = new Sim(st2);
    for (const [ms, o] of script) {
      const o2: Partial<Signals> = { ...o, ...(o.callApps ? { callApps: rev(o.callApps) } : {}), ...(o.captureApps ? { captureApps: rev(o.captureApps) } : {}) };
      const ra = a.at(ms, o), rb = b.at(ms, o2);
      expect(rb.state).toEqual(ra.state);
      expect(rb.wakeAt).toBe(ra.wakeAt);
      expect(rb.next).toEqual(ra.next);
    }
  });

  it("EngineState là JSON thuần: khôi phục từ JSON cho cùng kết quả", () => {
    const a = new Sim(), b = new Sim();
    for (const [ms, o] of script) {
      const ra = a.at(ms, o);
      b.eng = JSON.parse(JSON.stringify(b.eng));
      const rb = b.at(ms, o);
      expect(rb).toEqual(ra);
    }
  });

  it("không đột biến đầu vào: đóng băng sâu trạng thái, tín hiệu, cài đặt, thư viện", () => {
    const st = deepFreeze(settings({ excludedApps: { game: ["x"] }, corrections: [{ profile: "game", exe: "y", instead: "normal", count: 1, evidence: "game-app", at: 1 }] }));
    const libs = deepFreeze(["D:\\Games"]);
    let eng = deepFreeze(initialEngineState(T0));
    for (const [ms, o] of script) {
      const s = deepFreeze(sig({ ...o, now: T0 + ms }));
      const before = JSON.stringify(eng);
      const r = step(eng, s, st, libs);
      expect(JSON.stringify(eng)).toBe(before);
      eng = deepFreeze(r.next);
    }
    const st2 = deepFreeze(initialEngineState(T0));
    expect(() => { setOverride(st2, "focus", 5, T0); clearOverride(st2); cycleOverride(st2, st, T0); learnWrong(st, { primary: "movie", overlays: [], since: T0, reasons: [{ kind: "media-playing" }] }, "chrome", T0); excludeApp(st, "movie", "vlc"); }).not.toThrow();
  });

  it("thư viện game: đường dẫn nằm trong thư mục quét được thì vào Chơi game", () => {
    const sim = new Sim(settings(), ["D:\\SteamLibrary"]);
    const s: Partial<Signals> = { foreground: fg("hades", { path: "D:\\SteamLibrary\\steamapps\\common\\Hades\\Hades.exe" }) };
    sim.at(0, s); sim.at(3 * S, s);
    expect(sim.primary).toBe("game");
    expect(sim.last.state.reasons).toEqual([{ kind: "game-app", detail: "hades" }]);
  });
});

describe("khôi phục ghi đè sau khi khởi động lại (A3-03)", () => {
  const now = T0 + 10 * MIN;
  it("còn hạn và hồ sơ còn tồn tại thì nạp lại", () => {
    const o = restoreOverride({ profile: "focus", until: now + 5 * MIN, setAt: T0 }, mergeProfiles(settings()), now);
    expect(o).toEqual({ profile: "focus", until: now + 5 * MIN, setAt: T0 });
    const st = { ...initialEngineState(now), override: o };
    expect(step(st, sig(), settings()).state.primary).toBe("focus");
  });
  it("hết hạn, id không có, kiểu sai, hạn quá xa thì bỏ", () => {
    const ps = mergeProfiles(settings());
    expect(restoreOverride({ profile: "focus", until: now - 1, setAt: T0 }, ps, now)).toBeUndefined();
    expect(restoreOverride({ profile: "custom:deadbeef", until: now + MIN, setAt: T0 }, ps, now)).toBeUndefined();
    expect(restoreOverride({ profile: "focus", until: "x" }, ps, now)).toBeUndefined();
    expect(restoreOverride({ profile: "focus", until: now + 13 * 60 * MIN, setAt: T0 }, ps, now)).toBeUndefined();
    expect(restoreOverride(null, ps, now)).toBeUndefined();
    expect(restoreOverride({ profile: "dark-overlay", until: now + MIN, setAt: T0 }, ps, now)).toBeUndefined();
  });
});

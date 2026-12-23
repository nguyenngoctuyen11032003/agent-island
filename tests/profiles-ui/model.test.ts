import { describe, expect, it } from "vitest";
import type { Evidence } from "../../src/core/profile-types";
import { builtinProfiles } from "../../src/core/profile-detect";
import { makeTp, profileName } from "../../src/renderer/profiles/i18n";
import {
  addApps, aftercareText, badgeModel, becauseLine, becauseText, canMove, canRemove, clockText, correctionLine, draftErrorTexts, effectivePriority, excludedRows, formatDuration, formatLeft,
  hhmmToMin, isValidExe, minToHHMM, movePriority, newCustomId, newCustomProfile, normalizeExe, orderProfiles, overrideChoices, overrideMinutes, parseExeList, policyOptions,
  popoverModel, prettyApp, removeApp, stepIndex, toggleDay, validateDraft, visibleAftercare, withoutExcluded, withPolicy, CUSTOM_ID_RE, OVERRIDE_CHOICES, POLICY_VALUES, SELECT_FIELDS,
} from "../../src/renderer/profiles/model";
import { card, MIN, NOW, PROFILES, prof, snap, state } from "./fixtures";

const vi = makeTp("vi");
const en = makeTp("en");
const ev = (kind: Evidence["kind"], detail?: string): Evidence => ({ kind, ...(detail ? { detail } : {}) });

describe("becauseText: câu 'Bật vì'", () => {
  it("ví dụ chính: họp Teams từ lịch và mic", () => {
    expect(becauseText([ev("calendar"), ev("call-app", "teams")], vi)).toBe("đang họp Teams (lịch và mic)");
    expect(becauseText([ev("calendar"), ev("call-app", "teams")], en)).toBe("you are in a meeting on Teams (calendar and mic)");
  });
  it("một tín hiệu: không ngoặc; nhiều tín hiệu: tối đa 3, nối bằng dấu phẩy và 'và'", () => {
    expect(becauseText([ev("calendar")], vi)).toBe("đang họp");
    expect(becauseText([ev("calendar"), ev("call-app", "zoom"), ev("meeting-app-foreground", "zoom"), ev("capture-app", "zoom")], vi)).toBe("đang họp Zoom (lịch, mic và cửa sổ họp)");
  });
  it("phim, game, ngủ, vắng mặt, pin, riêng tư", () => {
    expect(becauseText([ev("player-app", "vlc"), ev("fullscreen-video")], vi)).toBe("đang xem phim bằng VLC (trình phát phim và video toàn màn hình)");
    expect(becauseText([ev("game-app", "witcher3")], vi)).toBe("đang chơi Witcher3");
    expect(becauseText([ev("schedule")], vi)).toBe("đang trong giờ ngủ bạn đã đặt");
    expect(becauseText([ev("idle")], vi)).toBe("bạn đã vắng mặt một lúc");
    expect(becauseText([ev("battery")], vi)).toBe("pin yếu");
    expect(becauseText([ev("manual-privacy")], vi)).toBe("bạn đang bật che riêng tư");
    expect(becauseText([ev("capture-app", "obs64")], vi)).toBe("OBS đang chụp hoặc chia sẻ màn hình");
  });
  it("trình chiếu thắng họp; họp thắng game; ghi đè thủ công đứng đầu", () => {
    expect(becauseText([ev("calendar"), ev("slideshow-window", "powerpnt")], vi)).toMatch(/^đang trình chiếu bằng PowerPoint/);
    expect(becauseText([ev("override"), ev("calendar")], vi)).toMatch(/^bạn tự đặt hồ sơ này/);
    expect(becauseText([ev("override")], vi)).toBe("bạn tự đặt hồ sơ này");
  });
  it("rỗng hoặc chỉ 'default' → câu mặc định; không bao giờ ném lỗi hay trả chuỗi rỗng", () => {
    expect(becauseText([], vi)).toBe("không có tín hiệu đặc biệt nào");
    expect(becauseText([ev("default")], en)).toBe("there is no special signal");
  });
  it("mọi mã bằng chứng đều có nhãn tín hiệu (không rơi về khóa trần)", () => {
    const kinds: Evidence["kind"][] = ["calendar", "call-app", "meeting-app-foreground", "pomodoro", "qns-presentation", "slideshow-window", "capture-app", "fullscreen-video", "media-playing", "player-app", "game-app", "qns-d3d", "schedule", "idle", "locked", "battery", "manual-privacy", "windows-focus", "override", "default"];
    for (const k of kinds) for (const t of [vi, en]) expect(t(`sig_${k}` as never), k).not.toBe(`sig_${k}`);
  });
  it("tên ứng dụng lạ: viết hoa chữ đầu, không chèn HTML (React tự thoát khi hiển thị)", () => {
    expect(prettyApp("MyGame.exe")).toBe("Mygame");
    expect(prettyApp("")).toBe("");
    expect(prettyApp(undefined)).toBe("");
  });
});

describe("becauseLine", () => {
  it("dựng từ reasons, có tiền tố 'Bật vì:'", () => {
    expect(becauseLine(snap(), vi)).toBe("Bật vì: đang họp Teams (lịch và mic)");
    expect(becauseLine(snap(), en)).toMatch(/^Because: /);
  });
  it("không có reasons thì dùng snap.because của main và bỏ tiền tố cũ để không lặp", () => {
    const s = snap({ state: state({ reasons: [] }), because: "Bật vì: đang họp Teams" });
    expect(becauseLine(s, vi)).toBe("Bật vì: đang họp Teams");
    expect(becauseLine(snap({ state: state({ reasons: [] }), because: "đang họp" }), vi)).toBe("Bật vì: đang họp");
  });
  it("hồ sơ Bình thường không lớp phủ không ghi đè → null", () => {
    expect(becauseLine(snap({ state: state({ primary: "normal", reasons: [ev("default")] }) }), vi)).toBeNull();
  });
});

describe("badgeModel", () => {
  it("ẩn khi Bình thường (thu gọn), hiện khi mở rộng", () => {
    const s = snap({ state: state({ primary: "normal", reasons: [] }) });
    expect(badgeModel(s, false, vi).visible).toBe(false);
    expect(badgeModel(s, true, vi).visible).toBe(true);
    expect(badgeModel(null, true, vi).visible).toBe(false);
  });
  it("hồ sơ khác Bình thường luôn hiện; lớp phủ thành chấm nhỏ", () => {
    const m = badgeModel(snap({ state: state({ overlays: ["low-battery"] }) }), false, vi);
    expect(m).toMatchObject({ visible: true, dot: true, icon: "mic", name: "Họp" });
    expect(m.label).toContain("Hồ sơ hiện tại: Họp");
    expect(m.label).toContain("Pin yếu");
  });
  it("Bình thường + lớp phủ: dùng icon của lớp phủ, không chấm; ghi đè thủ công có trong nhãn", () => {
    const m = badgeModel(snap({ state: state({ primary: "normal", overlays: ["low-battery"], reasons: [] }) }), false, vi);
    expect(m).toMatchObject({ visible: true, dot: false, icon: "battery" });
    const o = badgeModel(snap({ state: state({ override: { profile: "meeting", until: NOW + MIN, setAt: NOW } }) }), false, vi);
    expect(o.manual).toBe(true);
    expect(o.label).toContain("đặt thủ công");
  });
});

describe("popoverModel", () => {
  it("'Không áp hồ sơ này cho ứng dụng này nữa' chỉ khi biết exe tiền cảnh và hồ sơ không phải Bình thường", () => {
    expect(popoverModel(snap(), "teams.exe", vi)).toMatchObject({ canExclude: true, exe: "teams", app: "Teams", canWrong: true });
    expect(popoverModel(snap(), undefined, vi).canExclude).toBe(false);
    expect(popoverModel(snap(), "   ", vi).canExclude).toBe(false);
    expect(popoverModel(snap(), "C:\\x\\a.exe", vi).canExclude).toBe(false);
    const normal = popoverModel(snap({ state: state({ primary: "normal", reasons: [] }) }), "teams", vi);
    expect(normal).toMatchObject({ canExclude: false, canWrong: false });
  });
  it("cảnh báo chia sẻ màn hình khi có lớp phủ riêng tư hoặc bằng chứng chụp/chia sẻ", () => {
    expect(popoverModel(snap(), "a", vi).shareWarn).toBe(false);
    expect(popoverModel(snap({ state: state({ overlays: ["private-share"] }) }), "a", vi).shareWarn).toBe(true);
    expect(popoverModel(snap({ state: state({ reasons: [ev("capture-app", "obs64")] }) }), "a", vi).shareWarn).toBe(true);
  });
});

describe("ghi đè", () => {
  it("30 phút, 1 giờ, 2 giờ là số cố định", () => {
    expect([overrideMinutes("30", NOW), overrideMinutes("60", NOW), overrideMinutes("120", NOW)]).toEqual([30, 60, 120]);
  });
  it("đến hết ngày = phút tới 24:00 giờ máy, kẹp 1..720", () => {
    expect(overrideMinutes("eod", new Date(2026, 0, 5, 10, 0).getTime())).toBe(720);
    expect(overrideMinutes("eod", new Date(2026, 0, 5, 20, 30).getTime())).toBe(210);
    expect(overrideMinutes("eod", new Date(2026, 0, 5, 23, 59, 30).getTime())).toBe(1);
    expect(overrideMinutes("eod", new Date(2026, 0, 5, 1, 0).getTime())).toBe(720);
  });
  it("menu chỉ gồm hồ sơ chính đang bật theo thứ tự ưu tiên", () => {
    const list = [...PROFILES.filter((p) => p.id !== "movie"), prof({ id: "custom:aabbccdd", name: "Live", enabled: false })];
    const ids = overrideChoices(list, ["game", "meeting"]).map((p) => p.id);
    expect(ids.slice(0, 2)).toEqual(["game", "meeting"]);
    expect(ids).not.toContain("movie");
    expect(ids).not.toContain("custom:aabbccdd");
    expect(ids).not.toContain("low-battery");
    expect(OVERRIDE_CHOICES).toEqual(["30", "60", "120", "eod"]);
  });
  it("thời gian còn lại làm tròn lên phút", () => {
    expect(formatLeft(NOW + 42 * MIN - 5000, NOW, vi)).toBe("42 phút");
    expect(formatLeft(NOW + 61 * MIN, NOW, en)).toBe("1 h 1 min");
    expect(formatLeft(NOW - 5, NOW, vi)).toBe("dưới 1 phút");
  });
});

describe("thứ tự ưu tiên", () => {
  const ids = (l: { id: string }[]) => l.map((p) => p.id);
  it("effectivePriority: theo danh sách, nối phần thiếu theo mặc định, bỏ id lạ và trùng", () => {
    expect(effectivePriority(PROFILES, ["game", "game", "ghost" as never, "meeting"])).toEqual(["game", "meeting", "presenting", "movie", "focus", "sleep", "away", "normal"]);
    expect(effectivePriority(PROFILES, [])).toEqual(["presenting", "meeting", "game", "movie", "focus", "sleep", "away", "normal"]);
  });
  it("hồ sơ riêng thiếu trong priority nối cuối, giữ thứ tự danh sách", () => {
    const l = [...PROFILES, prof({ id: "custom:00000001", name: "A" }), prof({ id: "custom:00000002", name: "B" })];
    expect(effectivePriority(l, []).slice(-3)).toEqual(["normal", "custom:00000001", "custom:00000002"]);
    expect(ids(orderProfiles(l, ["custom:00000002"]))[0]).toBe("custom:00000002");
  });
  it("lớp phủ không nằm trong thứ tự", () => {
    expect(effectivePriority(PROFILES, [])).not.toContain("low-battery");
  });
  it("lên/xuống một bước; đầu/cuối và Bình thường không đổi chỗ (trả đúng mảng cũ)", () => {
    const o = effectivePriority(PROFILES, []);
    expect(movePriority(o, "game", -1).slice(0, 3)).toEqual(["presenting", "game", "meeting"]);
    expect(movePriority(o, "game", 1).slice(2, 4)).toEqual(["movie", "game"]);
    expect(movePriority(o, "presenting", -1)).toBe(o);
    expect(movePriority(o, "normal", -1)).toBe(o);
    expect(canMove(o, "away", 1)).toBe(false);   // dưới "away" là "normal": không chen xuống dưới lưới đỡ
    expect(canMove(o, "away", -1)).toBe(true);
    expect(canMove(o, "ghost" as never, 1)).toBe(false);
  });
  it("hai lần đổi ngược nhau trả đúng thứ tự cũ", () => {
    const o = effectivePriority(PROFILES, []);
    expect(movePriority(movePriority(o, "focus", -1), "focus", 1)).toEqual(o);
  });
});

describe("chính sách", () => {
  it("mỗi trường có nhãn tiếng Việt và tiếng Anh cho mọi giá trị", () => {
    for (const f of SELECT_FIELDS) for (const t of [vi, en]) {
      const opts = policyOptions(f, t);
      expect(opts.map((o) => o.value)).toEqual([...POLICY_VALUES[f]]);
      for (const o of opts) { expect(o.label, `${f}.${o.value}`).not.toBe(""); expect(o.label.startsWith("pol_")).toBe(false); }
    }
  });
  it("withPolicy trả bản mới, bỏ qua giá trị lạ", () => {
    const p = prof({ id: "game" });
    const q = withPolicy(p, "display", "hidden");
    expect(q.policy.display).toBe("hidden");
    expect(p.policy.display).toBe("full");
    expect(withPolicy(p, "display", "bogus")).toBe(p);
    expect(withPolicy(p, "hidePrivate", true).policy.hidePrivate).toBe(true);
  });
});

describe("hồ sơ riêng: kiểm hợp lệ", () => {
  const others = [{ id: "game" as const, name: "Chơi game" }, { id: "custom:aaaaaaaa" as const, name: "Livestream" }];
  it("hợp lệ", () => { expect(validateDraft({ name: "Học bài", apps: "chrome, onenote" }, others)).toEqual({ errors: [], badApps: [] }); });
  it("tên rỗng hoặc chỉ khoảng trắng", () => { expect(validateDraft({ name: "   ", apps: "" }, others).errors).toEqual(["name_empty"]); });
  it("tên quá dài (tính theo ký tự, không theo byte)", () => {
    expect(validateDraft({ name: "a".repeat(41), apps: "" }, others).errors).toEqual(["name_long"]);
    expect(validateDraft({ name: "ạ".repeat(40), apps: "" }, others).errors).toEqual([]);
  });
  it("tên trùng không phân biệt hoa thường, dấu cách thừa, kể cả hồ sơ dựng sẵn", () => {
    expect(validateDraft({ name: "  chơi   GAME ", apps: "" }, others).errors).toEqual(["name_dup"]);
    expect(validateDraft({ name: "livestream", apps: "" }, others).errors).toEqual(["name_dup"]);
  });
  it("id trùng", () => { expect(validateDraft({ id: "custom:aaaaaaaa", name: "Khác", apps: "" }, others).errors).toEqual(["id_dup"]); });
  it("tên exe không hợp lệ: đường dẫn, ký tự cấm, quá dài", () => {
    const v = validateDraft({ name: "X", apps: "obs64, C:\\Games\\a.exe, a/b, ok" }, others);
    expect(v.errors).toEqual(["exe_invalid"]);
    expect(v.badApps).toEqual(["C:\\Games\\a.exe", "a/b"]);
    expect(validateDraft({ name: "X", apps: ["x".repeat(65)] }, others).errors).toEqual(["exe_invalid"]);
  });
  it("nhiều lỗi cùng lúc, và câu lỗi dịch được", () => {
    const v = validateDraft({ name: "", apps: "a|b" }, others);
    expect(v.errors).toEqual(["name_empty", "exe_invalid"]);
    expect(draftErrorTexts(v, vi)).toEqual(["Hãy đặt tên cho hồ sơ.", "Tên ứng dụng không hợp lệ: a|b"]);
    expect(draftErrorTexts(v, en)[0]).toBe("Give the profile a name.");
  });
  it("normalizeExe, isValidExe, parseExeList", () => {
    expect(normalizeExe("  VLC.EXE ")).toBe("vlc");
    expect(isValidExe("movies & tv")).toBe(true);
    expect(isValidExe("")).toBe(false);
    expect(isValidExe(".exe")).toBe(false);
    expect(isValidExe("-x")).toBe(false);
    expect(parseExeList("vlc, VLC.exe; zoom\n\n  ,mpv")).toEqual({ ok: ["vlc", "zoom", "mpv"], bad: [] });
    expect(parseExeList("a\\b, ok")).toEqual({ ok: ["ok"], bad: ["a\\b"] });
  });
  it("addApps/removeApp: không trùng, có giới hạn", () => {
    expect(addApps(["a"], ["a", "b"])).toEqual(["a", "b"]);
    expect(removeApp(["a", "b"], "a")).toEqual(["b"]);
    expect(addApps(Array.from({ length: 200 }, (_, i) => `x${i}`), ["new"]).length).toBe(200);
  });
  it("newCustomId/newCustomProfile: đúng dạng, chỉ chọn icon có trong bộ, chỉ xóa được hồ sơ riêng", () => {
    expect(newCustomId(() => 0.5)).toMatch(CUSTOM_ID_RE);
    expect(newCustomId()).toMatch(CUSTOM_ID_RE);
    const p = newCustomProfile({ name: "  Live  stream ", icon: "<script>", apps: ["obs64"] }, "custom:00000000");
    expect(p).toMatchObject({ name: "Live stream", icon: "agent", builtin: false, enabled: true, kind: "primary", rule: { apps: ["obs64"] } });
    expect(canRemove(p)).toBe(true);
    expect(canRemove(PROFILES[0]!)).toBe(false);
    expect(canRemove({ id: "game", builtin: false })).toBe(false);
  });
});

describe("giờ ngủ và ngày", () => {
  it("minToHHMM/hhmmToMin", () => {
    expect(minToHHMM(1410)).toBe("23:30");
    expect(minToHHMM(-30)).toBe("23:30");
    expect(minToHHMM(1440)).toBe("00:00");
    expect(hhmmToMin("07:05")).toBe(425);
    expect(hhmmToMin("7:05")).toBe(425);
    expect(hhmmToMin("24:00")).toBeNull();
    expect(hhmmToMin("12:60")).toBeNull();
    expect(hhmmToMin("abc")).toBeNull();
  });
  it("toggleDay giữ thứ tự và lọc ngoài 0..6", () => {
    expect(toggleDay([1, 3], 2)).toEqual([1, 2, 3]);
    expect(toggleDay([1, 2, 3], 2)).toEqual([1, 3]);
    expect(toggleDay([], 9)).toEqual([]);
  });
  it("clockText", () => { expect(clockText(new Date(2026, 0, 5, 14, 5).getTime(), "vi")).toMatch(/14:05/); });
});

describe("thẻ tóm tắt sau hồ sơ", () => {
  it("câu theo Prompt: 'Trong 1 giờ 12 phút phim: 7 tin mới, 2 quan trọng'", () => {
    expect(aftercareText(card(), vi)).toBe("Trong 1 giờ 12 phút phim: 7 tin mới, 2 quan trọng");
    expect(aftercareText(card(), en)).toBe("During 1 h 12 min of movie time: 7 new, 2 important");
  });
  it("không quan trọng, không có tin, dưới 1 phút, giờ tròn", () => {
    expect(aftercareText(card({ important: 0 }), vi)).toBe("Trong 1 giờ 12 phút phim: 7 tin mới, không có tin quan trọng");
    expect(aftercareText(card({ total: 0, important: 0 }), vi)).toBe("Trong 1 giờ 12 phút phim: không có tin mới");
    expect(aftercareText(card({ from: NOW - 20_000 }), vi)).toContain("dưới 1 phút");
    expect(aftercareText(card({ from: NOW - 120 * MIN }), vi)).toContain("2 giờ phim");
  });
  it("số quan trọng không vượt tổng; số âm bị kẹp", () => {
    expect(aftercareText(card({ total: 3, important: 9 }), vi)).toContain("3 tin mới, 3 quan trọng");
    expect(aftercareText(card({ total: -4, important: 1 }), vi)).toContain("không có tin mới");
  });
  it("từng loại hồ sơ có từ riêng; kind none suy từ id hồ sơ", () => {
    const k = (kind: never) => aftercareText(card({ kind }), vi);
    expect(k("after-game" as never)).toContain("chơi game");
    expect(k("after-meeting" as never)).toContain("họp");
    expect(k("morning" as never)).toContain("ngủ");
    expect(k("on-return" as never)).toContain("vắng mặt");
    expect(aftercareText(card({ kind: "none", profile: "game" }), vi)).toContain("chơi game");
    expect(aftercareText(card({ kind: "none", profile: "custom:00000001" }), vi)).toContain("ở hồ sơ này");
  });
  it("visibleAftercare: bỏ thẻ đã bỏ qua và thẻ 0 tin, mới nhất trước, giới hạn", () => {
    const cs = [card({ id: "a", to: NOW - 5 }), card({ id: "b", to: NOW }), card({ id: "c", dismissed: true }), card({ id: "d", total: 0 }), card({ id: "e", to: NOW - 9 }), card({ id: "f", to: NOW - 20 })];
    expect(visibleAftercare(cs, 3).map((c) => c.id)).toEqual(["b", "a", "e"]);
    expect(visibleAftercare(null)).toEqual([]);
  });
});

describe("điều đã học", () => {
  it("excludedRows và withoutExcluded", () => {
    const rows = excludedRows({ movie: ["vlc", "chrome"], game: ["x"] }, PROFILES, vi);
    expect(rows.map((r) => r.line)).toEqual(["VLC không còn kích hoạt hồ sơ Xem phim", "Chrome không còn kích hoạt hồ sơ Xem phim", "X không còn kích hoạt hồ sơ Chơi game"]);
    expect(withoutExcluded({ movie: ["vlc", "chrome"], game: ["x"] }, "game", "x")).toEqual({ movie: ["vlc", "chrome"] });
    expect(withoutExcluded({ movie: ["vlc"] }, "movie", "vlc")).toEqual({});
    expect(excludedRows(undefined as never, PROFILES, vi)).toEqual([]);
  });
  it("correctionLine: có app và mọi app", () => {
    const c = { profile: "movie" as const, exe: "chrome", instead: "normal" as const, count: 3 };
    expect(correctionLine(c, PROFILES, vi)).toBe("Hồ sơ Xem phim bị báo sai khi dùng Chrome: chuyển sang Bình thường (3 lần)");
    expect(correctionLine({ ...c, exe: "" }, PROFILES, vi)).toBe("Hồ sơ Xem phim bị báo sai: chuyển sang Bình thường (3 lần)");
    expect(correctionLine({ ...c, profile: "custom:zz" as never }, PROFILES, vi)).toContain("custom:zz");
  });
});

describe("formatDuration và stepIndex", () => {
  it("định dạng", () => {
    expect(formatDuration(0, vi)).toBe("dưới 1 phút");
    expect(formatDuration(35 * MIN, vi)).toBe("35 phút");
    expect(formatDuration(60 * MIN, en)).toBe("1 h");
    expect(formatDuration(-5, vi)).toBe("dưới 1 phút");
  });
  it("stepIndex vòng tròn", () => {
    expect(stepIndex(0, -1, 4)).toBe(3);
    expect(stepIndex(3, 1, 4)).toBe(0);
    expect(stepIndex(0, 1, 0)).toBe(-1);
  });
});

describe("tên hồ sơ dựng sẵn theo ngôn ngữ giao diện", () => {
  it("mọi tên gốc của main có bản dịch; tên người dùng đặt và hồ sơ tự tạo giữ nguyên", () => {
    for (const p of builtinProfiles({ builtinPatch: {} } as never)) {
      expect(profileName(p, makeTp("vi"))).toBe(p.name);
      expect(profileName(p, makeTp("en")), p.id).toMatch(/^[A-Za-z ]+$/);
    }
    expect(profileName({ id: "meeting", name: "Họp công ty" }, makeTp("en"))).toBe("Họp công ty");
    expect(profileName({ id: "custom:1", name: "Họp" }, makeTp("en"))).toBe("Họp");
  });
});

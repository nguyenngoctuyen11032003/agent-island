import { describe, expect, it } from "vitest";
import { DEFAULT_ENT_SETTINGS } from "../../src/core/ent-types";
import { batteryDevices, fromPercent, meterBars, meterWanted, toPercent, trackActivity, unavailableReason, visibleApps, IDLE_HIDE_MS } from "../../src/renderer/ent/audio-model";
import { chipView, limitChips, orderChips, pctOf } from "../../src/renderer/ent/chips-model";
import { clipName, clipText, decimal, formatBytes, formatOffset, formatRate, hoursMinutes } from "../../src/renderer/ent/format";
import { dueBreaks, fpsUnsupported, hudRows, hudSources, hudValue } from "../../src/renderer/ent/game-model";
import { controlsFor, sessionChips, stepOffset } from "../../src/renderer/ent/media-model";
import { PAUSE_SUMMARY_AFTER_MS, shouldShowPauseSummary, summaryRows } from "../../src/renderer/ent/movie-model";
import { isPadKey, moveFocus, type Box } from "../../src/renderer/ent/nav-model";
import { countdown, gradeForKey, isFlipKey, parseLocalInput, reviewReducer, sortDeadlines, toLocalInput, validCard, validDeadline, type Review } from "../../src/renderer/ent/study-model";
import { mergeEnt } from "../../src/renderer/ent/settings-model";
import { sanitizeAudio, sanitizeChips, sanitizeGame, sanitizeStudy } from "../../src/renderer/ent/sanitize";
import { audio, card, chip, gameState, hud, MIN, NOW, sessions, study } from "./fixtures";

describe("media-model: nút theo caps", () => {
  it("thiếu caps = nhóm cơ bản như cũ (trước/phát/sau; tua khi biết thời lượng)", () => {
    expect(controlsFor(undefined, true, true)).toEqual({ prev: true, toggle: true, next: true, seek: true, shuffle: false, repeat: false });
    expect(controlsFor(undefined, false, false).seek).toBe(false);
  });
  it("có caps: chỉ hiện nút được hỗ trợ", () => {
    expect(controlsFor(["toggle"], true, true)).toEqual({ prev: false, toggle: true, next: false, seek: false, shuffle: false, repeat: false });
    expect(controlsFor(["next", "prev", "seek"], true, true)).toEqual({ prev: true, toggle: false, next: true, seek: true, shuffle: false, repeat: false });
    expect(controlsFor(["toggle", "seek"], true, false).seek).toBe(false);
  });
  it("phát/dừng: 'pause' chỉ hợp lệ khi đang phát, 'play' chỉ khi đang dừng (không để nút chết)", () => {
    expect(controlsFor(["pause"], true, false).toggle).toBe(true);
    expect(controlsFor(["pause"], false, false).toggle).toBe(false);
    expect(controlsFor(["play"], false, false).toggle).toBe(true);
    expect(controlsFor(["play"], true, false).toggle).toBe(false);
    expect(controlsFor([], true, true)).toEqual({ prev: false, toggle: false, next: false, seek: false, shuffle: false, repeat: false });
  });
});

describe("media-model: chọn phiên và lệch lời", () => {
  it("chỉ có chip khi > 1 phiên; đánh dấu phiên chính", () => {
    expect(sessionChips(undefined, "a1")).toEqual([]);
    expect(sessionChips([sessions[0]!], "a1")).toEqual([]);
    const c = sessionChips(sessions, "b2");
    expect(c.map((x) => [x.id, x.active, x.playing])).toEqual([["a1", false, true], ["b2", true, false]]);
    expect(c[1]!.title).toBe("Chrome · Phim tài liệu về biển");
  });
  it("nhãn dài bị cắt, tên đầy đủ nằm ở title", () => {
    const c = sessionChips([{ ...sessions[0]!, app: "Một ứng dụng có tên rất rất dài" }, sessions[1]!], undefined);
    expect([...c[0]!.label].length).toBeLessThanOrEqual(16);
    expect(c[0]!.title).toContain("rất dài");
  });
  it("stepOffset ±0,5 s và kẹp ±10 s", () => {
    expect(stepOffset(0, 1)).toBe(500);
    expect(stepOffset(500, -1)).toBe(0);
    expect(stepOffset(9800, 1)).toBe(10000);
    expect(stepOffset(-9800, -1)).toBe(-10000);
    expect(stepOffset(NaN, 1)).toBe(500);
  });
  it("formatOffset theo ngôn ngữ", () => {
    expect(formatOffset(500, "vi")).toBe("+0,5 s");
    expect(formatOffset(-1500, "vi")).toBe("\u22121,5 s");
    expect(formatOffset(1000, "en")).toBe("+1 s");
    expect(formatOffset(0, "vi")).toBe("0 s");
  });
});

describe("audio-model", () => {
  it("phần trăm hai chiều, kẹp 0..100", () => {
    expect(toPercent(0.456)).toBe(46); expect(toPercent(2)).toBe(100); expect(toPercent(NaN)).toBe(0);
    expect(fromPercent(50)).toBe(0.5); expect(fromPercent(-5)).toBe(0);
  });
  it("ẩn hàng im lặng quá lâu, giữ hàng đang tắt tiếng; đang phát lên trước", () => {
    const st = audio();
    const last = trackActivity({}, st.apps, NOW);
    expect(last["chrome|1"]).toBe(NOW);
    const r = visibleApps(st.apps, last, NOW, { expanded: true });
    expect(r.rows.map((a) => a.name)).toEqual(["Chrome", "Spotify"]); // "Cũ" chưa từng phát → ẩn; Spotify tắt tiếng → giữ
    const later = visibleApps(st.apps.map((a) => ({ ...a, active: false })), last, NOW + IDLE_HIDE_MS + 1, { expanded: true });
    expect(later.rows.map((a) => a.name)).toEqual(["Spotify"]);
  });
  it("thu gọn giới hạn số hàng và báo số ẩn", () => {
    const apps = Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, exe: "x", name: `A${i}`, pid: i, volume: 1, muted: false, peak: 0, active: true }));
    const r = visibleApps(apps, {}, NOW, { limit: 3 });
    expect(r.rows).toHaveLength(3); expect(r.hidden).toBe(3);
    expect(visibleApps(apps, {}, NOW, { expanded: true }).hidden).toBe(0);
  });
  it("pin tai nghe: chỉ thiết bị có battery, mặc định lên trước", () => {
    const b = batteryDevices([{ id: "1", name: "a", isDefault: false, battery: 80 }, { id: "2", name: "b", isDefault: true, battery: 10 }, { id: "3", name: "c", isDefault: false }]);
    expect(b.map((d) => d.id)).toEqual(["2", "1"]);
  });
  it("lý do không khả dụng; điều kiện đo mức đỉnh cần đủ 3 yếu tố", () => {
    expect(unavailableReason({ reason: "not-windows" })).toBe("not-windows");
    expect(unavailableReason({ reason: "gì đó" })).toBe("unknown");
    expect(unavailableReason({})).toBe("unknown");
    expect(meterWanted({ enabled: true, visible: true, expanded: true })).toBe(true);
    for (const o of [{ enabled: false, visible: true, expanded: true }, { enabled: true, visible: false, expanded: true }, { enabled: true, visible: true, expanded: false }]) expect(meterWanted(o)).toBe(false);
  });
  it("meterBars: 5 thanh trong 0..1, có sàn thấp, tăng theo mức đỉnh", () => {
    expect(meterBars(0)).toHaveLength(5);
    expect(Math.min(...meterBars(0))).toBeGreaterThan(0);
    expect(Math.max(...meterBars(1))).toBe(1);
    expect(Math.max(...meterBars(0.5))).toBeLessThan(Math.max(...meterBars(1)));
    expect(meterBars(NaN)).toEqual(meterBars(0));
  });
});

describe("game-model: HUD ẩn trường thiếu", () => {
  it("chỉ hiện trường có số hợp lệ; không bịa 0 hay --", () => {
    const rows = hudRows(hud(), "vi");
    expect(rows.map((r) => r.key)).toEqual(["cpu", "cpuTemp", "gpu", "ramPct"]);
    expect(rows.find((r) => r.key === "cpu")!.value).toBe("42%");
    expect(rows.find((r) => r.key === "cpuTemp")!.value).toBe("65 °C");
    expect(hudRows(null, "vi")).toEqual([]);
    expect(hudRows({ sources: {}, at: 0 }, "vi")).toEqual([]);
  });
  it("giá trị rác/ngoài khoảng bị ẩn; nhiệt độ ≤ 0 coi như không đọc được; 0% CPU là hợp lệ", () => {
    expect(hudValue("cpu", 0)).toBe(0);
    expect(hudValue("cpu", NaN)).toBeNull();
    expect(hudValue("cpu", 140)).toBeNull();
    expect(hudValue("cpu", "5")).toBeNull();
    expect(hudValue("gpuTemp", 0)).toBeNull();
    expect(hudValue("gpuTemp", 71)).toBe(71);
    expect(hudValue("fps", 0)).toBeNull();
  });
  it("nguồn chỉ của số đang hiện; FPS luôn chưa hỗ trợ khi không có số", () => {
    const rows = hudRows(hud({ gpu: undefined }), "vi");
    expect(hudSources(rows)).toEqual([{ source: "perf-counter", keys: ["cpu", "cpuTemp", "ramPct"] }]);
    expect(fpsUnsupported(hud())).toBe(true);
    expect(fpsUnsupported(hud({ fps: 60 }))).toBe(false);
    expect(hudRows(hud({ fps: 60 }), "vi").at(-1)).toMatchObject({ key: "fps", value: "60" });
  });
  it("dấu thập phân theo ngôn ngữ", () => { expect(decimal(1.25, 1, "vi")).toBe("1,3"); expect(decimal(1.5, 1, "en")).toBe("1.5"); expect(decimal(2, 1, "vi")).toBe("2"); });
});

describe("game-model: nhắc nghỉ", () => {
  it("không hiện khi đang chơi; không việc → rỗng", () => {
    expect(dueBreaks(gameState({ inGame: true }), NOW)).toEqual([]);
    expect(dueBreaks(gameState({ breaks: [] }), NOW)).toEqual([]);
    expect(dueBreaks(null, NOW)).toEqual([]);
  });
  it("sắp theo giờ đến hạn, tính số phút trễ, mỗi loại một thẻ, bỏ loại đã bấm", () => {
    const g = gameState({ breaks: [{ kind: "eyes", dueAt: NOW - MIN }, { kind: "water", dueAt: NOW - 7 * MIN }, { kind: "water", dueAt: NOW - 3 * MIN }, { kind: "rest", dueAt: NOW + 5 * MIN }] });
    const r = dueBreaks(g, NOW);
    expect(r.map((b) => [b.kind, b.overdueMin])).toEqual([["water", 7], ["eyes", 1], ["rest", 0]]);
    expect(dueBreaks(g, NOW, new Set(["water" as const])).map((b) => b.kind)).toEqual(["eyes", "rest"]);
  });
  it("thời gian chơi: giờ/phút, dưới 1 phút → null", () => {
    expect(hoursMinutes(135 * MIN)).toEqual({ h: 2, m: 15 });
    expect(hoursMinutes(40 * MIN)).toEqual({ h: 0, m: 40 });
    expect(hoursMinutes(30_000)).toBeNull();
    expect(hoursMinutes(-5)).toBeNull();
  });
});

describe("nav-model: tay cầm", () => {
  const grid: Box[] = [{ x: 0, y: 0, w: 40, h: 40 }, { x: 60, y: 0, w: 40, h: 40 }, { x: 0, y: 60, w: 40, h: 40 }, { x: 60, y: 60, w: 40, h: 40 }];
  it("lưới 2×2 đi đúng hướng", () => {
    expect(moveFocus(grid, 0, "right")).toBe(1);
    expect(moveFocus(grid, 0, "down")).toBe(2);
    expect(moveFocus(grid, 3, "left")).toBe(2);
    expect(moveFocus(grid, 3, "up")).toBe(1);
  });
  it("hết đường theo chiều dọc thì đứng yên; chưa focus gì → phần tử đầu; rỗng → -1", () => {
    expect(moveFocus(grid, 0, "up")).toBe(0);
    expect(moveFocus(grid, -1, "down")).toBe(0);
    expect(moveFocus([], 0, "down")).toBe(-1);
  });
  it("cột xếp dọc: trái/phải đi tuần tự để vẫn đi được", () => {
    const col: Box[] = [0, 1, 2].map((i) => ({ x: 0, y: i * 50, w: 100, h: 40 }));
    expect(moveFocus(col, 1, "right")).toBe(2);
    expect(moveFocus(col, 1, "left")).toBe(0);
    expect(moveFocus(col, 0, "left")).toBe(0);
  });
  it("nhận đúng bảy phím", () => {
    for (const k of ["up", "down", "left", "right", "accept", "back", "menu"]) expect(isPadKey(k)).toBe(true);
    for (const k of ["x", "", 5, null]) expect(isPadKey(k)).toBe(false);
  });
});

describe("chips-model", () => {
  it("tên cắt giữa, giữ phần mở rộng", () => {
    const n = clipName("bao-cao-quy-3-final-ban-chinh-thuc.pdf", 18);
    expect([...n].length).toBeLessThanOrEqual(18);
    expect(n.endsWith(".pdf")).toBe(true); expect(n).toContain("…");
    expect(clipName("a.txt", 18)).toBe("a.txt");
    expect(clipText("abcdef", 4)).toBe("abc…");
  });
  it("định dạng dung lượng và tốc độ", () => {
    expect(formatBytes(512, "vi")).toBe("512 B"); expect(formatBytes(1536, "vi")).toBe("1,5 KB"); expect(formatBytes(5 * 1024 ** 3, "en")).toBe("5 GB");
    expect(formatRate(2_500_000, "vi")).toBe("2,4 MB/s");
  });
  it("phần trăm: ưu tiên pct, rồi bytes/total; không biết tổng → null (thanh bất định)", () => {
    expect(pctOf({ pct: 40, bytes: 0, state: "active" })).toBe(40);
    expect(pctOf({ bytes: 25, totalBytes: 100, state: "active" })).toBe(25);
    expect(pctOf({ bytes: 25, state: "active" })).toBeNull();
    expect(pctOf({ bytes: 25, state: "done" })).toBe(100);
    expect(pctOf({ pct: 400, bytes: 0, state: "active" })).toBe(100);
  });
  it("chipView: bất định khi chưa biết tổng và chưa xong; tốc độ chỉ khi đang chạy", () => {
    const v = chipView(chip({ pct: undefined, totalBytes: undefined }), "vi", 20);
    expect(v.indeterminate).toBe(true); expect(v.pct).toBeNull(); expect(v.rate).toBe("2,4 MB/s");
    expect(chipView(chip({ state: "done" }), "vi", 20).rate).toBeUndefined();
    expect(chipView(chip({ state: "done", pct: undefined, totalBytes: undefined }), "vi", 20).indeterminate).toBe(false);
  });
  it("sắp xếp: đang chạy, chậm, xong; giới hạn kèm số còn lại", () => {
    const o = orderChips([chip({ id: "a", state: "done" }), chip({ id: "b", state: "stalled" }), chip({ id: "c" })]);
    expect(o.map((c) => c.id)).toEqual(["c", "b", "a"]);
    expect(limitChips(o, 2)).toEqual({ shown: o.slice(0, 2), more: 1 });
  });
});

describe("study-model", () => {
  it("đếm ngược theo mốc", () => {
    expect(countdown(NOW + 50 * 3_600_000 + 5 * MIN, NOW)).toMatchObject({ key: "cd_left_dh", vars: { d: 2, h: 2 }, tone: "later" });
    expect(countdown(NOW + 5 * 3_600_000 + 20 * MIN, NOW)).toMatchObject({ key: "cd_left_hm", vars: { h: 5, m: 20 }, tone: "soon" });
    expect(countdown(NOW + 2 * 3_600_000, NOW)).toMatchObject({ key: "cd_left_hm", tone: "urgent" });
    expect(countdown(NOW + 45 * MIN, NOW)).toMatchObject({ key: "cd_left_m", vars: { m: 45 }, tone: "urgent" });
    expect(countdown(NOW - 90 * MIN, NOW)).toMatchObject({ key: "cd_over_hm", vars: { h: 1, m: 30 }, tone: "overdue" });
    expect(countdown(NOW - 3 * 86_400_000, NOW)).toMatchObject({ key: "cd_over_dh", tone: "overdue" });
    expect(countdown(NOW + 20_000, NOW).key).toBe("cd_now");
    expect(countdown(NOW - 20_000, NOW)).toMatchObject({ key: "cd_now", tone: "overdue" });
  });
  it("hạn sắp gần nhất trước; quá hạn hơn 7 ngày bị bỏ", () => {
    const l = sortDeadlines([...study().deadlines, { key: "old", title: "x", at: NOW - 8 * 86_400_000, fromCalendar: false }], NOW);
    expect(l.map((d) => d.key)).toEqual(["d3", "d1", "d2"]);
  });
  it("máy trạng thái ôn thẻ: hỏi → lật → chấm → thẻ kế → xong", () => {
    let s: Review = { phase: "idle" };
    s = reviewReducer(s, { type: "start" }); expect(s).toEqual({ phase: "loading", reviewed: 0 });
    s = reviewReducer(s, { type: "loaded", card: card() }); expect(s.phase).toBe("question");
    expect(reviewReducer(s, { type: "graded" })).toBe(s); // chưa lật thì chấm vô hiệu
    s = reviewReducer(s, { type: "flip" }); expect(s.phase).toBe("answer");
    expect(reviewReducer(s, { type: "flip" })).toBe(s);
    s = reviewReducer(s, { type: "graded" }); expect(s).toEqual({ phase: "loading", reviewed: 1 });
    s = reviewReducer(s, { type: "loaded", card: null }); expect(s).toEqual({ phase: "done", reviewed: 1 });
    expect(reviewReducer(s, { type: "reset" })).toEqual({ phase: "idle" });
  });
  it("xóa thẻ không tính là đã ôn; lỗi giữ số đã ôn; hành động sai pha bị bỏ qua", () => {
    const q: Review = { phase: "question", card: card(), reviewed: 2 };
    expect(reviewReducer(q, { type: "removed" })).toEqual({ phase: "loading", reviewed: 2 });
    expect(reviewReducer(q, { type: "fail" })).toEqual({ phase: "error", reviewed: 2 });
    expect(reviewReducer({ phase: "idle" }, { type: "fail" })).toEqual({ phase: "idle" });
    expect(reviewReducer({ phase: "idle" }, { type: "loaded", card: card() })).toEqual({ phase: "idle" });
  });
  it("phím 1–4 → mức chấm 0..3; Space/Enter lật", () => {
    expect(["1", "2", "3", "4", "5", "a"].map(gradeForKey)).toEqual([0, 1, 2, 3, null, null]);
    expect(isFlipKey(" ")).toBe(true); expect(isFlipKey("Enter")).toBe(true); expect(isFlipKey("a")).toBe(false);
  });
  it("kiểm tra nhập thẻ/hạn; chuyển đổi ô ngày giờ", () => {
    expect(validCard("hỏi", "đáp")).toBe(true); expect(validCard("  ", "đáp")).toBe(false); expect(validCard("a", "x".repeat(501))).toBe(false);
    expect(validDeadline("Nộp bài", NOW)).toBe(true); expect(validDeadline("", NOW)).toBe(false); expect(validDeadline("x", null)).toBe(false);
    expect(parseLocalInput("")).toBeNull(); expect(parseLocalInput("2026-01-05")).toBeNull();
    expect(parseLocalInput(toLocalInput(NOW))).toBe(NOW);
  });
});

describe("movie-model", () => {
  it("tóm tắt khi tạm dừng: cần bật, đang tạm dừng, quá 2 phút và có tin", () => {
    const base = { enabled: true, paused: true, pausedMs: PAUSE_SUMMARY_AFTER_MS + 1, count: 3 };
    expect(shouldShowPauseSummary(base)).toBe(true);
    for (const o of [{ ...base, enabled: false }, { ...base, paused: false }, { ...base, pausedMs: PAUSE_SUMMARY_AFTER_MS }, { ...base, count: 0 }, { ...base, count: NaN }]) expect(shouldShowPauseSummary(o)).toBe(false);
  });
  it("tối đa 5 dòng, phần dư gộp thành +N", () => {
    const items = Array.from({ length: 8 }, (_, i) => ({ id: String(i), title: `t${i}` }));
    expect(summaryRows(items, 8)).toMatchObject({ more: 3 });
    expect(summaryRows(items, 8).shown).toHaveLength(5);
    expect(summaryRows(undefined, 4)).toEqual({ shown: [], more: 4 });
  });
});

describe("mergeEnt", () => {
  it("rỗng/rác → mặc định; không chia sẻ tham chiếu", () => {
    for (const x of [undefined, null, 5, "x", []]) expect(mergeEnt(x)).toEqual(DEFAULT_ENT_SETTINGS);
    expect(mergeEnt(null).media).not.toBe(DEFAULT_ENT_SETTINGS.media);
  });
  it("giữ giá trị hợp lệ, kẹp khoảng, bỏ kiểu sai", () => {
    const m = mergeEnt({ game: { hud: true, handheld: "yes", breaks: { water: { enabled: true, everyMin: 9999 }, rest: { afterMin: 1 } } }, media: { lyricsOffsets: { a: 99999, b: "x", c: -200 } }, study: { subjects: [{ id: "x", name: " Toán ", color: "đỏ" }, { id: "x", name: "trùng", color: "#fff000" }, { name: "thiếu id" }] } });
    expect(m.game.hud).toBe(true);
    expect(m.game.handheld).toBe(false);
    expect(m.game.breaks.water).toEqual({ enabled: true, everyMin: 480 });
    expect(m.game.breaks.rest.afterMin).toBe(15);
    expect(m.media.lyricsOffsets).toEqual({ a: 10000, c: -200 });
    expect(m.study.subjects).toEqual([{ id: "x", name: "Toán", color: "#7b8cff" }]);
  });
});

describe("sanitize: dữ liệu main hỏng", () => {
  it("audio: rác → null; thiếu trường → mặc định an toàn, âm lượng kẹp 0..1", () => {
    for (const x of [null, 1, "x", {}, { available: "yes" }]) expect(sanitizeAudio(x)).toBeNull();
    const a = sanitizeAudio({ available: true, master: { volume: 5, muted: 1 }, apps: [{ id: "", name: "x" }, { id: "k", volume: -1 }], devices: [{ id: "d", name: "n", battery: 500 }] })!;
    expect(a.master).toEqual({ volume: 1, muted: false, peak: 0 });
    expect(a.apps).toHaveLength(1); expect(a.apps[0]!.volume).toBe(0);
    expect(a.devices[0]!.battery).toBeUndefined();
    expect(sanitizeAudio({ available: false, reason: "off" })!.reason).toBe("off");
  });
  it("game/chip/study", () => {
    expect(sanitizeGame({})).toBeNull();
    const g = sanitizeGame({ inGame: false, todayMs: -5, breaks: [{ kind: "x", dueAt: 1 }, { kind: "eyes", dueAt: 2 }], hud: { cpu: 3, gpu: "x", sources: { cpu: "wmi", gpu: 5 } } })!;
    expect(g.todayMs).toBe(0); expect(g.breaks).toEqual([{ kind: "eyes", dueAt: 2 }]);
    expect(g.hud).toEqual({ cpu: 3, sources: { cpu: "wmi" }, at: 0 });
    expect(sanitizeChips([{ id: "a", kind: "download", name: "f", bytes: -1, pct: 150 }, { kind: "copy" }, null])).toEqual([{ id: "a", kind: "download", name: "f", bytes: 0, state: "active", since: 0, pct: 100 }]);
    expect(sanitizeStudy(null)).toBeNull();
    expect(sanitizeStudy({ subjects: [{ id: "a", name: "A" }], deadlines: [{ key: "k", at: "x" }], todayFocusMsBySubject: { a: -3 } })!).toMatchObject({ deadlines: [], todayFocusMsBySubject: {}, dueCards: 0 });
  });
});

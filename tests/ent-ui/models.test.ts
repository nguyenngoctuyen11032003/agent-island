import { describe, expect, it } from "vitest";
import { DEFAULT_ENT_SETTINGS } from "../../src/core/ent-types";
import { decimal, formatOffset, hoursMinutes } from "../../src/renderer/ent/format";
import { dueBreaks, fpsUnsupported, hudRows, hudSources, hudValue } from "../../src/renderer/ent/game-model";
import { controlsFor, sessionChips, stepOffset } from "../../src/renderer/ent/media-model";
import { PAUSE_SUMMARY_AFTER_MS, shouldShowPauseSummary, summaryRows } from "../../src/renderer/ent/movie-model";
import { isPadKey, moveFocus, type Box } from "../../src/renderer/ent/nav-model";
import { mergeEnt } from "../../src/renderer/ent/settings-model";
import { sanitizeGame } from "../../src/renderer/ent/sanitize";
import { gameState, hud, MIN, NOW, sessions } from "./fixtures";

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
    const m = mergeEnt({ game: { hud: true, handheld: "yes", breaks: { water: { enabled: true, everyMin: 9999 }, rest: { afterMin: 1 } } }, media: { lyricsOffsets: { a: 99999, b: "x", c: -200 } } });
    expect(m.game.hud).toBe(true);
    expect(m.game.handheld).toBe(false);
    expect(m.game.breaks.water).toEqual({ enabled: true, everyMin: 480 });
    expect(m.game.breaks.rest.afterMin).toBe(15);
    expect(m.media.lyricsOffsets).toEqual({ a: 10000, c: -200 });
  });
});

describe("sanitize: dữ liệu main hỏng", () => {
  it("game", () => {
    expect(sanitizeGame({})).toBeNull();
    const g = sanitizeGame({ inGame: false, todayMs: -5, breaks: [{ kind: "x", dueAt: 1 }, { kind: "eyes", dueAt: 2 }], hud: { cpu: 3, gpu: "x", sources: { cpu: "wmi", gpu: 5 } } })!;
    expect(g.todayMs).toBe(0); expect(g.breaks).toEqual([{ kind: "eyes", dueAt: 2 }]);
    expect(g.hud).toEqual({ cpu: 3, sources: { cpu: "wmi" }, at: 0 });
  });
});

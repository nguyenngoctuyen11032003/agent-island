import { describe, expect, it } from "vitest";
import { DEFAULT_ENT_SETTINGS } from "../../src/core/ent-types";
import { formatOffset } from "../../src/renderer/ent/format";
import { controlsFor, sessionChips, stepOffset } from "../../src/renderer/ent/media-model";
import { PAUSE_SUMMARY_AFTER_MS, shouldShowPauseSummary, summaryRows } from "../../src/renderer/ent/movie-model";
import { mergeEnt } from "../../src/renderer/ent/settings-model";
import { hud, sessions } from "./fixtures";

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
    const m = mergeEnt({ media: { lyricsOffsets: { a: 99999, b: "x", c: -200 } } });
    expect(m.media.lyricsOffsets).toEqual({ a: 10000, c: -200 });
  });
});


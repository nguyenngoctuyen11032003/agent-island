import { describe, expect, it } from "vitest";
import ent from "../../src/main/settings-fragments/ent";
import { loadFeatures, mergeFeatures, fragmentOf } from "../../src/main/settings-fragments";
import { DEFAULT_ENT_SETTINGS } from "../../src/core/ent-types";
import { DEFAULTS } from "../../src/main/settings";
import { FEATURE_MODULES } from "../../src/main/modules";
import { ISLAND_TABS } from "../../src/renderer/tabs-registry";

describe("M5: nối giải trí vào ứng dụng", () => {
  it("fragment ent: mặc định đúng hợp đồng, rác bị bỏ", () => {
    expect(ent.defaults).toEqual(DEFAULT_ENT_SETTINGS);
    const f = loadFeatures({ ent: { study: { subjects: [{ id: "../x", name: "bad" }, { id: "toan", name: "Toán", color: "đỏ" }, { id: "toan", name: "trùng" }] }, game: { breaks: { water: { everyMin: 99999 } } } } });
    const e = fragmentOf({ features: f }, ent);
    expect(e.study.subjects).toEqual([{ id: "toan", name: "Toán", color: "#6aa3ff" }]);
    expect(e.game.breaks.water.everyMin).toBeLessThanOrEqual(600);
  });
  it("lệch lời kẹp ±10 giây, bỏ số 0 và khóa lạ", () => {
    const f = mergeFeatures(loadFeatures({}), { ent: { media: { lyricsOffsets: { abc: 99999, "a b!": 5, z: 0, ok: -250 } } } });
    expect(fragmentOf({ features: f }, ent).media.lyricsOffsets).toEqual({ abc: 10000, ok: -250 });
  });
  it("module giải trí: audio/chips/study mặc định tắt, game bật", () => {
    for (const id of ["audio", "game", "chips", "study"]) expect(FEATURE_MODULES.map((m) => m.id)).toContain(id);
    expect([DEFAULTS.modules.audio, DEFAULTS.modules.chips, DEFAULTS.modules.study, DEFAULTS.modules.game]).toEqual([false, false, false, true]);
  });
  it("tab Học tập đã đăng ký và chỉ hiện khi module study bật", () => {
    const t = ISLAND_TABS.find((x) => x.id === "study");
    expect(t).toBeDefined();
    const snap = (study: boolean) => ({ settings: { modules: { study } } }) as never;
    expect(t!.show(snap(false))).toBe(false);
    expect(t!.show(snap(true))).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import ent from "../../src/main/settings-fragments/ent";
import { loadFeatures, mergeFeatures, fragmentOf } from "../../src/main/settings-fragments";
import { DEFAULT_ENT_SETTINGS } from "../../src/core/ent-types";
import { DEFAULTS } from "../../src/main/settings";
import { FEATURE_MODULES } from "../../src/main/modules";

describe("M5: nối giải trí vào ứng dụng", () => {
  it("fragment ent: mặc định đúng hợp đồng, rác bị bỏ", () => {
    expect(ent.defaults).toEqual(DEFAULT_ENT_SETTINGS);
    const f = loadFeatures({ ent: { game: { breaks: { water: { everyMin: 99999 } } } } });
    const e = fragmentOf({ features: f }, ent);
    expect(e.game.breaks.water.everyMin).toBeLessThanOrEqual(600);
  });
  it("lệch lời kẹp ±10 giây, bỏ số 0 và khóa lạ", () => {
    const f = mergeFeatures(loadFeatures({}), { ent: { media: { lyricsOffsets: { abc: 99999, "a b!": 5, z: 0, ok: -250 } } } });
    expect(fragmentOf({ features: f }, ent).media.lyricsOffsets).toEqual({ abc: 10000, ok: -250 });
  });
  it("module giải trí: game bật mặc định", () => {
    for (const id of ["game"]) expect(FEATURE_MODULES.map((m) => m.id)).toContain(id);
    expect(DEFAULTS.modules.game).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import ent from "../../src/main/settings-fragments/ent";
import { loadFeatures, mergeFeatures, fragmentOf } from "../../src/main/settings-fragments";
import { DEFAULT_ENT_SETTINGS } from "../../src/core/ent-types";

describe("M5: nối giải trí vào ứng dụng", () => {
  it("fragment ent: mặc định đúng hợp đồng, rác bị bỏ", () => {
    expect(ent.defaults).toEqual(DEFAULT_ENT_SETTINGS);
    const f = loadFeatures({ ent: { media: { autoPrimary: "x", tintFromCover: false }, movie: { summaryOnPause: 1 } } });
    const e = fragmentOf({ features: f }, ent);
    expect(e.media).toMatchObject({ autoPrimary: true, tintFromCover: false });
    expect(e.movie.summaryOnPause).toBe(false);
  });
  it("lệch lời kẹp ±10 giây, bỏ số 0 và khóa lạ", () => {
    const f = mergeFeatures(loadFeatures({}), { ent: { media: { lyricsOffsets: { abc: 99999, "a b!": 5, z: 0, ok: -250 } } } });
    expect(fragmentOf({ features: f }, ent).media.lyricsOffsets).toEqual({ abc: 10000, ok: -250 });
  });
});

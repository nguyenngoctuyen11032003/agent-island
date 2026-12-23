import { describe, expect, it } from "vitest";
import { SPRING } from "../../src/renderer/design/tokens";
import { MAX_SCALE, MIN_SCALE, correctedRadius, flipScale, lerp, radiusCss, springFor } from "../../src/renderer/island/flip";
import { fmt, IV_STRINGS, ivLabels } from "../../src/renderer/island/labels";

describe("flipScale", () => {
  it("tỉ lệ cỡ đang thấy / cỡ đích", () => {
    expect(flipScale(100, 400)).toBeCloseTo(0.25);
    expect(flipScale(400, 100)).toBe(4);
    expect(flipScale(100, 100)).toBe(1);
  });
  it("kẹp trong [1/24, 24]; đích 0 hoặc giá trị rác → 1 (không FLIP)", () => {
    expect(flipScale(1, 10_000)).toBe(MIN_SCALE);
    expect(flipScale(10_000, 1)).toBe(MAX_SCALE);
    for (const [v, t] of [[0, 10], [10, 0], [Number.NaN, 10], [10, Number.NaN], [-5, 10], [10, -5], [Number.POSITIVE_INFINITY, 10]] as const) expect(flipScale(v, t)).toBe(1);
  });
  it("lerp nội suy tuyến tính", () => {
    expect(lerp(2, 1, 0)).toBe(2);
    expect(lerp(2, 1, 1)).toBe(1);
    expect(lerp(0.25, 1, 0.5)).toBeCloseTo(0.625);
  });
});

describe("springFor", () => {
  const overshoot = (s: { stiffness: number; damping: number; mass: number }) => { const z = s.damping / (2 * Math.sqrt(s.stiffness * s.mass)); return z >= 1 ? 0 : Math.exp((-Math.PI * z) / Math.sqrt(1 - z * z)); };
  it("quãng dài không bao giờ vọt lố quá 1 px; chỉ quãng ngắn quanh bong bóng mới nảy", () => {
    for (const [a, b] of [["expanded", "bubbles"], ["bubbles", "expanded"], ["expanded", "pill"], ["pill", "expanded"], ["medium", "pill"]] as const) expect(overshoot(springFor(a, b, 340)) * 340).toBeLessThan(1);
    expect(springFor("pill", "bubbles", 60)).toBe(SPRING.bubble);
  });
});

describe("bù bo góc", () => {
  it("sau khi scale, bán kính nhìn thấy vẫn là r", () => {
    for (const [r, sx, sy] of [[18, 0.25, 0.1], [32, 4, 8], [20, 1, 1], [28, 0.5, 2]] as const) {
      const { rx, ry } = correctedRadius(r, sx, sy);
      expect(rx * sx).toBeCloseTo(r);
      expect(ry * sy).toBeCloseTo(r);
    }
  });
  it("tỉ lệ rác không sinh NaN/âm", () => {
    for (const s of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { rx, ry } = correctedRadius(18, s, s);
      expect(Number.isFinite(rx) && Number.isFinite(ry) && rx >= 0 && ry >= 0).toBe(true);
    }
    expect(correctedRadius(-4, 1, 1)).toEqual({ rx: 0, ry: 0 });
  });
  it("chuỗi border-radius: tròn và dính mép trên", () => {
    expect(radiusCss(18, 1, 1)).toBe("18px / 18px");
    expect(radiusCss(18, 0.5, 2)).toBe("36px / 9px");
    expect(radiusCss(32, 1, 1, true)).toBe("0px 0px 32px 32px / 0px 0px 32px 32px");
  });
});

describe("chuỗi giao diện", () => {
  it("en có đúng các khóa của vi, không trống", () => {
    expect(Object.keys(IV_STRINGS.en).sort()).toEqual(Object.keys(IV_STRINGS.vi).sort());
    for (const lang of ["vi", "en"] as const) for (const v of Object.values(IV_STRINGS[lang])) expect(v.trim().length).toBeGreaterThan(0);
  });
  it("mẫu có cùng tham số ở vi và en", () => {
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(IV_STRINGS.vi) as (keyof typeof IV_STRINGS.vi)[]) expect(params(IV_STRINGS.en[k])).toEqual(params(IV_STRINGS.vi[k]));
  });
  it("fmt thay tham số, giữ nguyên tham số thiếu; ngôn ngữ lạ về vi", () => {
    expect(fmt("Mở {text} ({n})", { text: "Nhạc" })).toBe("Mở Nhạc ({n})");
    expect(fmt("{n}+{n}", { n: 2 })).toBe("2+2");
    expect(ivLabels("xx" as never)).toBe(IV_STRINGS.vi);
  });
});

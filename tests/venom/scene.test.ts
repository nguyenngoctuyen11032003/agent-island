import { describe, expect, it } from "vitest";
import { VENOM, distToBodies, opaqueColor, overlayBounds, parseVenomReport, sameVenomReport, venomEligible, venomKind, type VenomGate } from "../../src/core/venom-scene";

const OK: VenomGate = { on: true, mode: "pill", orbPhase: "off", orbReason: "none", flipping: false, dragging: false, reduced: false, saving: false, forcedColors: false, ghost: false, hidden: false, cuBusy: false };
const R = { kind: "pill", bodies: [{ x: 274, y: 8, w: 112, h: 36, r: 18 }], color: "rgb(0 0 0)", avoid: [], eligible: true };

describe("ngưỡng", () => {
  it("giữ đúng số của spec", () => {
    expect(VENOM).toMatchObject({ sense: 150, reach: 70, release: 110, seekExit: 170, halo: 170, nearIn: 400, nearOut: 460, farMs: 100, nearMs: 16 });
  });
});
describe("parseVenomReport", () => {
  it("nhận báo cáo hợp lệ", () => expect(parseVenomReport(R)).toEqual(R));
  it("từ chối: không phải object, kind lạ, hơn 2 thân, hơn 8 vùng tránh, số không hữu hạn, kích thước âm, khóa thừa", () => {
    for (const bad of [null, [], "x", { ...R, kind: "blob" }, { ...R, bodies: [R.bodies[0], R.bodies[0], R.bodies[0]] }, { ...R, avoid: Array(9).fill({ x: 0, y: 0, w: 1, h: 1 }) },
      { ...R, bodies: [{ ...R.bodies[0], x: NaN }] }, { ...R, bodies: [{ ...R.bodies[0], w: -1 }] }, { ...R, extra: 1 }, { ...R, eligible: "yes" }])
      expect(parseVenomReport(bad)).toBeNull();
  });
  it("từ chối màu dài quá 64 ký tự hoặc chứa ký tự ngoài [\\w\\s.,()%/#-]", () => {
    expect(parseVenomReport({ ...R, color: "x".repeat(65) })).toBeNull();
    expect(parseVenomReport({ ...R, color: "url(javascript:1)" })).toBeNull();
    expect(parseVenomReport({ ...R, color: "red;}" })).toBeNull();
  });
  it("eligible với 0 thân bị hạ thành không đủ điều kiện", () => expect(parseVenomReport({ ...R, bodies: [] })?.eligible).toBe(false));
});
describe("sameVenomReport", () => {
  it("lệch dưới 0,5 px coi là giống; đổi màu hay eligible là khác", () => {
    const a = parseVenomReport(R)!;
    expect(sameVenomReport(a, { ...a, bodies: [{ ...a.bodies[0]!, x: 274.3 }] })).toBe(true);
    expect(sameVenomReport(a, { ...a, bodies: [{ ...a.bodies[0]!, x: 276 }] })).toBe(false);
    expect(sameVenomReport(a, { ...a, color: "rgb(4 5 12)" })).toBe(false);
    expect(sameVenomReport(a, { ...a, eligible: false })).toBe(false);
    expect(sameVenomReport(null, a)).toBe(false);
  });
});
describe("opaqueColor", () => {
  it("bỏ alpha ở mọi dạng Chromium trả về", () => {
    expect(opaqueColor("rgb(4, 5, 12)")).toBe("rgb(4 5 12)");
    expect(opaqueColor("rgba(0, 0, 0, 0.72)")).toBe("rgb(0 0 0)");
    expect(opaqueColor("color(srgb 0.0157 0.0196 0.0471 / 0.72)")).toBe("rgb(4 5 12)");
    expect(opaqueColor(" #04050c ")).toBe("rgb(4 5 12)");
    expect(opaqueColor("#000")).toBe("rgb(0 0 0)");
  });
  it("trong suốt hoàn toàn hoặc không đọc được thì null", () => {
    for (const s of ["transparent", "rgba(0, 0, 0, 0)", "color(srgb 0 0 0 / 0)", "", "Canvas", "var(--bg)"]) expect(opaqueColor(s)).toBeNull();
  });
});
describe("venomEligible", () => {
  it("viên thuốc đứng yên, công tắc bật: đủ điều kiện", () => expect(venomEligible(OK)).toBe(true));
  it("mỗi điều kiện chặn đều tắt được", () => {
    for (const k of ["flipping", "dragging", "reduced", "saving", "forcedColors", "ghost", "hidden", "cuBusy"] as const) expect(venomEligible({ ...OK, [k]: true }), k).toBe(false);
    expect(venomEligible({ ...OK, on: false })).toBe(false);
    expect(venomEligible({ ...OK, mode: "notice" })).toBe(false);
    expect(venomEligible({ ...OK, mode: "expanded" })).toBe(false);
  });
  it("bóng: chỉ pha 'orb'; bóng vì trò chơi, toàn màn hình hay điều khiển máy thì không", () => {
    const orb = { ...OK, orbPhase: "orb", orbReason: "chat" as const };
    expect(venomEligible(orb)).toBe(true);
    expect(venomKind(orb)).toBe("orb");
    for (const p of ["shrink", "fadeout", "entering", "leaving", "restoring", "grow"]) expect(venomEligible({ ...orb, orbPhase: p }), p).toBe(false);
    for (const r of ["game", "fullscreen", "cu"] as const) expect(venomEligible({ ...orb, orbReason: r }), r).toBe(false);
    for (const r of ["live", "assistant-unpinned", "user"] as const) expect(venomEligible({ ...orb, orbReason: r }), r).toBe(true);
  });
});
describe("overlayBounds", () => {
  const D = { x: 0, y: 0, w: 1920, h: 1080 };
  it("viên thuốc sát mép trên: nới 170 mỗi phía, cắt ở mép màn hình", () => {
    expect(overlayBounds([{ x: 904, y: 8, w: 112, h: 36, r: 18 }], D)).toEqual({ x: 734, y: 0, w: 452, h: 214 });
  });
  it("hai bong bóng: bao cả hai", () => {
    expect(overlayBounds([{ x: 800, y: 8, w: 128, h: 36, r: 18 }, { x: 936, y: 8, w: 36, h: 36, r: 18 }], D)).toEqual({ x: 630, y: 0, w: 512, h: 214 });
  });
  it("bóng ở góc dưới phải màn hình phụ: không tràn sang màn hình khác", () => {
    expect(overlayBounds([{ x: 3776, y: 998, w: 60, h: 60, r: 30 }], { x: 1920, y: 0, w: 1920, h: 1080 })).toEqual({ x: 3606, y: 828, w: 234, h: 252 });
  });
  it("không có thân thì null", () => expect(overlayBounds([], D)).toBeNull());
});
describe("distToBodies", () => {
  it("lấy thân gần nhất; không có thân trả Infinity", () => {
    expect(distToBodies([{ x: 0, y: 0, w: 60, h: 60, r: 30 }], { x: 130, y: 30 })).toBeCloseTo(70, 6);
    expect(distToBodies([], { x: 0, y: 0 })).toBe(Infinity);
  });
});

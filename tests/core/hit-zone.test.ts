import { describe, expect, it } from "vitest";
import { HIT_ENTER_PAD, HIT_EXIT_PAD, insideIsland, isWindowExit } from "../../src/core/hit-zone";

const r = { left: 100, right: 300, top: 8, bottom: 44 };
describe("insideIsland (A1-03)", () => {
  it("phủ tới mép trên màn hình (y = 0 và khoảng marginTop)", () => {
    expect(insideIsland(r, 200, 0, false)).toBe(true);
    expect(insideIsland(r, 200, 4, false)).toBe(true);
  });
  it("vùng vào hẹp hơn vùng ra (hysteresis)", () => {
    const x = r.right + HIT_ENTER_PAD + 5;
    expect(insideIsland(r, x, 20, false)).toBe(false);
    expect(insideIsland(r, x, 20, true)).toBe(true);
    expect(insideIsland(r, r.right + HIT_EXIT_PAD + 1, 20, true)).toBe(false);
    expect(insideIsland(r, 200, r.bottom + HIT_EXIT_PAD + 1, true)).toBe(false);
    expect(insideIsland(r, 200, r.bottom + HIT_ENTER_PAD + 5, false)).toBe(false);
  });
  it("ngoài hẳn về bên trái thì không trong", () => { expect(insideIsland(r, 50, 20, true)).toBe(false); });
});

describe("isWindowExit (mouseout giả khi đổi setIgnoreMouseEvents)", () => {
  const W = 660, H = 820;
  const out = (x: number, y: number, rel: unknown = null) => ({ relatedTarget: rel, clientX: x, clientY: y });
  it("mouseout(null) ngay giữa island = giả, không phải rời", () => {
    expect(isWindowExit(out(314, 43), W, H)).toBe(false);
    expect(isWindowExit(out(330, 26), W, H)).toBe(false);
  });
  it("có relatedTarget (đi giữa các phần tử) thì không bao giờ là rời", () => {
    expect(isWindowExit(out(-5, -5, {}), W, H)).toBe(false);
  });
  it("chạm/vượt mép trái-phải-dưới hoặc vượt mép trên = rời thật", () => {
    expect(isWindowExit(out(0, 40), W, H)).toBe(true);
    expect(isWindowExit(out(-3, 40), W, H)).toBe(true);
    expect(isWindowExit(out(W, 40), W, H)).toBe(true);
    expect(isWindowExit(out(300, H), W, H)).toBe(true);
    expect(isWindowExit(out(300, -1), W, H)).toBe(true);
  });
  it("dán mép trên (y = 0) là còn trong island, không tính rời", () => {
    expect(isWindowExit(out(300, 0), W, H)).toBe(false);
  });
});

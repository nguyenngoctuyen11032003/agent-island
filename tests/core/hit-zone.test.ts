import { describe, expect, it } from "vitest";
import { HIT_ENTER_PAD, HIT_EXIT_PAD, insideIsland } from "../../src/core/hit-zone";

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

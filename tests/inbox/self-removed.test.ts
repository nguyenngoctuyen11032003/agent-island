import { describe, expect, it } from "vitest";
import { createSelfRemoved } from "../../src/main/inbox/self-removed";

describe("createSelfRemoved (A3-04)", () => {
  it("gone do chính lệnh remove thì bị bỏ qua, id khác vẫn đi tiếp", () => {
    const s = createSelfRemoved();
    s.mark(7);
    expect(s.filterGone([7, 9])).toEqual([9]);
    expect(s.size()).toBe(0);
    expect(s.filterGone([7])).toEqual([7]); // đã dùng một lần
  });
  it("hết hạn thì không nuốt nhầm id được Windows tái dùng", () => {
    let t = 0;
    const s = createSelfRemoved(() => t, 1000);
    s.mark(5);
    t = 1001;
    expect(s.filterGone([5])).toEqual([5]);
  });
});

// Hạn mức Claude gộp từ status line của NHIỀU phiên: số cũ của phiên khác không đè số mới, phiên chưa có số không xóa số đang có.
import { describe, expect, it } from "vitest";
import { UsageTracker, type UsageWindow } from "../../src/core/usage";

const M = 60_000;
const setup = () => { const c = { t: 1_700_000_000_000 }; return { c, u: new UsageTracker(() => c.t), at: (min: number) => (c.t + min * M) / 1000 }; };
const w5 = (used: number, resetsAt: number): UsageWindow => ({ minutes: 300, used, resetsAt });
const w7 = (used: number, resetsAt: number): UsageWindow => ({ minutes: 10080, used, resetsAt });
const used = (u: UsageTracker) => u.list()[0]?.windows.map((w) => [w.minutes, w.used]) ?? [];

describe("UsageTracker với nhiều phiên", () => {
  it("phiên mới chưa có rate_limits (trước phản hồi API đầu tiên) không xóa hạn mức đang hiện", () => {
    const { u, at } = setup();
    u.set("claude", [w5(80, at(120)), w7(30, at(5000))], "A");
    expect(u.set("claude", [], "B")).toBe(false);
    expect(used(u)).toEqual([[300, 80], [10080, 30]]);
    u.set("claude", [w5(81, at(120))], "A"); // thiếu riêng cửa sổ tuần
    expect(used(u)).toEqual([[300, 81], [10080, 30]]);
  });
  it("phiên cũ vẽ lại status line với số cũ hơn: giữ số mới, không mất ước tính 'đầy sau', không ghi là vừa cập nhật", () => {
    const { u, at, c } = setup();
    const r = at(280);
    u.set("claude", [w5(62, r)], "A");
    u.set("claude", [w5(70, r)], "B"); c.t += 10 * M;
    u.set("claude", [w5(80, r)], "B");
    const before = u.list()[0]!;
    expect(before.windows[0]!.fullIn).toBeGreaterThan(0);
    c.t += M;
    expect(u.set("claude", [w5(62, r)], "A")).toBe(false);
    expect(u.list()[0]).toEqual(before);
  });
  it("phiên lần đầu báo số thấp hơn trong cùng cửa sổ: chưa đủ tin; số của chính nó đổi (vừa gọi API) thì tin, kể cả khi giảm (nâng gói)", () => {
    const { u, at } = setup();
    const r = at(200);
    u.set("claude", [w5(80, r)], "A");
    u.set("claude", [w5(20, r)], "B");
    expect(used(u)).toEqual([[300, 80]]);
    u.set("claude", [w5(21, r)], "B");
    expect(used(u)).toEqual([[300, 21]]);
    u.set("claude", [w5(80, r)], "A"); // A vẫn là số cũ
    expect(used(u)).toEqual([[300, 21]]);
  });
  it("cửa sổ mới (đã reset) luôn thay cửa sổ cũ; số của cửa sổ cũ tới sau bị bỏ", () => {
    const { u, at, c } = setup();
    const r1 = at(10);
    u.set("claude", [w5(95, r1)], "A");
    c.t += 11 * M;
    const r2 = at(300);
    u.set("claude", [w5(1, r2)], "B");
    expect(used(u)).toEqual([[300, 1]]);
    u.set("claude", [w5(95, r1)], "A");
    expect(used(u)).toEqual([[300, 1]]);
  });
  it("qua giờ reset mà chưa phiên nào báo: list() không còn đưa số cũ", () => {
    const { u, at, c } = setup();
    u.set("claude", [w5(95, at(10)), w7(40, at(5000))], "A");
    c.t += 11 * M;
    expect(used(u)).toEqual([[10080, 40]]);
    c.t += 5000 * M;
    expect(u.list()).toEqual([]);
  });
  describe("đổi tài khoản Claude", () => {
    const OLD = "phiên tài khoản cũ", NEW = "phiên tài khoản mới";
    it("cửa sổ 5 giờ mới hơn, tuần reset SỚM hơn: thay cả bộ, không ghép 5 giờ của người này với tuần của người kia", () => {
      const { u, at } = setup();
      u.set("claude", [w5(95, at(180)), w7(88, at(7200))], OLD);
      u.set("claude", [w5(3, at(300)), w7(12, at(2880))], NEW);
      expect(used(u)).toEqual([[300, 3], [10080, 12]]);
      expect(u.set("claude", [w5(95, at(180)), w7(88, at(7200))], OLD)).toBe(false); // cửa sổ cũ còn mở vẽ lại
      expect(used(u)).toEqual([[300, 3], [10080, 12]]);
    });
    it("cửa sổ 5 giờ của tài khoản cũ đã hết: số mới không bị ghép với tuần cũ", () => {
      const { u, at, c } = setup();
      const week = at(7200), week2 = at(2880);
      u.set("claude", [w5(95, at(10)), w7(88, week)], OLD);
      c.t += 11 * M;
      u.set("claude", [w5(2, at(300)), w7(12, week2)], NEW);
      expect(used(u)).toEqual([[300, 2], [10080, 12]]);
    });
    it("mọi cửa sổ đều reset sớm hơn: chưa đủ tin ở lần báo đầu, phiên vừa gọi API (số đổi) thì thay cả bộ", () => {
      const { u, at } = setup();
      const a = at(120), b = at(2880);
      u.set("claude", [w5(95, at(180)), w7(88, at(7200))], OLD);
      u.set("claude", [w5(3, a), w7(12, b)], NEW);
      expect(used(u)).toEqual([[300, 95], [10080, 88]]);
      u.set("claude", [w5(4, a), w7(12, b)], NEW);
      expect(used(u)).toEqual([[300, 4], [10080, 12]]);
    });
    it("tốc độ dùng không tính bắc cầu giữa hai tài khoản", () => {
      const { u, at, c } = setup();
      u.set("claude", [w5(10, at(180))], OLD); c.t += 10 * M;
      u.set("claude", [w5(60, at(290))], NEW);
      expect(u.list()[0]!.windows[0]!.fullIn).toBeUndefined();
    });
  });
  it("nghìn phiên khác nhau không làm phình bộ nhớ", () => {
    const { u, at } = setup();
    for (let i = 0; i < 3000; i++) u.set("claude", [w5(10, at(100))], `s${i}`);
    expect((u as unknown as { own: Map<string, unknown> }).own.size).toBeLessThanOrEqual(200);
  });
});

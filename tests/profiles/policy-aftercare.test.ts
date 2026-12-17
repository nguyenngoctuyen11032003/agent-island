import { describe, expect, it } from "vitest";
import { buildAftercare, cardTitleKey } from "../../src/core/profile-aftercare";

const MIN = 60_000;
describe("buildAftercare", () => {
  const ended = { id: "meeting" as const, from: 1000, to: 1000 + 30 * MIN };
  it("dựng thẻ với id ổn định <hồ sơ>-<from>, loại theo chính sách", () => {
    const c = buildAftercare(ended, { total: 5, important: 2 })!;
    expect(c).toEqual({ id: "meeting-1000", profile: "meeting", kind: "after-meeting", from: 1000, to: 1000 + 30 * MIN, total: 5, important: 2, dismissed: false });
    expect(buildAftercare(ended, { total: 1, important: 0 })!.id).toBe(c.id);
  });
  it("null khi aftercare none (Bình thường), khoảng dưới 60 giây, hoặc không có tin", () => {
    expect(buildAftercare({ id: "normal", from: 0, to: 10 * MIN }, { total: 3, important: 1 })).toBeNull();
    expect(buildAftercare({ id: "movie", from: 0, to: 59_999 }, { total: 3, important: 1 })).toBeNull();
    expect(buildAftercare({ id: "movie", from: 0, to: MIN }, { total: 3, important: 1 })).not.toBeNull();
    expect(buildAftercare(ended, { total: 0, important: 0 })).toBeNull();
  });
  it("Ngủ (morning): dựng khi có tin hoặc đã sáng, vẫn null nếu khoảng quá ngắn", () => {
    const sleep = { id: "sleep" as const, from: 0, to: 7 * 60 * MIN };
    expect(buildAftercare(sleep, { total: 0, important: 0 })).toBeNull();
    expect(buildAftercare(sleep, { total: 2, important: 0 })?.kind).toBe("morning");
    expect(buildAftercare(sleep, { total: 0, important: 0 }, { morning: true })?.kind).toBe("morning");
    expect(buildAftercare({ id: "sleep", from: 0, to: 1000 }, { total: 0, important: 0 }, { morning: true })).toBeNull();
  });
  it("chính sách đã vá thắng bảng mặc định; số liệu được chuẩn hóa (important ≤ total, không âm)", () => {
    expect(buildAftercare({ id: "custom:aaaa0001", from: 0, to: 5 * MIN }, { total: 3, important: 9 }, { policy: { aftercare: "after-game" } })).toMatchObject({ kind: "after-game", total: 3, important: 3 });
    expect(buildAftercare(ended, { total: 4, important: -2 })).toMatchObject({ total: 4, important: 0 });
    expect(buildAftercare({ id: "custom:aaaa0001", from: 0, to: 5 * MIN }, { total: 3, important: 1 })).toBeNull();
  });
  it("cardTitleKey là khóa i18n theo loại", () => {
    expect(cardTitleKey({ kind: "after-movie" })).toBe("profile.aftercare.after-movie.title");
    expect(cardTitleKey({ kind: "on-return" })).toBe("profile.aftercare.on-return.title");
  });
});

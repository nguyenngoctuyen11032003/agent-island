import { describe, expect, it } from "vitest";
import { UsageTracker } from "../../src/core/usage";

describe("rv9c: hai cửa sổ cùng 10080 phút (seven_day + spend_limit hằng tuần)", () => {
  it("không dùng chung mẫu tốc độ: seven_day vẫn có dự báo khi spend_limit đứng yên ở mức cao hơn", () => {
    let t = 1_000_000_000_000;
    const u = new UsageTracker(() => t);
    u.set("claude", [{ minutes: 10080, used: 10 }, { minutes: 10080, used: 50 }]);
    t += 10 * 60_000;
    u.set("claude", [{ minutes: 10080, used: 12 }, { minutes: 10080, used: 50 }]);
    const w = u.list()[0]!.windows;
    expect(w).toHaveLength(2);
    expect(w[0]!.fullIn).toBe(440);
    expect(w[1]!.fullIn).toBeUndefined();
  });
});

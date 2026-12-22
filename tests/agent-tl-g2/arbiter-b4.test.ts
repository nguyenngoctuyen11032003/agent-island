import { describe, expect, it } from "vitest";
import type { Activity } from "../../src/core/activity";
import { arbitrate, arbitrateM4 } from "../../src/core/arbiter";

const wait = (id: string, at: number, mod = "agents"): Activity => ({ moduleId: mod, key: `wait:${id}`, priority: 4, persistent: true, createdAt: at, summary: { icon: "agent", text: id, tone: "wait" } });

describe("B4: thẻ chính của các phiên 'chờ' mức 4 là phiên chờ LÂU nhất và không nhảy", () => {
  it("legacy: nhiều phiên chờ → chính = chờ lâu nhất; phiên mới chờ thêm không giành chỗ", () => {
    const r1 = arbitrate({ activities: [wait("b", 200), wait("a", 100)], now: 300, dnd: false });
    expect(r1.primary?.key).toBe("wait:a");
    const r2 = arbitrate({ activities: [wait("c", 250), wait("b", 200), wait("a", 100)], now: 300, dnd: false });
    expect(r2.primary?.key).toBe("wait:a");
    expect(r2.overflow).toBe(2); // 2 phiên còn lại nằm trong hàng đợi (cùng module nên không thành chip phụ)
  });
  it("M4 (có hồ sơ): cùng quy tắc", () => {
    const r = arbitrateM4({ activities: [wait("b", 200), wait("a", 100), wait("c", 300)], now: 400, dnd: false });
    expect(r.primary?.key).toBe("wait:a");
  });
  it("không đổi thứ tự mặc định của module khác ở mức 4 (mới nhất trước) và của các mức dưới", () => {
    const r = arbitrate({ activities: [wait("x", 100, "calls"), wait("y", 200, "calls")], now: 300, dnd: false });
    expect(r.primary?.key).toBe("wait:y");
    const low: Activity[] = [{ ...wait("p", 100), priority: 3 }, { ...wait("q", 200), priority: 3 }];
    expect(arbitrate({ activities: low, now: 300, dnd: false }).primary?.key).toBe("wait:q");
  });
});

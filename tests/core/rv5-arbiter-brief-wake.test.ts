import { describe, expect, it } from "vitest";
import { arbitrateM4, nextWake } from "../../src/core/arbiter";
import type { Activity } from "../../src/core/activity";
import { NOTICE_MS } from "../../src/core/activity";
import { POLICY_TABLE } from "../../src/core/profile-policy";

const focus = { primary: "focus", overlays: [], policy: POLICY_TABLE.focus, overridden: false } as never;
const urgent = (now: number): Activity => ({ moduleId: "system", key: "batt", priority: 4, persistent: true, createdAt: now, summary: { icon: "warn", text: "Pin yếu" } });

describe("rv5: hồ sơ Tập trung (urgent=brief) bung ngắn rồi thu, nên phải có hẹn tính lại", () => {
  const t0 = 1_000_000;
  it("việc mức 4 chỉ bung trong noticeMs rồi về compact", () => {
    const a = urgent(t0);
    expect(arbitrateM4({ activities: [a], now: t0 + 10, dnd: false, profile: focus }).mode).toBe("notice");
    expect(arbitrateM4({ activities: [a], now: t0 + NOTICE_MS + 1, dnd: false, profile: focus }).mode).toBe("compact");
  });
  it("nextWake trả mốc hết bung ngắn cho việc mức 3/4 (không chỉ mức 2)", () => {
    const a = urgent(t0);
    expect(nextWake([a], t0 + 10)).toBe(t0 + NOTICE_MS);
    const c: Activity = { ...a, key: "c", priority: 3 };
    expect(nextWake([c], t0 + 10)).toBe(t0 + NOTICE_MS);
  });
});

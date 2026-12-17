import { describe, expect, it } from "vitest";
import { arbitrate } from "../src/core/arbiter";
import { NOTICE_MS } from "../src/core/activity";
import type { Activity, ArbiterInput, ArbiterResult } from "../src/core/activity";
import { genActivities, NOW, rng } from "./profiles/policy-gen";

/** Bản sao NGUYÊN VĂN trọng tài trước M4, làm chuẩn tương thích ngược. */
function legacyArbitrate({ activities, now, dnd, manual = false, noticeMs = NOTICE_MS, dndOwners = [] }: ArbiterInput & { dndOwners?: string[] }): ArbiterResult {
  let live = activities.filter((a) => a.persistent || a.expiresAt === undefined || a.expiresAt > now);
  if (dnd) live = live.filter((a) => a.priority >= 4 || a.breakThrough === true || dndOwners.includes(a.moduleId));
  const visible = live.filter((a) => manual || a.priority >= 1);
  const sorted = [...visible].sort((a, b) => b.priority - a.priority || b.createdAt - a.createdAt);
  const primary = sorted[0];
  if (!primary) return { overflow: 0, mode: "none", queue: [] };
  const secondary = sorted.slice(1).find((a) => a.moduleId !== primary.moduleId);
  const shown = new Set([primary, secondary]);
  const queue = sorted.filter((a) => !shown.has(a));
  const urgent = primary.priority >= 4;
  const fresh = primary.priority === 2 && now - primary.createdAt < noticeMs;
  return { primary, secondary, overflow: queue.length, mode: urgent || fresh ? "notice" : "compact", queue };
}

describe("trọng tài M4: tương thích ngược", () => {
  it("(f) không profile/overrides: kết quả deep-equal bản cũ trên 600 mẫu ngẫu nhiên (cả tie-break theo thứ tự đầu vào)", () => {
    const r = rng(777);
    for (let i = 0; i < 600; i++) {
      const activities = genActivities(r, 10).map((a): Activity => ({ ...a, createdAt: NOW - r.int(3) * 1000 })); // nhiều hòa điểm
      const input = { activities, now: NOW, dnd: r.chance(0.3), manual: r.chance(0.4), noticeMs: r.chance(0.5) ? undefined : 1000 * (1 + r.int(9)), dndOwners: r.chance(0.5) ? ["pomodoro", "calls"] : undefined };
      expect(arbitrate(input)).toStrictEqual(legacyArbitrate(input));
      // trường M4 (class/app/person) trong hoạt động không làm đổi kết quả cũ
      const stripped = activities.map(({ class: _c, app: _a, person: _p, ...rest }) => rest as Activity);
      expect(arbitrate({ ...input, activities: stripped })).toStrictEqual(legacyArbitrate({ ...input, activities: stripped }));
    }
  });
  it("profile: undefined tường minh vẫn là đường cũ", () => {
    const a: Activity = { moduleId: "media", key: "m", priority: 1, persistent: true, createdAt: NOW, summary: { icon: "x", text: "m" } };
    const res = arbitrate({ activities: [a], now: NOW, dnd: false, profile: undefined, overrides: undefined });
    expect(res).toStrictEqual(legacyArbitrate({ activities: [a], now: NOW, dnd: false }));
    expect("hidden" in res).toBe(false);
  });
});

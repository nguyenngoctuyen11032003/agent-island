import { describe, expect, it } from "vitest";
import { AGENT_DEFAULTS } from "../src/core/agent-mode";
import { DEFAULTS, migrateWorkLimits1 } from "../src/main/settings";
import workFragment from "../src/main/settings-fragments/work";

/** G3 C-B1: trần mặc định 60/30 → 120/45 cho việc thật; config cũ vẫn nạp được, giá trị người dùng tự đặt được giữ. */
describe("migrateWorkLimits1", () => {
  it("config cũ lưu đúng mặc định cũ → nâng lên 120/45", () => {
    const j = { features: { work: { enabled: true, maxSteps: 60, maxMinutes: 30, maxScreenshots: 40 } } };
    migrateWorkLimits1(j);
    expect(j.features.work).toMatchObject({ enabled: true, maxSteps: 120, maxMinutes: 45, maxScreenshots: 40 });
    expect((j as Record<string, unknown>).workLimits1).toBe(true);
  });
  it("người dùng tự đặt (khác mặc định cũ) thì giữ nguyên; chạy lần hai không đổi gì", () => {
    const j = { features: { work: { maxSteps: 80, maxMinutes: 20 } } };
    migrateWorkLimits1(j);
    expect(j.features.work).toEqual({ maxSteps: 80, maxMinutes: 20 });
    const k: Record<string, unknown> = { workLimits1: true, features: { work: { maxSteps: 60 } } };
    migrateWorkLimits1(k);
    expect((k.features as { work: { maxSteps: number } }).work.maxSteps).toBe(60);
  });
  it("config không có features/work vẫn nạp được; cài mới đã có cờ", () => {
    for (const j of [{}, { features: null }, { features: { work: 3 } }, { features: [] }]) expect(() => migrateWorkLimits1(j as Record<string, unknown>)).not.toThrow();
    expect(DEFAULTS.workLimits1).toBe(true);
  });
  it("validate giữ trần cứng; thiếu giá trị → mặc định mới", () => {
    expect(workFragment.validate({}, AGENT_DEFAULTS)).toMatchObject({ maxSteps: 120, maxMinutes: 45 });
    expect(workFragment.validate({ maxSteps: 99999, maxMinutes: 9999 }, AGENT_DEFAULTS)).toMatchObject({ maxSteps: 500, maxMinutes: 240 });
  });
});

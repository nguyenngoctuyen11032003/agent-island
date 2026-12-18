import { describe, expect, it } from "vitest";
import { CONFIG_SCHEMA_VERSION, DEFAULTS, migrateConfigSchema } from "../src/main/settings";

describe("schemaVersion của config.json (A6-05)", () => {
  it("cài mới mang phiên bản hiện tại", () => {
    expect(DEFAULTS.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
  });
  it("config cũ không có trường vẫn nạp được: gán phiên bản, giữ nguyên giá trị khác", () => {
    const j: Record<string, unknown> = { language: "en", collapseSec: 7 };
    const r = migrateConfigSchema(j);
    expect(r.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
    expect(r.language).toBe("en");
    expect(r.collapseSec).toBe(7);
  });
  it("phiên bản rác (chuỗi, âm, NaN) coi như config cũ", () => {
    for (const bad of ["x", -3, NaN, null, 1.5]) {
      expect(migrateConfigSchema({ schemaVersion: bad }).schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
    }
  });
  it("config do bản mới hơn ghi: giữ nguyên số phiên bản (không hạ) để không mất dữ liệu", () => {
    expect(migrateConfigSchema({ schemaVersion: CONFIG_SCHEMA_VERSION + 5 }).schemaVersion).toBe(CONFIG_SCHEMA_VERSION + 5);
  });
});

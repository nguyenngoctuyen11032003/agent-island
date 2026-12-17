import { describe, expect, it, vi } from "vitest";
import { FEATURE_MODULES, featureModules } from "../../src/main/modules";
import { DEFAULTS } from "../../src/main/settings";

const mod = (id: string) => ({ id, requiredPermissions: [], start() {}, stop() {} });

describe("modules/index", () => {
  it("stub null bị bỏ qua", () => {
    expect(featureModules([{ id: "calendar", owner: "D", mod: null }])).toEqual([]);
  });
  it("module sai id bị bỏ qua và báo lỗi", () => {
    const report = vi.fn();
    expect(featureModules([{ id: "calendar", owner: "D", mod: mod("lich") }, { id: "peeks", owner: "F", mod: mod("peeks") }], report).map((m) => m.id)).toEqual(["peeks"]);
    expect(report).toHaveBeenCalledOnce();
  });
  it("mọi module tính năng mới mặc định TẮT (trừ hộp thư, hồ sơ, game và liveactivity: BẬT; liveactivity chỉ là vỏ, cổng do la.enabled=false giữ tắt), id không trùng module có sẵn", () => {
    const ids = FEATURE_MODULES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(DEFAULTS.modules[id]).toBe(id === "inbox" || id === "profile" || id === "game" || id === "liveactivity");
  });
});

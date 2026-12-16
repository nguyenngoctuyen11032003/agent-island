import { describe, expect, it } from "vitest";
import { CORE_VIEWS, ISLAND_TABS, findTab } from "../../src/renderer/tabs-registry";
import { SETTINGS_TABS } from "../../src/renderer/settings-tabs";

describe("tabs-registry", () => {
  it("tab island: id không trùng nhau và không trùng trang có sẵn", () => {
    const ids = ISLAND_TABS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(CORE_VIEWS as readonly string[]).not.toContain(id);
  });

  it("findTab: id lạ hoặc trang có sẵn → undefined (Expanded dùng trang có sẵn)", () => {
    expect(findTab("home")).toBeUndefined();
    expect(findTab("khong-co")).toBeUndefined();
  });

  it("trang Cài đặt tính năng: id không trùng nhau", () => {
    const ids = SETTINGS_TABS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

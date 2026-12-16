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

describe("buildTabs", () => {
  const tab = (id: string, order?: number) => ({ id, order, icon: "grid", label: "home" as const, show: () => true, Component: () => null });
  it("bỏ tab trùng trang có sẵn và trùng nhau, báo lỗi, sắp theo order", async () => {
    const { buildTabs } = await import("../../src/renderer/tabs-registry");
    const errs: string[] = [];
    const out = buildTabs([tab("assistant"), tab("b", 5), tab("a", 1), tab("b")], (m) => errs.push(m));
    expect(out.map((x) => x.id)).toEqual(["a", "b"]);
    expect(errs).toHaveLength(2);
  });
});

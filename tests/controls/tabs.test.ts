import { describe, expect, it } from "vitest";
import { buildTabs } from "../../src/renderer/tabs-registry";
import { tabs } from "../../src/renderer/tabs/controls";
import type { Snapshot } from "../../src/core/types";

const snap = (controls: boolean) => ({ settings: { modules: { controls } } }) as unknown as Snapshot;

describe("tab Điều khiển và Gương", () => {
  it("đăng ký đúng hai tab (nút chủ + ngăn Gương), không trùng id có sẵn", () => {
    const errs: string[] = [];
    const out = buildTabs(tabs, (m) => errs.push(m));
    expect(errs).toEqual([]);
    expect(out.map((x) => x.id)).toEqual(["controls", "mirror"]);
  });
  it("chỉ hiện trên dock khi module controls bật", () => {
    const host = tabs.find((x) => x.id === "controls")!;
    expect(host.show(snap(true))).toBe(true);
    expect(host.show(snap(false))).toBe(false);
    // Gương đã gộp vào nút Điều khiển: không có nút riêng, vẫn mở được bằng open-tab.
    const mirror = tabs.find((x) => x.id === "mirror")!;
    expect(mirror.mergedInto).toBe("controls");
    expect(mirror.show(snap(true))).toBe(false);
  });
});

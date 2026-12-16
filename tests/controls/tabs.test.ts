import { describe, expect, it } from "vitest";
import { buildTabs } from "../../src/renderer/tabs-registry";
import { tabs } from "../../src/renderer/tabs/controls";
import type { Snapshot } from "../../src/core/types";

const snap = (controls: boolean) => ({ settings: { modules: { controls } } }) as unknown as Snapshot;

describe("tab Điều khiển và Gương", () => {
  it("đăng ký đúng hai tab, không trùng id có sẵn", () => {
    const errs: string[] = [];
    const out = buildTabs(tabs, (m) => errs.push(m));
    expect(errs).toEqual([]);
    expect(out.map((x) => x.id)).toEqual(["controls", "mirror"]);
  });
  it("chỉ hiện trên dock khi module controls bật", () => {
    for (const x of tabs) { expect(x.show(snap(true))).toBe(true); expect(x.show(snap(false))).toBe(false); }
  });
});

import { describe, expect, it } from "vitest";
import { QUICK_TOOLS } from "../../src/core/m8-types";
import { PRESET_IDS } from "../../src/core/m7-types";
import { KNOWN_TABS } from "../../src/core/presets";
import { MERGED_INTO } from "../../src/core/dock-smart";
import { applySuggestion, availability, groupsForPresets, listTools, PRESET_GROUP, QUICK_GROUPS, QUICK_PLANNED, QUICK_REGISTRY, suggestToolsForPresets, toolsForGroups } from "../../src/core/quick-registry";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const env = { platform: "win32", hasConvert: true };

describe("sổ đăng ký công cụ nhanh", () => {
  it("mọi QUICK_TOOLS có đúng một mục, mọi mục thuộc ít nhất một nhóm hợp lệ", () => {
    expect(QUICK_REGISTRY.map((d) => d.id).sort()).toEqual([...QUICK_TOOLS].sort());
    for (const d of QUICK_REGISTRY) {
      expect(d.groups.length).toBeGreaterThan(0);
      for (const g of d.groups) expect(QUICK_GROUPS).toContain(g);
    }
  });

  it("icon dùng tên có thật trong icons.tsx, không emoji", () => {
    const src = readFileSync(resolve(__dirname, "../../src/renderer/icons.tsx"), "utf8");
    for (const d of [...QUICK_REGISTRY, ...QUICK_PLANNED]) {
      expect(src, `icon ${d.icon}`).toMatch(new RegExp(`^\\s{2}${d.icon}:`, "m"));
      expect(d.icon).toMatch(/^[a-z]+$/);
    }
  });

  it("công cụ mở tab trỏ tới tab có thật", () => {
    for (const d of QUICK_REGISTRY.filter((x) => x.kind === "tab")) expect([...KNOWN_TABS, ...Object.keys(MERGED_INTO)]).toContain(d.tab);
  });

  it("công cụ Gói 9 (build/render) chưa làm: ghi rõ lý do, không nằm trong QUICK_TOOLS", () => {
    for (const p of QUICK_PLANNED) {
      expect(p.reason).toBe("Cần Live Activity API (Gói 9)");
      expect((QUICK_TOOLS as readonly string[]).includes(p.id)).toBe(false);
    }
  });

  it("toolsForGroups: theo nhóm, không trùng, rỗng cho nhóm không có công cụ riêng", () => {
    expect(toolsForGroups(["dev"])).toEqual(["units", "terminal", "repo"]);
    expect(toolsForGroups(["creator"])).toEqual(["eyedropper", "screenshot"]);
    expect(toolsForGroups(["student"])).toEqual(["units", "flashcards", "due"]);
    expect(toolsForGroups(["dev", "office"])).toEqual(["clocks", "units", "terminal", "repo", "today", "prep"]);
    expect(toolsForGroups(["media"])).toEqual([]);
    expect(toolsForGroups([])).toEqual([]);
    for (const g of QUICK_GROUPS) expect(new Set(toolsForGroups([g])).size).toBe(toolsForGroups([g]).length);
  });
});

describe("tính khả dụng", () => {
  it("units cần bộ đổi đơn vị; terminal/repo cần Windows", () => {
    const units = QUICK_REGISTRY.find((d) => d.id === "units")!;
    expect(availability(units, env)).toEqual({ available: true });
    expect(availability(units, { ...env, hasConvert: false })).toEqual({ available: false, reason: "Chưa nối bộ đổi đơn vị" });
    const term = QUICK_REGISTRY.find((d) => d.id === "terminal")!;
    expect(availability(term, { ...env, platform: "linux" }).available).toBe(false);
    expect(availability(term, env).available).toBe(true);
  });
});

describe("listTools", () => {
  it("enabled theo QuickSettings.enabled; nhóm chỉ để xếp trước, không tự bật", () => {
    const l = listTools({ enabled: ["clocks"], groups: ["creator"] }, env);
    expect(l).toHaveLength(QUICK_TOOLS.length);
    expect(l.slice(0, 2).map((t) => t.id)).toEqual(["eyedropper", "screenshot"]);
    expect(l.filter((t) => t.enabled).map((t) => t.id)).toEqual(["clocks"]);
    expect(listTools({ enabled: [], groups: ["dev", "office", "creator"] }, env).some((t) => t.enabled)).toBe(false);
  });
  it("mặc định (không nhóm) giữ thứ tự đăng ký và không bật gì", () => {
    const l = listTools({ enabled: [], groups: [] }, env);
    expect(l.map((t) => t.id)).toEqual(QUICK_REGISTRY.map((d) => d.id));
    expect(l.every((t) => !t.enabled)).toBe(true);
  });
  it("công cụ không dùng được mang reason", () => {
    const u = listTools({ enabled: ["units"], groups: [] }, { ...env, hasConvert: false }).find((t) => t.id === "units")!;
    expect(u).toMatchObject({ enabled: true, available: false, reason: "Chưa nối bộ đổi đơn vị" });
  });
});

describe("hồ sơ onboarding → nhóm gợi ý", () => {
  it("mọi hồ sơ có nhóm hợp lệ", () => {
    for (const id of PRESET_IDS) expect(QUICK_GROUPS).toContain(PRESET_GROUP[id]);
  });
  it("ánh xạ đúng và bỏ id lạ/trùng", () => {
    expect(groupsForPresets(["coder", "creative", "coder", "nope", 3, null])).toEqual(["dev", "creator"]);
    expect(groupsForPresets(["entertainment", "gamer"])).toEqual(["media", "gamer"]);
    expect(suggestToolsForPresets(["student"])).toEqual(["units", "flashcards", "due"]);
    expect(suggestToolsForPresets([])).toEqual([]);
  });
  it("gợi ý KHÔNG bật gì; applySuggestion chỉ thêm, không tắt thứ đang bật", () => {
    const cur = { enabled: ["clocks" as const], groups: [], clocks: ["UTC"] };
    expect(suggestToolsForPresets(["coder"])).not.toContain("clocks");
    const next = applySuggestion(cur, ["coder"]);
    expect(next.enabled).toEqual(["clocks", "units", "terminal", "repo"]);
    expect(next.groups).toEqual(["dev"]);
    expect(next.clocks).toEqual(["UTC"]);
    expect(cur.enabled).toEqual(["clocks"]); // không sửa bản gốc
  });
});

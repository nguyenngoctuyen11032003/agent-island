import { describe, expect, it } from "vitest";
import { BASE_TABS, CONTEXT_TABS } from "../../src/core/dock-smart";
import { PRESET_IDS } from "../../src/core/m7-types";
import { KNOWN_TABS } from "../../src/core/presets";
import ns from "../../src/renderer/onboarding/i18n";
import { allSummaryTabs, tabSummary } from "../../src/renderer/onboarding/tabSummary";
import { TAB_LABEL } from "../../src/renderer/onboarding/StepRole";

describe("tóm tắt 'Sẽ hiện các tab'", () => {
  it("không chọn gì: chỉ bộ mặc định phổ quát 4 nút, không tab thêm", () => {
    const s = tabSummary([]);
    expect(s.always).toEqual([...BASE_TABS]);
    expect(s.always).toHaveLength(4);
    expect(s.chosen).toEqual([]);
  });

  it("chọn một nhóm: thêm đúng tab chuyên biệt, đã gộp nút phụ và bỏ tab ngữ cảnh", () => {
    expect(tabSummary(["office"]).chosen).toEqual(["today"]); // today + inbox(ngữ cảnh) + clip(ngữ cảnh)
    expect(tabSummary(["student"]).chosen).toEqual(["study", "today"]);
    expect(tabSummary(["coder"]).chosen).toEqual([]); // agents/clip là ngữ cảnh; lõi đã có
    expect(tabSummary(["creative"]).chosen).toEqual(["controls"]);
  });

  it("chọn nhiều nhóm = hợp, không trùng; id lạ và trùng bị bỏ", () => {
    const s = tabSummary(["office", "student", "office", "hacker"]);
    expect(s.chosen).toEqual(["today", "study"]);
    expect(new Set(s.chosen).size).toBe(s.chosen.length);
  });

  it("chọn tất cả: không tab nào trùng bộ lõi hay tab ngữ cảnh, mọi tab đều biết", () => {
    const s = tabSummary(PRESET_IDS);
    for (const t of s.chosen) {
      expect(BASE_TABS).not.toContain(t);
      expect(CONTEXT_TABS).not.toContain(t);
      expect(KNOWN_TABS).toContain(t);
    }
    expect(s.chosen).toEqual(expect.arrayContaining(["today", "study", "controls"]));
  });

  it("tab ngữ cảnh nêu cho người dùng không gồm live activity", () => {
    const { auto } = tabSummary([]);
    expect(auto).toEqual(expect.arrayContaining(["agents", "clip", "shelf", "lyrics", "inbox"]));
    expect(auto).not.toContain("liveact");
  });

  it("mọi tab có thể xuất hiện đều có nhãn vi + en", () => {
    for (const id of allSummaryTabs()) {
      const key = TAB_LABEL[id];
      expect(key, id).toBeTruthy();
      expect((ns.vi as Record<string, string>)[key!], `vi.${id}`).toBeTruthy();
      expect((ns.en as Record<string, string>)[key!], `en.${id}`).toBeTruthy();
    }
  });
});

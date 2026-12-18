import { createElement as h, Fragment } from "react";
import { describe, expect, it } from "vitest";
import { SETTINGS_GROUPS } from "../../src/core/m7-types";
import { ADVANCED_KEY, GROUP_OF_PAGE, PAGE_KEYWORDS, PAGE_ORDER, collectEntries, groupOf, navGroups, nodeText, pageEntry, parseAnchor, readAdvanced, resolveScheme, sectionKeywords, textScaleOf, writeAdvanced } from "../../src/renderer/settings-model";
import { Group, Row } from "../../src/renderer/settings-ui";
import { searchSettings } from "../../src/renderer/settings-ui-search";

describe("nhóm và thứ tự trang", () => {
  it("mọi nhóm của Prompt 16.3 có ít nhất một trang", () => {
    const used = new Set(Object.values(GROUP_OF_PAGE));
    for (const g of SETTINGS_GROUPS) expect(used.has(g), g).toBe(true);
  });
  it("PAGE_ORDER chỉ gồm trang đã biết; mọi trang có từ khóa", () => {
    for (const id of PAGE_ORDER) { expect(GROUP_OF_PAGE[id], id).toBeTruthy(); expect(PAGE_KEYWORDS[id]?.length, id).toBeGreaterThan(2); }
  });
  it("navGroups: theo thứ tự nhóm, nhóm rỗng bị bỏ, trang lạ vào nhóm nêu rõ hoặc 'general'", () => {
    const pages = [{ id: "advanced" }, { id: "privacy" }, { id: "x-new", group: "appearance" as const }, { id: "general" }, { id: "zzz" }, { id: "hotkeys" }, { id: "features" }];
    const g = navGroups(pages);
    expect(g.map((x) => x.group)).toEqual(["general", "appearance", "hotkeys", "privacy", "advanced"]);
    expect(g[0]!.pages.map((p) => p.id)).toEqual(["general", "features", "zzz"]);
    expect(g[1]!.pages.map((p) => p.id)).toEqual(["x-new"]);
  });
  it("groupOf: nhóm không hợp lệ bị bỏ qua", () => {
    expect(groupOf("calendar")).toBe("calendar");
    expect(groupOf("lạ")).toBe("general");
    expect(groupOf("lạ", "media")).toBe("media");
    expect(groupOf("calendar", "bậy" as never)).toBe("calendar");
  });
});

describe("chế độ Nâng cao", () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  it("mặc định tắt, ghi/đọc được, lỗi lưu trữ không làm sập", () => {
    const s = mem();
    expect(readAdvanced(s)).toBe(false);
    writeAdvanced(s, true);
    expect(s.getItem(ADVANCED_KEY)).toBe("1");
    expect(readAdvanced(s)).toBe(true);
    writeAdvanced(s, false);
    expect(readAdvanced(s)).toBe(false);
    const bad = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
    expect(readAdvanced(bad)).toBe(false);
    expect(() => writeAdvanced(bad, true)).not.toThrow();
    expect(readAdvanced(null)).toBe(false);
  });
});

describe("scheme và cỡ chữ", () => {
  it("resolveScheme", () => {
    expect(resolveScheme("light", false)).toBe("light");
    expect(resolveScheme("dark", true)).toBe("dark");
    expect(resolveScheme("system", true)).toBe("light");
    expect(resolveScheme(undefined, false)).toBe("dark");
  });
  it("textScaleOf kẹp 100–200 và đặt cờ rất lớn từ 150%", () => {
    expect(textScaleOf(100)).toEqual({ scale: 1, big: false });
    expect(textScaleOf(200)).toEqual({ scale: 2, big: true });
    expect(textScaleOf(150).big).toBe(true);
    expect(textScaleOf(149).big).toBe(false);
    expect(textScaleOf(500).scale).toBe(2);
    expect(textScaleOf(10).scale).toBe(1);
    expect(textScaleOf("x")).toEqual({ scale: 1, big: false });
    expect(textScaleOf(Number.NaN).scale).toBe(1);
  });
});

describe("chỉ mục tìm kiếm từ cây React", () => {
  const tree = h(Fragment, null,
    h(Group, { title: "Phím tắt" },
      h(Row, { note: true, title: "Mẹo dài dòng" }),
      h(Row, { title: "Bung / thu island", desc: "Mở và đóng island", kw: "toggle|hotkey" }),
      h(Row, { title: "Trạng thái", desc: h("span", null, "Đang ", h("b", null, "chạy")) }),
      false,
    ),
    h(Group, { title: "Hệ thống" },
      h(Row, { title: "Trạng thái" }),
      h(Row, { title: "Cổng", adv: true }),
    ),
  );
  const entries = collectEntries(tree, "hotkeys", { Row, Group });
  it("thu hàng, bỏ hàng ghi chú, nối chữ của mô tả lồng nhau, ghi section", () => {
    expect(entries.map((e) => e.label)).toEqual(["Bung / thu island", "Trạng thái", "Trạng thái", "Cổng"]);
    expect(entries[0]).toMatchObject({ page: "hotkeys", section: "Phím tắt", desc: "Mở và đóng island", keywords: ["toggle", "hotkey"], anchor: "bung-thu-island" });
    expect(entries[1]!.desc).toBe("Đang chạy");
    expect(entries[3]!.advanced).toBe(true);
  });
  it("hàng trùng tên có neo #n riêng, id duy nhất", () => {
    expect(entries[1]!.anchor).toBe("trang-thai");
    expect(entries[2]!.anchor).toBe("trang-thai#2");
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    expect(parseAnchor("trang-thai#2")).toEqual({ sid: "trang-thai", nth: 2 });
    expect(parseAnchor("trang-thai")).toEqual({ sid: "trang-thai", nth: 1 });
  });
  it("tìm không dấu ra đúng hàng; mục nâng cao ẩn khi tắt chế độ Nâng cao", () => {
    expect(searchSettings(entries, "bung thu").hits[0]!.entry.anchor).toBe("bung-thu-island");
    expect(searchSettings(entries, "cong", { advanced: false }).hits).toEqual([]);
    expect(searchSettings(entries, "cong", { advanced: true }).hits).toHaveLength(1);
    expect(searchSettings(entries, "hotkey").hits).toHaveLength(1);
  });
  it("nodeText chịu được null/boolean/số", () => {
    expect(nodeText([null, false, 3, "a", h("i", null, "b")])).toBe("3 a b");
  });
});

describe("mục mức trang và từ khóa từ cfg:sections", () => {
  it("pageEntry mang từ khóa vi+en của trang", () => {
    const e = pageEntry("hotkeys", "Phím tắt", "Phím tắt");
    expect(searchSettings([e], "shortcut").hits).toHaveLength(1);
    expect(searchSettings([e], "ban phim").hits).toHaveLength(1);
  });
  it("sectionKeywords chỉ nhận mục trùng id trang (không tạo kết quả trùng)", () => {
    const m = sectionKeywords([{ id: "calendar", label: "Lịch", keywords: ["ical"] }, { id: "ghost", label: "Ma", keywords: [] }], new Set(["calendar", "advanced"]));
    expect([...m.keys()]).toEqual(["calendar"]);
    expect(m.get("calendar")).toEqual(["Lịch", "ical"]);
    const e = pageEntry("calendar", "Lịch", "Lịch", m.get("calendar"));
    expect(searchSettings([e], "ical").hits).toHaveLength(1);
  });
});

import { applySchemeNow } from "../../src/renderer/settings-model";
describe("applySchemeNow (E2E-02: đổi sáng/tối phản hồi ngay)", () => {
  it("đặt data-scheme lên root không chờ vòng nạp lại", () => {
    const root = { dataset: {} as Record<string, string> };
    applySchemeNow(root, "light", false);
    expect(root.dataset.scheme).toBe("light");
    applySchemeNow(root, "dark", true);
    expect(root.dataset.scheme).toBe("dark");
    applySchemeNow(root, "system", true);
    expect(root.dataset.scheme).toBe("light");
    applySchemeNow(root, "system", false);
    expect(root.dataset.scheme).toBe("dark");
  });
});

import { hotkeyModuleOff } from "../../src/renderer/settings-model";
describe("hotkeyModuleOff (A6-12)", () => {
  it("phím trợ lý/giọng nói/live mờ khi module assistant tắt", () => {
    for (const k of ["assistantHotkey", "voiceHotkey", "liveHotkey"]) {
      expect(hotkeyModuleOff({ assistant: false }, k)).toBe(true);
      expect(hotkeyModuleOff({ assistant: true }, k)).toBe(false);
    }
  });
  it("phím khác và module chưa khai báo không mờ", () => {
    expect(hotkeyModuleOff({ assistant: false }, "hotkey")).toBe(false);
    expect(hotkeyModuleOff({ assistant: false }, "launcherHotkey")).toBe(false);
    expect(hotkeyModuleOff({}, "assistantHotkey")).toBe(false);
  });
});

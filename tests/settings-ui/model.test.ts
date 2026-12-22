import { createElement as h, Fragment } from "react";
import { describe, expect, it } from "vitest";
import { PAGES, PAGE_KEYWORDS, collectEntries, nodeText, pageEntry, parseAnchor, resolveRoute, resolveScheme, sectionKeywords, textScaleOf } from "../../src/renderer/settings-model";
import { Group, Row } from "../../src/renderer/settings-ui";
import { searchSettings } from "../../src/renderer/settings-ui-search";

describe("trang của thanh bên", () => {
  it("đúng 8 trang theo thứ tự; mọi trang có từ khóa", () => {
    expect([...PAGES]).toEqual(["general", "appearance", "features", "notify", "assistant", "hotkeys", "privacy", "about"]);
    for (const id of PAGES) expect(PAGE_KEYWORDS[id]?.length, id).toBeGreaterThan(2);
  });
  it("mọi trang cũ dẫn tới trang mới và một mốc", () => {
    const want: Record<string, string> = { backup: "general", smart: "appearance", profiles: "appearance", tools: "features", ent: "features", controls: "features", calendar: "features", cu: "features", live: "features", inbox: "notify", peeks: "notify", voice: "assistant", agents: "assistant", codex: "assistant", updates: "about", advanced: "about", health: "about", trouble: "about" };
    for (const [old, page] of Object.entries(want)) expect(resolveRoute(`#${old}`)?.page, old).toBe(page);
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
      h(Row, { title: "Cổng" }),
    ),
  );
  const entries = collectEntries(tree, "hotkeys", { Row, Group });
  it("thu hàng, bỏ hàng ghi chú, nối chữ của mô tả lồng nhau, ghi section", () => {
    expect(entries.map((e) => e.label)).toEqual(["Bung / thu island", "Trạng thái", "Trạng thái", "Cổng"]);
    expect(entries[0]).toMatchObject({ page: "hotkeys", section: "Phím tắt", desc: "Mở và đóng island", keywords: ["toggle", "hotkey"], anchor: "bung-thu-island" });
    expect(entries[1]!.desc).toBe("Đang chạy");
  });
  it("hàng trùng tên có neo #n riêng, id duy nhất", () => {
    expect(entries[1]!.anchor).toBe("trang-thai");
    expect(entries[2]!.anchor).toBe("trang-thai#2");
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    expect(parseAnchor("trang-thai#2")).toEqual({ sid: "trang-thai", nth: 2 });
    expect(parseAnchor("trang-thai")).toEqual({ sid: "trang-thai", nth: 1 });
  });
  it("tìm không dấu ra đúng hàng", () => {
    expect(searchSettings(entries, "bung thu").hits[0]!.entry.anchor).toBe("bung-thu-island");
    expect(searchSettings(entries, "cong").hits).toHaveLength(1);
    expect(searchSettings(entries, "hotkey").hits).toHaveLength(1);
  });
  it("hàng trong phần thu gọn mang `open` để kết quả tìm kiếm mở đúng phần", () => {
    const Fold = () => null;
    const e = collectEntries(h(Fold as never, { id: "system", title: "Hiệu năng máy" }, h(Row, { title: "Cảnh báo CPU từ" })), "features", { Row, Group, Fold });
    expect(e[0]).toMatchObject({ open: "system", section: "Hiệu năng máy", page: "features" });
  });
  it("nodeText chịu được null/boolean/số", () => {
    expect(nodeText([null, false, 3, "a", h("i", null, "b")])).toBe("3 a b");
  });
});

describe("mục mức trang và từ khóa từ cfg:sections", () => {
  it("pageEntry mang từ khóa vi+en của trang", () => {
    const e = pageEntry("hotkeys", "Phím tắt");
    expect(searchSettings([e], "shortcut").hits).toHaveLength(1);
    expect(searchSettings([e], "ban phim").hits).toHaveLength(1);
  });
  it("sectionKeywords chỉ nhận mục trùng id trang (không tạo kết quả trùng)", () => {
    const m = sectionKeywords([{ id: "calendar", label: "Lịch", keywords: ["ical"] }, { id: "ghost", label: "Ma", keywords: [] }], new Set(["calendar", "advanced"]));
    expect([...m.keys()]).toEqual(["calendar"]);
    expect(m.get("calendar")).toEqual(["Lịch", "ical"]);
    const e = pageEntry("calendar", "Lịch", m.get("calendar"));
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

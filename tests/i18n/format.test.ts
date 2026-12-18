import { describe, expect, it } from "vitest";
import { formatBytes, formatCurrency, formatDate, formatDateTime, formatList, formatNumber, formatPercent, formatRelative, formatTime, interp, localeOf, plural, pluralCategory, pluralProblems, varsOf } from "../../src/renderer/i18n/format";

describe("plural: số ít/số nhiều theo ngôn ngữ", () => {
  it("tiếng Anh: 1 → one, còn lại other (kể cả 0 và số thập phân)", () => {
    expect(pluralCategory("en", 1)).toBe("one");
    expect(pluralCategory("en", 0)).toBe("other");
    expect(pluralCategory("en", 2)).toBe("other");
    expect(pluralCategory("en", 1.5)).toBe("other");
    expect(plural("en", 1, { one: "1 group", other: "n groups" })).toBe("1 group");
    expect(plural("en", 3, { one: "1 group", other: "3 groups" })).toBe("3 groups");
  });
  it("tiếng Việt: chỉ có other (không phân biệt số ít/nhiều)", () => {
    for (const n of [0, 1, 2, 21, 100]) expect(pluralCategory("vi", n)).toBe("other");
    expect(plural("vi", 1, { one: "SAI", other: "nhóm" })).toBe("nhóm");
  });
  it("thiếu dạng của loại thì dùng other; số không hợp lệ không ném", () => {
    expect(plural("en", 1, { other: "x" })).toBe("x");
    expect(plural("en", Number.NaN, { one: "a", other: "b" })).toBe("b");
    expect(plural("zz", 1, { one: "a", other: "b" })).toBe("a"); // ngôn ngữ lạ rơi về en
  });
});

describe("interp: biến và khối plural kiểu ICU rút gọn", () => {
  it("thay {biến}, giữ nguyên biến thiếu (lộ lỗi thay vì ẩn)", () => {
    expect(interp("Bước {n} trên {total}", { n: 2, total: 5 }, "vi")).toBe("Bước 2 trên 5");
    expect(interp("Chào {name}", {}, "vi")).toBe("Chào {name}");
    expect(interp("không biến", undefined, "vi")).toBe("không biến");
  });
  it("khối plural: chọn nhánh theo số, # = số theo vùng", () => {
    const m = "{n, plural, one {# group} other {# groups}} selected";
    expect(interp(m, { n: 1 }, "en")).toBe("1 group selected");
    expect(interp(m, { n: 2 }, "en")).toBe("2 groups selected");
    expect(interp(m, { n: 1234 }, "en")).toBe("1,234 groups selected");
    expect(interp("{n, plural, other {# nhóm}}", { n: 1 }, "vi")).toBe("1 nhóm");
    expect(interp("{n, plural, other {# nhóm}}", { n: 1234 }, "vi")).toBe("1.234 nhóm");
  });
  it("nhánh =0 ưu tiên hơn loại; hai khối trong một chuỗi; biến lồng trong nhánh", () => {
    const m = "{n, plural, =0 {No items} one {# item} other {# items}}";
    expect(interp(m, { n: 0 }, "en")).toBe("No items");
    expect(interp("{m, plural, one {# feature} other {# features}} · {t, plural, one {# tab} other {# tabs}}", { m: 1, t: 4 }, "en")).toBe("1 feature · 4 tabs");
    expect(interp("{n, plural, one {{who} has # task} other {{who} has # tasks}}", { n: 2, who: "An" }, "en")).toBe("An has 2 tasks");
  });
  it("ngoặc không đóng không ném, không treo", () => {
    expect(interp("a {n, plural, one {x", { n: 1 }, "en")).toBe("a {n, plural, one {x");
    expect(interp("{", { n: 1 })).toBe("{");
  });
  it("khối plural không có nhánh phù hợp và thiếu other: giữ nguyên khối", () => {
    expect(interp("{n, plural, one {x}}", { n: 5 }, "en")).toBe("{n, plural, one {x}}");
  });
});

describe("varsOf / pluralProblems", () => {
  it("liệt kê biến, kể cả trong khối plural và nhánh lồng", () => {
    expect(varsOf("Bước {n} trên {total}: {name}")).toEqual(["n", "name", "total"]);
    expect(varsOf("{n, plural, one {{who} has # task} other {# tasks}}")).toEqual(["n", "who"]);
    expect(varsOf("không biến, dấu ngoặc đơn (x)")).toEqual([]);
  });
  it("báo khối plural thiếu other hoặc ngoặc không cân", () => {
    expect(pluralProblems("{n, plural, one {x} other {y}}")).toEqual([]);
    expect(pluralProblems("{n, plural, one {x}}")).toHaveLength(1);
    expect(pluralProblems("a {n")).toHaveLength(1);
  });
});

describe("định dạng theo vùng qua Intl", () => {
  it("localeOf", () => { expect(localeOf("vi")).toBe("vi-VN"); expect(localeOf("en")).toBe("en-US"); expect(localeOf("xx")).toBe("en-US"); });
  it("số: dấu nhóm/thập phân khác nhau giữa vi và en", () => {
    expect(formatNumber("en", 1234567.5)).toBe("1,234,567.5");
    expect(formatNumber("vi", 1234567.5)).toBe("1.234.567,5");
    expect(formatNumber("en", Number.NaN)).toBe("NaN");
  });
  it("phần trăm, tiền tệ, dung lượng", () => {
    expect(formatPercent("en", 0.256)).toBe("26%");
    expect(formatCurrency("en", 1234.5, "USD")).toBe("$1,234.50");
    expect(formatCurrency("vi", 250000, "VND")).toMatch(/250\.000\s?₫/);
    expect(formatCurrency("en", 5, "khong-phai-ma")).toBe("5 khong-phai-ma");
    expect(formatBytes("en", 1536)).toBe("1.5 KB");
    expect(formatBytes("vi", 1536)).toBe("1,5 KB");
    expect(formatBytes("en", 0)).toBe("0 B");
    expect(formatBytes("en", -1)).toBe("");
  });
  it("ngày giờ: theo múi giờ UTC để không phụ thuộc máy chạy", () => {
    const d = Date.UTC(2026, 11, 16, 14, 30);
    expect(formatDate("en", d, { dateStyle: "medium", timeZone: "UTC" })).toBe("Dec 16, 2026");
    expect(formatDate("vi", d, { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" })).toBe("16/12/2026");
    expect(formatTime("en", d, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })).toBe("14:30");
    expect(formatDateTime("en", d, { dateStyle: "short", timeStyle: "short", timeZone: "UTC" })).toContain("2:30");
    expect(formatDate("en", Number.NaN)).toBe("");
  });
  it("mốc tương đối chọn đơn vị phù hợp, hai ngôn ngữ", () => {
    const now = Date.UTC(2026, 11, 16, 12, 0, 0);
    expect(formatRelative("en", now - 5 * 60_000, now)).toBe("5 minutes ago");
    expect(formatRelative("en", now + 2 * 3600_000, now)).toBe("in 2 hours");
    expect(formatRelative("vi", now - 5 * 60_000, now)).toBe("5 phút trước");
    expect(formatRelative("vi", now + 2 * 3600_000, now)).toMatch(/^(?:sau )?2 giờ nữa$/);
    expect(formatRelative("en", now, now)).toBe("now");
    expect(formatRelative("en", Number.NaN, now)).toBe("");
  });
  it("danh sách", () => {
    expect(formatList("en", ["A", "B", "C"])).toBe("A, B, and C");
    expect(formatList("vi", ["A", "B", "C"])).toMatch(/^A, B,? và C$/);
  });
});

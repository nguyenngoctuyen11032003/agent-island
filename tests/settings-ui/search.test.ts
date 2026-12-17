import { describe, expect, it } from "vitest";
import { foldVi, foldWithMap, searchSettings, shouldFilter, slug, splitHighlight, tokenize, type SearchEntry } from "../../src/renderer/settings-ui-search";

const E = (id: string, label: string, extra: Partial<SearchEntry> = {}): SearchEntry => ({ id, page: "p", label, ...extra });
const join = (ps: Array<{ text: string }>) => ps.map((p) => p.text).join("");

describe("foldVi", () => {
  it("bỏ dấu tiếng Việt và đ", () => {
    expect(foldVi("Phím tắt")).toBe("phim tat");
    expect(foldVi("Đặt lại, ĐỒNG HỒ")).toBe("dat lai, dong ho");
    expect(foldVi("Quyền riêng tư")).toBe("quyen rieng tu");
    expect(foldVi("ươ ữ ặ ẳ ỡ")).toBe("uo u a a o");
  });
  it("giữ nguyên ASCII, hạ chữ thường, chịu được dạng tổ hợp (NFD) và rỗng", () => {
    expect(foldVi("Hotkey 123")).toBe("hotkey 123");
    expect(foldVi("ê")).toBe("e"); // ê dạng tổ hợp
    expect(foldVi("")).toBe("");
  });
  it("foldWithMap: mỗi ký tự đã bỏ dấu trỏ về đúng chỉ số trong chuỗi gốc", () => {
    const { folded, map } = foldWithMap("Phím tắt");
    expect(folded).toBe("phim tat");
    expect(map).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const s = "âb"; // 'a' + dấu mũ + 'b'
    const m = foldWithMap(s);
    expect(m.folded).toBe("ab");
    expect(m.map).toEqual([0, 2]);
  });
  it("tokenize và slug ổn định", () => {
    expect(tokenize("  Phím   TẮT ")).toEqual(["phim", "tat"]);
    expect(tokenize("   ")).toEqual([]);
    expect(slug("Bung / thu island")).toBe("bung-thu-island");
    expect(slug("???")).toBe("x");
  });
});

describe("searchSettings", () => {
  const entries = [
    E("1", "Phím tắt bung/thu", { keywords: ["hotkey", "shortcut"], section: "Phím tắt" }),
    E("2", "Âm báo", { desc: "Phát âm thanh khi có thông báo phím tắt" }),
    E("3", "Cổng máy chủ", { advanced: true, keywords: ["port"] }),
    E("4", "Ngôn ngữ", { keywords: ["language", "tiếng việt"] }),
    E("5", "Tắt máy"),
  ];
  it("không phân biệt dấu và hoa thường", () => {
    expect(searchSettings(entries, "phim tat").hits[0]!.entry.id).toBe("1");
    expect(searchSettings(entries, "PHÍM TẮT").hits[0]!.entry.id).toBe("1");
    expect(searchSettings(entries, "ngon ngu").hits.map((h) => h.entry.id)).toEqual(["4"]);
  });
  it("tìm theo từ khóa tiếng Anh và theo mô tả; nhãn xếp trên mô tả", () => {
    expect(searchSettings(entries, "hotkey").hits.map((h) => h.entry.id)).toEqual(["1"]);
    const r = searchSettings(entries, "phim tat").hits.map((h) => h.entry.id);
    expect(r).toEqual(["1", "2"]);
    expect(searchSettings(entries, "phim tat").hits[1]!.field).toBe("desc");
  });
  it("mọi từ phải khớp (AND), thứ tự từ không quan trọng", () => {
    expect(searchSettings(entries, "tat phim").hits.map((h) => h.entry.id)).toContain("1");
    expect(searchSettings(entries, "phim xyz").hits).toEqual([]);
  });
  it("khớp đầu từ của nhãn điểm cao hơn khớp giữa chuỗi", () => {
    const r = searchSettings([E("a", "Statistics"), E("b", "Tắt máy")], "tat");
    expect(r.hits[0]!.entry.id).toBe("b");
  });
  it("mục nâng cao bị ẩn khi chưa bật Nâng cao nhưng được đếm; bật lên thì hiện", () => {
    const off = searchSettings(entries, "cong", { advanced: false });
    expect(off.hits).toEqual([]);
    expect(off.hiddenAdvanced).toBe(1);
    const on = searchSettings(entries, "cong", { advanced: true });
    expect(on.hits.map((h) => h.entry.id)).toEqual(["3"]);
    expect(on.hiddenAdvanced).toBe(0);
  });
  it("truy vấn rỗng → không kết quả; có giới hạn số kết quả", () => {
    expect(searchSettings(entries, "  ").hits).toEqual([]);
    const many = Array.from({ length: 80 }, (_, i) => E(String(i), `Mục ${i}`));
    expect(searchSettings(many, "muc", { advanced: false, limit: 10 }).hits).toHaveLength(10);
    expect(searchSettings(many, "muc").hits).toHaveLength(50);
  });
});

describe("splitHighlight", () => {
  it("đánh dấu theo chuỗi gốc có dấu dù truy vấn không dấu, ghép lại ra đúng văn bản", () => {
    const text = "Phím tắt bung / thu";
    const ps = splitHighlight(text, "phim tat");
    expect(join(ps)).toBe(text);
    expect(ps.filter((p) => p.hit).map((p) => p.text)).toEqual(["Phím", "tắt"]);
  });
  it("không có truy vấn hoặc không khớp thì một đoạn không đánh dấu", () => {
    expect(splitHighlight("Âm báo", "")).toEqual([{ text: "Âm báo", hit: false }]);
    expect(splitHighlight("Âm báo", "zzz")).toEqual([{ text: "Âm báo", hit: false }]);
    expect(splitHighlight("", "a")).toEqual([{ text: "", hit: false }]);
  });
  it("đ khớp d, nhiều lần xuất hiện đều được đánh dấu", () => {
    const ps = splitHighlight("Đặt lại đồng hồ", "d");
    expect(join(ps)).toBe("Đặt lại đồng hồ");
    expect(ps.filter((p) => p.hit).map((p) => p.text)).toEqual(["Đ", "đ"]);
  });
});

describe("IME", () => {
  it("đang gõ dở (composition) thì không lọc", () => {
    expect(shouldFilter(true)).toBe(false);
    expect(shouldFilter(false)).toBe(true);
  });
});

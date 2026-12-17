import { describe, expect, it } from "vitest";
// @ts-expect-error — module .mjs không có file kiểu; vitest nạp trực tiếp.
import { countColors, countSymbols, EMOJI_RE, iconNoticeSection, ratchetViolations, stripComments, totalOf } from "../../scripts/visual/gates-lib.mjs";

describe("stripComments", () => {
  it("bỏ chú thích dòng và khối, giữ nguyên số dòng", () => {
    const src = "a // →\nb /* ✓\n✓ */ c\nd";
    const out = stripComments(src, "code");
    expect(out.split("\n").length).toBe(4);
    expect(out).not.toMatch(/[→✓]/);
    expect(out).toContain("a ");
    expect(out).toContain(" c");
  });

  it("không coi // trong chuỗi hoặc URL là chú thích", () => {
    expect(stripComments('const u = "http://x.y/#fff"; // bỏ', "code")).toContain("http://x.y/#fff");
    expect(stripComments("const t = `a // b ✓`;", "code")).toContain("✓");
    expect(stripComments("fetch(http://x)", "code")).toContain("http://x");
  });

  it("CSS chỉ có chú thích khối; // không phải chú thích", () => {
    expect(stripComments("a { color: red } /* #fff */\nb { background: url(//x) }", "css")).toContain("url(//x)");
    expect(stripComments("/* #fff */ a {}", "css")).not.toContain("#fff");
  });

  it("chuỗi thường không kẹt qua dòng khi gặp dấu nháy lạ (vd. regex)", () => {
    const src = "const r = /[\"']/;\nconst x = '✓';";
    expect(stripComments(src, "code")).toContain("✓");
  });
});

describe("countSymbols", () => {
  it("đếm từng ký tự trong khối bị cấm, bỏ qua chú thích", () => {
    expect(countSymbols("<b>→ ✓ ✓</b> // ⚠", "a.tsx")).toEqual({ "→": 1, "✓": 2 });
  });
  it("không tính ký tự ngoại lệ hay chữ tiếng Việt", () => {
    expect(countSymbols("Đang kiểm tra… 1920×1080 · ‹ ›", "a.tsx")).toEqual({});
  });
  it("CSS content: \"…\" cũng bị bắt", () => {
    expect(countSymbols('a::after { content: "⌄"; }', "a.css")).toEqual({ "⌄": 1 });
  });
  it("emoji bị bắt bởi EMOJI_RE (U+1F000+ và U+FE0F), ký hiệu cũ thì không", () => {
    const re = new RegExp(EMOJI_RE.source, "u");
    expect(re.test("ok 🎉")).toBe(true);
    expect(re.test("⚠\uFE0F")).toBe(true);
    expect(re.test("→ ✓ ⚠")).toBe(false);
  });
});

describe("countColors", () => {
  it("đếm #hex 3/4/6/8 chữ số, rgb(, rgba(, hsl(, hsla(", () => {
    const css = "a{color:#fff;b:#ffff;c:#ffffff;d:#ffffffff;e:rgb(1,2,3);f:rgba(0,0,0,.5);g:hsl(0 0% 0%);h:hsla(0,0%,0%,.1)}";
    expect(countColors(css, "a.css")).toBe(8);
  });
  it("không đếm var(--x), neo #general, độ dài hex lạ, chú thích", () => {
    expect(countColors("a{color:var(--ai-fg)} /* #fff */", "a.css")).toBe(0);
    expect(countColors('<a href="#general" /> <b x="#12345" />', "a.tsx")).toBe(0);
  });
  it("đếm màu trong style nội tuyến của TSX", () => {
    expect(countColors('<div style={{ color: "#ff0000", background: `rgba(0,0,0,.2)` }} />', "a.tsx")).toBe(2);
  });
});

describe("ratchetViolations (chỉ được giảm)", () => {
  it("bằng hoặc giảm thì không vi phạm", () => {
    expect(ratchetViolations({ "a.css": 3 }, { "a.css": 3 })).toEqual([]);
    expect(ratchetViolations({ "a.css": 2 }, { "a.css": 3 })).toEqual([]);
    expect(ratchetViolations({}, { "a.css": 3 })).toEqual([]);
  });
  it("tăng hoặc file mới đều vi phạm", () => {
    expect(ratchetViolations({ "a.css": 4 }, { "a.css": 3 })).toHaveLength(1);
    expect(ratchetViolations({ "b.css": 1 }, { "a.css": 3 })).toEqual([{ file: "b.css", base: 0, cur: 1, detail: 1 }]);
  });
  it("với ký tự: theo từng ký tự", () => {
    expect(ratchetViolations({ "a.tsx": { "→": 1 } }, { "a.tsx": { "→": 1 } })).toEqual([]);
    const bad = ratchetViolations({ "a.tsx": { "→": 1, "✓": 1 } }, { "a.tsx": { "→": 2 } });
    expect(bad).toHaveLength(1);
    expect(bad[0].ch).toBe("✓");
  });
  it("totalOf cộng cả dạng số lẫn dạng đối tượng", () => {
    expect(totalOf({ a: 2, b: 3 })).toBe(5);
    expect(totalOf({ a: { "→": 2, "✓": 1 }, b: { "⚠": 4 } })).toBe(7);
  });
});

describe("iconNoticeSection", () => {
  it("lấy mục có tiêu đề chứa icon tới tiêu đề kế", () => {
    const md = "# A\n\n## Bộ icon\nTự thiết kế.\n\n## Khác\nx\n";
    expect(iconNoticeSection(md)).toContain("Tự thiết kế");
    expect(iconNoticeSection(md)).not.toContain("Khác");
  });
  it("không có mục thì null", () => {
    expect(iconNoticeSection("# A\n## B\n")).toBeNull();
  });
});

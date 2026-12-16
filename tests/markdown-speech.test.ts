import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, safeHref } from "../src/core/markdown";
import { plainForSpeech, SentenceChunker } from "../src/core/speech";

describe("markdown", () => {
  it("đoạn, tiêu đề, danh sách, trích dẫn, đường kẻ", () => {
    const b = parseMarkdown("# Tiêu đề\n\nĐoạn một\ntiếp dòng.\n\n- a\n- b\n\n1. x\n2. y\n\n> trích\n\n---");
    expect(b.map((x) => x.t)).toEqual(["h", "p", "ul", "ol", "quote", "hr"]);
    expect(b[1]).toMatchObject({ t: "p", c: [{ t: "text", v: "Đoạn một tiếp dòng." }] });
    expect((b[2] as { items: unknown[] }).items).toHaveLength(2);
  });
  it("khối mã: giữ nguyên nội dung, ngôn ngữ, và chịu được khối chưa đóng khi đang stream", () => {
    const b = parseMarkdown("```ts\nconst a = 1;\n\n**không in đậm**\n```\nsau");
    expect(b[0]).toEqual({ t: "code", lang: "ts", v: "const a = 1;\n\n**không in đậm**", open: false });
    expect(b[1]!.t).toBe("p");
    expect(parseMarkdown("```py\nprint(1)")[0]).toMatchObject({ t: "code", open: true, v: "print(1)" });
  });
  it("in đậm, nghiêng, mã, liên kết; snake_case không bị nghiêng; ký tự thoát", () => {
    expect(parseInline("a **b** *c* `d`")).toEqual([{ t: "text", v: "a " }, { t: "bold", c: [{ t: "text", v: "b" }] }, { t: "text", v: " " }, { t: "italic", c: [{ t: "text", v: "c" }] }, { t: "text", v: " " }, { t: "code", v: "d" }]);
    expect(parseInline("my_var_name")).toEqual([{ t: "text", v: "my_var_name" }]);
    expect(parseInline("2 * 3 * 4")).toEqual([{ t: "text", v: "2 * 3 * 4" }]);
    expect(parseInline("\\*không\\*")).toEqual([{ t: "text", v: "*không*" }]);
    expect(parseInline("**chưa đóng")).toEqual([{ t: "text", v: "**chưa đóng" }]);
  });
  it("chỉ cho liên kết http(s)/mailto — mọi scheme nguy hiểm thành văn bản", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("file:///C:/x")).toBeNull();
    expect(safeHref("data:text/html,x")).toBeNull();
    expect(safeHref("HTTPS://x.io")).toBe("HTTPS://x.io");
    expect(parseInline("[bấm](javascript:alert(1))")).toEqual([{ t: "text", v: "bấm" }]);
    expect(parseInline("[ok](https://x.io/a)")).toEqual([{ t: "link", href: "https://x.io/a", c: [{ t: "text", v: "ok" }] }]);
    expect(parseInline("xem https://x.io/a.")).toEqual([{ t: "text", v: "xem " }, { t: "link", href: "https://x.io/a", c: [{ t: "text", v: "https://x.io/a" }] }, { t: "text", v: "." }]);
  });
  it("HTML thô được giữ là văn bản (renderer không bao giờ dùng innerHTML)", () => {
    expect(parseInline("<img src=x onerror=alert(1)>")).toEqual([{ t: "text", v: "<img src=x onerror=alert(1)>" }]);
  });
  it("không treo/đệ quy vô hạn với dữ liệu xấu", () => {
    const evil = "*".repeat(5000) + "_".repeat(5000) + "[".repeat(3000) + "`".repeat(2000);
    const t0 = Date.now();
    parseMarkdown(evil);
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});

describe("speech", () => {
  it("bỏ markdown, mã, URL, khối hành động", () => {
    expect(plainForSpeech("## Chào\n**Đậm** và `mã` xem [link](https://a.b)\n- một\n- hai")).toBe("Chào. Đậm và mã xem link. một. hai");
    expect(plainForSpeech("xong ```island-action\n{\"type\":\"timer\"}\n``` ok")).toBe("xong ok");
    expect(plainForSpeech("```js\nlet a\n``` rồi")).toContain("đoạn mã");
    expect(plainForSpeech("vào https://example.com/x?y=1 nhé")).toBe("vào liên kết nhé");
  });
  it("tách câu khi đang stream, gộp câu ngắn, không cắt số thập phân", () => {
    const c = new SentenceChunker(20);
    const out: string[] = [];
    for (const d of ["Xin chào bạn, hôm nay ", "trời đẹp. Nhiệt độ ", "là 3.5 độ nhé! Ok. ", "Còn phần cuối"]) out.push(...c.push(d));
    out.push(...c.flush());
    expect(out).toEqual(["Xin chào bạn, hôm nay trời đẹp.", "Nhiệt độ là 3.5 độ nhé!", "Ok. Còn phần cuối"]);
  });
  it("flush rỗng khi không còn gì", () => { expect(new SentenceChunker().flush()).toEqual([]); });
});

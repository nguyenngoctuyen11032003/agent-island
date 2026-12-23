import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, type Block, type Inline } from "../src/core/markdown";
import { plainForSpeech, SentenceChunker } from "../src/core/speech";
import { prepareForSpeech } from "../src/core/tts-normalize-vi";

/** Những dạng câu trả lời mô hình hay viết: cấu trúc phải còn nguyên trong khung chat và nghe đúng nghĩa khi đọc to. */
const flat = (c: Inline[]): string => c.map((n) => (n.t === "br" ? "\n" : "v" in n ? n.v : flat(n.c))).join("");
const shape = (b: Block): string => (b.t === "ul" || b.t === "ol" ? `${b.t}${b.start ? `@${b.start}` : ""}[${b.items.map(flat).join("|")}]` : b.t === "code" ? `code:${b.lang}[${b.v}]` : b.t === "p" ? `p[${flat(b.c)}]` : b.t);

describe("markdown từ mô hình", () => {
  it("khối mã nằm trong mục danh sách: vẫn là khối mã, các bước sau giữ đúng số", () => {
    const src = "1. Mở terminal:\n   ```bash\n   npm i\n     --save\n   ```\n2. Chạy:\n    ```\n    npm start\n    ```\n3. Xong";
    expect(parseMarkdown(src).map(shape)).toEqual(["ol[Mở terminal:]", "code:bash[npm i\n  --save]", "ol@2[Chạy:]", "code:[npm start]", "ol@3[Xong]"]);
    expect(parseMarkdown("- a\n   ```js\n   x").map(shape)).toEqual(["ul[a]", "code:js[x]"]); // đang stream dở
  });
  it("ví dụ markdown có khối mã lồng thụt sâu: chỉ hàng rào của khối ngoài mới đóng khối ngoài", () => {
    expect(parseMarkdown("```md\n- a\n    ```js\n    x\n    ```\n- b\n```\nsau").map(shape)).toEqual(["code:md[- a\n    ```js\n    x\n    ```\n- b]", "p[sau]"]);
  });
  it("mục con thụt sâu không bị dính vào mục trước", () => {
    expect(parseMarkdown("- a\n    - b\n        - c\n- d").map(shape)).toEqual(["ul[a|b|c|d]"]);
  });
  it("xuống dòng cứng, thơ và địa chỉ nhiều dòng ngắn giữ nguyên dòng", () => {
    expect(parseMarkdown("Dòng một  \nDòng hai").map(shape)).toEqual(["p[Dòng một\nDòng hai]"]);
    expect(parseMarkdown("Trăng lên đỉnh núi\nGió hát ven sông\nThuyền ai lặng lẽ\nChở cả mùa đông").map(shape)).toEqual(["p[Trăng lên đỉnh núi\nGió hát ven sông\nThuyền ai lặng lẽ\nChở cả mùa đông]"]);
    expect(parseMarkdown("• a\n• b").map(shape)).toEqual(["ul[a|b]"]);
  });
  it("phép nhân không bị nuốt dấu; ***đậm nghiêng*** không để lại dấu sao; <br> trong ô bảng", () => {
    expect(flat(parseInline("5*3*2 = 30"))).toBe("5*3*2 = 30");
    expect(flat(parseInline("đây là ***quan trọng*** nhé"))).toBe("đây là quan trọng nhé");
    const t = parseMarkdown("| a | b |\n|---|---|\n| 1<br>2 | x |")[0] as Extract<Block, { t: "table" }>;
    expect(flat(t.rows[0]![0]!)).toBe("1\n2");
  });
});

describe("đọc to đúng nghĩa", () => {
  const say = (s: string) => prepareForSpeech(plainForSpeech(s), "vi");
  it("so sánh, nhân, C#, #3 không bị mất chữ", () => {
    expect(say("Nếu 5 > 3 thì đúng")).toBe("Nếu năm lớn hơn ba thì đúng.");
    expect(say("5*3 = 15, 2 * 4 = 8")).toMatch(/năm nhân ba bằng mười lăm, hai nhân bốn bằng tám/);
    expect(say("Học C# nhé")).toMatch(/xi sắc/);
    expect(say("chọn mục #3")).toMatch(/số ba/);
  });
  it("bảng, đường kẻ, ô đánh dấu, <br> không đọc ra ký hiệu", () => {
    expect(plainForSpeech("| A | B |\n|---|:-:|\n| 1 | 2 |")).toBe("A B. 1 2");
    expect(plainForSpeech("Phần một\n\n---\n\nPhần hai")).toBe("Phần một. Phần hai");
    expect(plainForSpeech("- [ ] mua sữa\n- [x] trả bài")).toBe("mua sữa. trả bài");
    expect(plainForSpeech("Ô một<br>Ô hai")).toBe("Ô một. Ô hai");
    expect(plainForSpeech("> trích\n>> trích lồng")).toBe("trích. trích lồng");
  });
  it("không ngắt câu sau chữ viết tắt", () => {
    const run = (s: string) => { const c = new SentenceChunker(24, 120, 8), out: string[] = []; for (const w of s.split(/(?<= )/)) out.push(...c.push(w)); return [...out, ...c.flush()]; };
    expect(run("Bạn ở TP. Hồ Chí Minh đúng không? Gặp GS. Nguyễn Văn A lúc 3 giờ chiều nay nhé.")).toEqual(["Bạn ở TP. Hồ Chí Minh đúng không?", "Gặp GS. Nguyễn Văn A lúc 3 giờ chiều nay nhé."]);
  });
});

import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseMarkdown, splitRow } from "../../src/core/markdown";
import { Markdown } from "../../src/renderer/Markdown";

// vitest.config (file chung) không bật JSX "automatic": JSX biên dịch thành React.createElement nên cần React toàn cục.
(globalThis as { React?: typeof React }).React = React;
const html = (text: string) => renderToStaticMarkup(createElement(Markdown, { text, copyLabel: "Copy", copiedLabel: "Copied" }));

describe("markdown: bảng + tiêu đề", () => {
  it("bảng GFM với căn lề, ô thiếu, | thoát và | trong `mã`", () => {
    const b = parseMarkdown("| A | B | C |\n|:--|:-:|--:|\n| 1 | `x|y` | a \\| b |\n| 2 |\n\nsau");
    expect(b[0]).toMatchObject({ t: "table", align: ["left", "center", "right"] });
    const t = b[0] as Extract<ReturnType<typeof parseMarkdown>[number], { t: "table" }>;
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0]![1]).toEqual([{ t: "code", v: "x|y" }]);
    expect(t.rows[0]![2]).toEqual([{ t: "text", v: "a | b" }]);
    expect(t.rows[1]![1]).toEqual([]);
    expect(b[1]!.t).toBe("p");
  });
  it("không nhầm đường kẻ / dòng có | thường thành bảng", () => {
    expect(parseMarkdown("a | b\n---").map((x) => x.t)).not.toContain("table");
    expect(parseMarkdown("x | y z").map((x) => x.t)).toEqual(["p"]);
  });
  it("tiêu đề tới h6 → thẻ h3..h6", () => {
    expect(parseMarkdown("#### bốn")[0]).toMatchObject({ t: "h", level: 4 });
    expect(html("# một\n\n###### sáu")).toMatch(/<h3>.*<\/h3><h6>.*<\/h6>/);
  });
  it("splitRow", () => { expect(splitRow("|a|b|")).toEqual(["a", "b"]); expect(splitRow("a|b")).toEqual(["a", "b"]); });
});

describe("markdown: XSS", () => {
  const PAYLOADS = [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    "<a href=\"javascript:alert(1)\">x</a>",
    "<iframe src=\"https://evil\"></iframe>",
    "<svg onload=alert(1)>",
    "\"><style>*{display:none}</style>",
  ];
  it("thẻ HTML thô trong đoạn / tiêu đề / bảng / code / trích dẫn chỉ là chữ", () => {
    for (const p of PAYLOADS) {
      for (const doc of [p, `# ${p}`, `| h |\n|---|\n| ${p.replace(/\|/g, "")} |`, "```html\n" + p + "\n```", `> ${p}`, `- ${p}`, `**${p}**`, `\`${p}\``]) {
        const out = html(doc);
        expect(out).not.toMatch(/<(script|img|iframe|svg|style)\b/i);
        // Không thẻ thật nào mang thuộc tính on*/href nguy hiểm (chữ đã escape thì vô hại).
        expect(out).not.toMatch(/<[^>]*\son\w+=/i);
        expect(out).not.toMatch(/<[^>]*(href|src)="?\s*javascript:/i);
      }
    }
  });
  it("liên kết nguy hiểm thành chữ; liên kết http(s) giữ, có rel", () => {
    for (const u of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<b>x</b>", "file:///C:/Windows", "vbscript:x", " javascript:x", "ms-settings:privacy"]) {
      const out = html(`[bấm](${u})`);
      expect(out).not.toMatch(/<a\b/);
    }
    expect(html("[ok](https://example.com/a?b=1)")).toMatch(/<a href="https:\/\/example.com\/a\?b=1"[^>]*rel="noreferrer noopener"/);
  });
  it("mailto không thành thẻ <a> (chỉ http(s) mở qua chat:link)", () => {
    expect(html("[m](mailto:a@b.c)")).not.toMatch(/<a\b/);
  });
  it("khối code được tô màu bằng <span>, nội dung giữ nguyên & được escape", () => {
    const out = html("```ts\nconst a = \"<b>\";\n```");
    expect(out).toContain('<span class="tk-kw">const</span>');
    expect(out).toContain("&lt;b&gt;");
  });
});

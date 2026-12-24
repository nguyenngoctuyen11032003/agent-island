// Rê chuột/tập trung vào hàng phiên không được đổi bố cục (dòng 2, 3 rút gọn lại ngay dưới con trỏ). Phần chữ nằm dưới cụm nút được che bằng mask.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoardRow } from "../../src/renderer/agents/board/BoardView";

const css = readFileSync(join(__dirname, "..", "..", "src/renderer/styles/board.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const hover = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! })).filter((r) => /\.ab-row[^,]*(:hover|:focus-within)/.test(r.sel));

describe("board.css: rê vào hàng không xô chữ", () => {
  it("không quy tắc rê/tập trung nào của hàng đổi kích thước, lề hay cách xếp", () => {
    expect(hover.length).toBeGreaterThan(0);
    for (const r of hover) expect(r.body, r.sel).not.toMatch(/(^|[;{\s])(width|min-width|max-width|height|margin[\w-]*|padding[\w-]*|display|flex[\w-]*|position|left|right|gap)\s*:/);
  });
  it("chữ dưới cụm nút bị che đúng bề rộng của cụm", () => {
    const mask = hover.find((r) => r.body.includes("mask-image"))!;
    expect(mask.sel).toContain(":is(.ab-l1, .ab-l2, .ab-l3)");
    expect(mask.sel).toContain(":focus-within");
    expect(mask.body).toContain("--ab-cover: calc(var(--ab-more-w) - var(--ab-on-w))");
    expect(mask.body).toContain("transparent var(--ab-cover)");
  });
  it("đang đổi tên: hàng được đánh dấu để không che ô nhập và cất cụm nút", () => {
    const it0 = { sessionId: "s1", name: "du-an-mau", status: "running", helpers: 0, identity: { agent: "claude", place: "terminal", product: "Claude Code" } } as never;
    const row = (defaultEditing: boolean) => renderToStaticMarkup(h(BoardRow, { it: it0, now: 0, bt: ((k: string) => k) as never, te: ((k: string) => k) as never, lang: "vi", pinned: false, renamed: false, actions: {} as never, defaultEditing }));
    expect(row(true)).toContain("ab-editing");
    expect(row(false)).not.toContain("ab-editing");
    expect(css).toContain(".ab-row:not(.ab-editing)");
    expect(css).toContain(".ab-row.ab-editing .ab-more { visibility: hidden; }");
  });
});

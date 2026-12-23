import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PAGES, pageOfTab } from "../../src/renderer/settings-model";
import { SETTINGS_TABS } from "../../src/renderer/settings-tabs";
import { Fold, Group, Ok, Row, RowTitleReset, Toggle } from "../../src/renderer/settings-ui";

const R = join(__dirname, "..", "..", "src", "renderer");
const read = (f: string) => readFileSync(join(R, f), "utf8");
const css = read("settings.css");
const MINE = ["Settings.tsx", "settings-ui.tsx", "settings-chrome.tsx", "TabsEditor.tsx", "ThemePicker.tsx", ...readdirSync(join(R, "settings-tabs")).filter((f) => f.endsWith(".tsx")).map((f) => `settings-tabs/${f}`)];

describe("settings.css dùng token", () => {
  it("màu viết cứng CHỈ nằm ở khối hằng số minh họa (--st-*), mọi nơi khác dùng var(--ai-*)", () => {
    const bad: string[] = [];
    css.split("\n").forEach((line, i) => {
      if (/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(line) && !/^\s+--st-/.test(line) && !/-webkit-mask:/.test(line)) bad.push(`${i + 1}: ${line.trim().slice(0, 80)}`);
    });
    expect(bad).toEqual([]);
  });
  it("có scheme sáng/tối qua token, cỡ chữ 200%, tương phản cao, giảm chuyển động, vùng bấm 44px", () => {
    expect(css).toMatch(/--ai-text-scale/);
    expect(css).toMatch(/html\[data-text-big\]/);
    expect(css).toMatch(/@media \(forced-colors: active\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/\.sx-box \{[^}]*min-height: var\(--ai-hit\)/);
    expect(css).toMatch(/:focus-visible/);
  });
  it("không transition: all, không animate thuộc tính nặng, không chữ gradient", () => {
    expect(css).not.toMatch(/transition:\s*all/);
    expect(css).not.toMatch(/background-clip:\s*text/);
    expect(css).not.toMatch(/animation:[^;]*(width|height|top|left)\b/);
  });
  it("giữ các lớp mà vùng khác còn dùng (tab tính năng)", () => {
    for (const c of [".srow", ".sc", ".sd", ".st", ".tg", ".seg", ".ok", ".err", ".muted", ".inline", ".kbd", ".badge", ".srcs", ".spin", ".eb", ".chips", ".prog", ".hk-box", ".tabs-editor", ".mictest", ".themes", ".app-ic"]) expect(css, c).toContain(c);
  });
});

describe("mã nguồn Cài đặt: không ký tự đặc biệt làm icon, nút icon có aria-label", () => {
  it("không có emoji/mũi tên/dấu tích làm icon trong chuỗi giao diện", () => {
    const re = /[\u2713\u2714\u2715\u2716\u2191\u2193\u2190\u2192\u26A0\u23EF\u23ED\u23EE\u2B50\u{1F300}-\u{1FAFF}]/u;
    for (const f of MINE) {
      const lines = read(f).split("\n");
      lines.forEach((l, i) => { if (!/^\s*(\/\/|\*|\/\*)/.test(l)) expect(l, `${f}:${i + 1}`).not.toMatch(re); });
    }
  });
  it("mọi <button> chỉ chứa icon đều có aria-label", () => {
    const miss: string[] = [];
    for (const f of MINE) {
      for (const m of read(f).matchAll(/<button\b([^>]*)>\s*(<Icon\b[^>]*\/>|<svg\b[\s\S]*?<\/svg>)\s*<\/button>/g)) if (!/aria-label=/.test(m[1]!)) miss.push(`${f}: ${m[0].slice(0, 80)}`);
    }
    expect(miss).toEqual([]);
  });
});

describe("trang và tab", () => {
  it("mọi tab tính năng được vẽ ở một trang có thật", () => {
    for (const t of SETTINGS_TABS) expect([...PAGES], `tab "${t.id}"`).toContain(pageOfTab(t.id));
  });
  it("Settings.tsx vẽ đúng 8 trang và gọi đủ mọi tab đăng ký", () => {
    const src = read("Settings.tsx");
    for (const id of PAGES) expect(src, id).toMatch(new RegExp(`\\n  ${id}: \\{ icon:`));
    for (const t of SETTINGS_TABS) expect(src, t.id).toContain(`"${t.id}"`);
  });
});

describe("thành phần dùng chung", () => {
  it("Row hiện dòng mặc định khi được truyền, có data-sid để nhảy tới", () => {
    const html = renderToStaticMarkup(h(Row, { title: "Cổng kết nối", desc: "Mô tả", def: "Mặc định: 47631" }));
    expect(html).toContain('class="sdef"');
    expect(html).toContain("Mặc định: 47631");
    expect(html).toContain('data-sid="cong-ket-noi"');
    expect(renderToStaticMarkup(h(Row, { title: "Cổng", def: "" }))).not.toContain("sdef");
  });
  it("Fold chỉ gắn nội dung khi mở (không thăm dò gì lúc đang đóng)", () => {
    const fold = (open: boolean) => renderToStaticMarkup(h(Fold, { id: "health", title: "Sức khỏe", open, onToggle: () => undefined }, h("i", { id: "trong" })));
    expect(fold(false)).not.toContain("trong");
    expect(fold(false)).toContain('aria-expanded="false"');
    expect(fold(true)).toContain("trong");
  });
  it("hàng ghi chú không có data-sid/tabindex (không phải cài đặt)", () => {
    const html = renderToStaticMarkup(h(Row, { title: "Mẹo", note: true }));
    expect(html).not.toContain("data-sid");
    expect(html).not.toContain("tabindex");
  });
  it("Row vẫn gọi được như hàm thường (test của vùng khác đọc cây phần tử không có dispatcher hook)", () => {
    expect(() => (Row as unknown as (p: object) => unknown)({ title: "x" })).not.toThrow();
  });
  it("Ok dùng icon vẽ, không ký tự dấu tích", () => {
    const html = renderToStaticMarkup(h(Ok, null, "Đã cài"));
    expect(html).toContain("<svg");
    expect(html).not.toMatch(/[\u2713\u2714]/);
  });
  it("RowTitleReset cho công tắc lồng dùng nhãn riêng thay vì tên hàng cha", () => {
    const inRow = renderToStaticMarkup(h(Row, { title: "Tab trên island", stack: true }, h(Toggle, { on: true, onChange: () => undefined, label: "Hiện Hỏi" })));
    expect(inRow).toContain('aria-label="Tab trên island"');
    const reset = renderToStaticMarkup(h(Row, { title: "Tab trên island", stack: true }, h(RowTitleReset, null, h(Toggle, { on: true, onChange: () => undefined, label: "Hiện Hỏi" }))));
    expect(reset).toContain('aria-label="Hiện Hỏi"');
  });
  it("Group vẫn có tiêu đề h3 và khung card-box", () => {
    const html = renderToStaticMarkup(h(Group, { title: "Tiêu đề" }, h("i")));
    expect(html).toContain("<h3>Tiêu đề</h3>");
    expect(html).toContain("card-box");
  });
});

describe("cỡ chữ 100–200 % phải tới mọi chữ trong trang Cài đặt", () => {
  it("thẻ Cử chỉ, Vùng nóng, Điều khiển bằng bàn phím và ghi chú Lời nhắc nhân --ai-text-scale", () => {
    const css = (f: string) => readFileSync(join(__dirname, "..", "..", "src", "renderer", "styles", f), "utf8");
    const rule = (src: string, sel: string) => src.split("\n").find((l) => l.startsWith(`${sel} {`)) ?? "";
    for (const c of ["inp-h", "inp-note", "inp-row-title", "inp-row-desc", "inp-warn"]) expect(rule(css("input.css"), `.${c}`), c).toMatch(/font-size: calc\([^;]*--ai-text-scale/);
    expect(rule(css("remind.css"), ".rmd-settings-note")).toMatch(/font-size: calc\([^;]*--ai-text-scale/);
  });
});

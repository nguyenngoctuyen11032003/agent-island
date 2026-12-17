import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import dict, { makeTi } from "../../src/renderer/input/i18n";
import { HOTZONE_LIMITS, gesturePatch, hotzonePatch, readInputPrefs } from "../../src/renderer/input/model";
import { insideScroller, scrollsInside, type ScrollNode } from "../../src/renderer/input/scroll-guard";

describe("readInputPrefs", () => {
  it("không có phần ui → mặc định của UiSettings", () => {
    expect(readInputPrefs(undefined)).toEqual({ gestures: { touchpad: true, wheelVolume: true, touch: true }, hotzone: { widthPx: 320, heightPx: 6, delayMs: 120 }, focusHotkey: "" });
  });
  it("giá trị hỏng/ngoài giới hạn được kẹp hoặc về mặc định", () => {
    const p = readInputPrefs({ ui: { gestures: { touchpad: "yes", touch: false }, hotzone: { widthPx: 99999, heightPx: -4, delayMs: NaN }, focusHotkey: "J" } });
    expect(p.gestures).toEqual({ touchpad: true, wheelVolume: true, touch: false });
    expect(p.hotzone).toEqual({ widthPx: HOTZONE_LIMITS.widthPx.max, heightPx: HOTZONE_LIMITS.heightPx.min, delayMs: 120 });
    expect(p.focusHotkey).toBe("");
  });
  it("phím tắt hợp lệ được giữ", () => {
    expect(readInputPrefs({ ui: { focusHotkey: "CommandOrControl+Alt+J" } }).focusHotkey).toBe("CommandOrControl+Alt+J");
  });
  it("bản vá luôn gửi cả nhóm để main (vá nông) không làm mất khóa anh em", () => {
    const cur = readInputPrefs(undefined);
    expect(gesturePatch(cur, "touch", false)).toEqual({ gestures: { touchpad: true, wheelVolume: true, touch: false } });
    expect(hotzonePatch(cur, "widthPx", 5000)).toEqual({ hotzone: { widthPx: 800, heightPx: 6, delayMs: 120 } });
    expect(hotzonePatch(cur, "delayMs", Number.NaN).hotzone.delayMs).toBe(120);
  });
});

const node = (o: Partial<ScrollNode> & { parent?: ScrollNode | null } = {}): ScrollNode => ({ parentElement: o.parent ?? null, scrollTop: 0, scrollLeft: 0, scrollHeight: 100, clientHeight: 100, scrollWidth: 100, clientWidth: 100, ...o });
const AUTO = () => ({ x: "visible", y: "auto" });

describe("scroll-guard", () => {
  const root = node();
  it("vùng cuộn dọc còn cuộn được theo hướng wheel thì thuộc về nó", () => {
    const list = node({ parent: root, scrollHeight: 500, clientHeight: 100, scrollTop: 50 });
    expect(scrollsInside(list, root, 0, 40, AUTO)).toBe(true); // xuống
    expect(scrollsInside(list, root, 0, -40, AUTO)).toBe(true); // lên (còn 50 px phía trên)
  });
  it("đã ở đầu/cuối thì không còn tính (nhưng cả đợt vẫn do hook chặn tới khi im)", () => {
    const top = node({ parent: root, scrollHeight: 500, clientHeight: 100, scrollTop: 0 });
    expect(scrollsInside(top, root, 0, -40, AUTO)).toBe(false);
    const bottom = node({ parent: root, scrollHeight: 500, clientHeight: 100, scrollTop: 400 });
    expect(scrollsInside(bottom, root, 0, 40, AUTO)).toBe(false);
  });
  it("overflow hidden/visible hoặc không có gì để cuộn thì không tính", () => {
    const hidden = node({ parent: root, scrollHeight: 500, clientHeight: 100, scrollTop: 50 });
    expect(scrollsInside(hidden, root, 0, 40, () => ({ x: "hidden", y: "hidden" }))).toBe(false);
    expect(scrollsInside(node({ parent: root }), root, 0, 40, AUTO)).toBe(false);
  });
  it("cuộn ngang theo trục x", () => {
    const row = node({ parent: root, scrollWidth: 500, clientWidth: 100, scrollLeft: 10 });
    expect(scrollsInside(row, root, 30, 0, () => ({ x: "auto", y: "visible" }))).toBe(true);
    expect(scrollsInside(row, root, 0, 30, () => ({ x: "auto", y: "visible" }))).toBe(false);
  });
  it("dừng ở gốc: không xét cha của gốc", () => {
    const outer = node({ scrollHeight: 900, clientHeight: 100 });
    const r = node({ parent: outer });
    const child = node({ parent: r });
    expect(scrollsInside(child, r, 0, 40, AUTO)).toBe(false);
  });
  it("insideScroller: chạm vào vùng cuộn được (dù đang ở đầu) thì để nó cuộn", () => {
    const list = node({ parent: root, scrollHeight: 500, clientHeight: 100 });
    expect(insideScroller(list, root, AUTO)).toBe(true);
    expect(insideScroller(node({ parent: root }), root, AUTO)).toBe(false);
  });
});

describe("i18n và CSS của vùng", () => {
  it("vi và en có đúng cùng các khóa, không chuỗi rỗng", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const lang of ["vi", "en"] as const) for (const [k, v] of Object.entries(dict[lang])) expect(v.trim(), `${lang}.${k}`).not.toBe("");
  });
  it("makeTi chèn biến và rơi về tiếng Việt/khóa", () => {
    expect(makeTi("vi")("px", { n: 12 })).toBe("12 px");
    expect(makeTi("en")("keyConflict", { key: "M", action: "Mute" })).toContain("Key M");
    expect(makeTi("en")("nope" as never)).toBe("nope");
  });
  it("input.css: không màu cứng, không px cho khoảng cách/màu, chỉ lớp inp-", () => {
    const css = readFileSync(join(__dirname, "../../src/renderer/styles/input.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
    expect(css).not.toMatch(/(margin|padding|gap)[^;{]*\d+px/);
    const classes = [...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!);
    expect(classes.filter((c) => !c.startsWith("inp-"))).toEqual([]);
  });
  it("mã nguồn renderer của vùng: không emoji/ký tự icon, không màu cứng", () => {
    const dir = join(__dirname, "../../src/renderer/input");
    for (const f of readdirSync(dir)) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src, f).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(src, f).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    }
  });
});

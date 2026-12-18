import { describe, expect, it } from "vitest";
import { forAll, g, envSeed } from "../_pbt";
import { contrastRatio as coreContrast } from "../../../src/core/contrast";
// @ts-expect-error script .mjs không có khai báo kiểu
import { DESCRIBE_FOCUS, KNOWN_ROLES, backdropsFor, collectInPage, collectSource, contrast, diffBaseline, evaluate, evaluateTabs, findingKey, isLargeText, over, parseColor, stats, tabSequence, textContrast } from "../../../scripts/e2e/lib/a11y.mjs";

const SEED = envSeed() ?? 20261218;
const hex = (r: number, gr: number, b: number) => "#" + [r, gr, b].map((v) => v.toString(16).padStart(2, "0")).join("");
const el = (o: Record<string, unknown> = {}) => ({ sel: "div.x", tag: "div", role: "", ariaHidden: false, interactive: false, focusable: false, disabled: false, tabindex: null, rect: [0, 0, 100, 40], aria: {}, id: "", cursor: "auto", name: "", nameSrc: "", ...o });
const raw = (els: unknown[], o: Record<string, unknown> = {}) => ({ url: "x/index.html", title: "Agent Island", lang: "vi", scheme: "dark", vw: 400, vh: 300, dups: [], els, ...o });
const rules = (r: ReturnType<typeof raw>, o?: object) => evaluate(r, o).map((f: { rule: string }) => f.rule);

describe("màu + tương phản (khớp src/core/contrast.ts)", () => {
  it("parseColor: rgb/rgba/color(srgb)/tên", () => {
    expect(parseColor("rgb(10, 20, 30)")).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor("rgba(0, 0, 0, 0.55)")).toEqual({ r: 0, g: 0, b: 0, a: 0.55 });
    expect(parseColor("rgb(10 20 30 / 50%)")).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(parseColor("color(srgb 1 0.5 0 / 0.25)")).toEqual({ r: 255, g: 127.5, b: 0, a: 0.25 });
    expect(parseColor("transparent")!.a).toBe(0);
    for (const bad of ["", "#fff", "var(--x)", "rgb(1,2)"]) expect(parseColor(bad)).toBeNull();
  });
  it("giá trị chuẩn: đen/trắng 21; #767676 trên trắng ≈ 4,54", () => {
    expect(contrast({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 5);
    expect(contrast({ r: 118, g: 118, b: 118 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(4.54, 2);
  });
  it("thuộc tính: cùng kết quả với contrastRatio của lõi ứng dụng cho mọi cặp màu đặc", async () => {
    const c = g.record({ r1: g.int(0, 255), g1: g.int(0, 255), b1: g.int(0, 255), r2: g.int(0, 255), g2: g.int(0, 255), b2: g.int(0, 255) });
    await forAll(c, (v) => {
      const mine = contrast({ r: v.r1, g: v.g1, b: v.b1 }, { r: v.r2, g: v.g2, b: v.b2 });
      const core = coreContrast(hex(v.r1, v.g1, v.b1), hex(v.r2, v.g2, v.b2));
      return Math.abs(mine - core) < 1e-9 && mine >= 1 && mine <= 21.0000001;
    }, { seed: SEED, name: "contrast khớp lõi", runs: 300 });
  });
  it("thuộc tính: đối xứng và over(alpha=1) cho ra màu trên cùng", async () => {
    await forAll(g.record({ a: g.int(0, 255), b: g.int(0, 255) }), (v) => {
      const x = { r: v.a, g: v.a, b: v.a }, y = { r: v.b, g: v.b, b: v.b };
      const o = over({ ...x, a: 1 }, { ...y, a: 1 });
      return Math.abs(contrast(x, y) - contrast(y, x)) < 1e-12 && o.r === v.a;
    }, { seed: SEED, name: "đối xứng" });
  });
  it("nền kính (trong suốt): lấy tỉ lệ TỆ NHẤT trên nền đen/trắng; nền đặc không phụ thuộc nền sau", () => {
    const glass = textContrast({ color: "rgb(255, 255, 255)", layers: ["rgba(0, 0, 0, 0.7)"] })!;
    expect(glass.ratio).toBeLessThan(21); expect(glass.ratio).toBeGreaterThan(4.5);
    const solid = textContrast({ color: "rgb(255, 255, 255)", layers: ["rgb(0, 0, 0)"] })!;
    expect(solid.ratio).toBeCloseTo(21, 5);
  });
  it("chữ mờ (opacity tổ tiên) giảm tương phản; lớp gần chữ nhất thắng lớp xa", () => {
    const full = textContrast({ color: "rgb(255, 255, 255)", layers: ["rgb(0, 0, 0)"], opacity: 1 })!.ratio;
    const dim = textContrast({ color: "rgb(255, 255, 255)", layers: ["rgb(0, 0, 0)"], opacity: 0.4 })!.ratio;
    expect(dim).toBeLessThan(full);
    const near = textContrast({ color: "rgb(255, 255, 255)", layers: ["rgb(255, 255, 255)", "rgb(0, 0, 0)"] })!.ratio;
    expect(near).toBeCloseTo(1, 5);
  });
  it("màu không đọc được ⇒ null (không đoán)", () => { expect(textContrast({ color: "var(--x)", layers: ["rgb(0,0,0)"] })).toBeNull(); expect(textContrast({ color: "rgb(1,1,1)", layers: ["lạ"] })).toBeNull(); });
  it("chữ lớn: ≥ 24px hoặc ≥ 18,66px đậm", () => { expect(isLargeText(24, 400)).toBe(true); expect(isLargeText(19, 700)).toBe(true); expect(isLargeText(19, 400)).toBe(false); expect(isLargeText(14, 700)).toBe(false); });
});

describe("evaluate: luật", () => {
  it("trang sạch ⇒ không phát hiện", () => {
    const r = raw([el({ tag: "button", role: "button", interactive: true, focusable: true, name: "Lưu", nameSrc: "content", rect: [0, 0, 40, 30] })]);
    expect(evaluate(r)).toEqual([]);
  });
  it("nút không tên ⇒ no-name (critical); nút bị vô hiệu không tên không chặn", () => {
    const f = evaluate(raw([el({ tag: "button", role: "button", interactive: true, focusable: true, name: "", rect: [0, 0, 40, 30] })]));
    expect(f).toHaveLength(1); expect(f[0]).toMatchObject({ rule: "no-name", severity: "critical" });
    expect(rules(raw([el({ tag: "button", role: "button", interactive: true, disabled: true, name: "", rect: [0, 0, 40, 30] })]))).not.toContain("no-name");
  });
  it("vai trò sai, id lặp, thiếu lang/title", () => {
    expect(rules(raw([el({ role: "buton" })]))).toContain("bad-role");
    expect(rules(raw([], { dups: [{ id: "a", n: 2 }] }))).toContain("dup-id");
    const f = evaluate(raw([], { lang: "", title: "" }));
    expect(f.map((x: { rule: string }) => x.rule).sort()).toEqual(["no-lang", "no-title"]);
    expect(evaluate(raw([], { lang: "", title: "" }), { checkDocument: false })).toEqual([]);
  });
  it("tab thiếu aria-selected; switch thiếu aria-checked; phần tử HTML gốc thì không đòi", () => {
    expect(rules(raw([el({ role: "tab", interactive: true, focusable: true, name: "A" })]))).toContain("required-aria");
    expect(rules(raw([el({ role: "tab", interactive: true, focusable: true, name: "A", aria: { "aria-selected": "false" } })]))).not.toContain("required-aria");
    expect(rules(raw([el({ tag: "input", role: "checkbox", interactive: true, focusable: true, name: "x", rect: [0, 0, 30, 30] })]))).not.toContain("required-aria");
  });
  it("tham chiếu ARIA trỏ vào hư không ⇒ dangling-ref", () => {
    expect(rules(raw([el({ role: "button", interactive: true, focusable: true, name: "x", refs: { "aria-controls": [true, false] } })]))).toContain("dangling-ref");
  });
  it("tabindex dương, mục tiêu quá nhỏ, ô nhập chỉ có placeholder", () => {
    expect(rules(raw([el({ tabindex: 3 })]))).toContain("positive-tabindex");
    expect(rules(raw([el({ tag: "button", role: "button", interactive: true, focusable: true, name: "x", rect: [0, 0, 10, 10] })]))).toContain("tiny-target");
    expect(rules(raw([el({ tag: "input", role: "textbox", interactive: true, focusable: true, name: "Tìm", nameSrc: "placeholder", rect: [0, 0, 100, 30] })]))).toContain("placeholder-only");
  });
  it("div bấm được (cursor:pointer) nhưng không nhận Tab ⇒ clickable-not-focusable; nhãn <label> thì miễn", () => {
    expect(rules(raw([el({ cursor: "pointer" })]))).toContain("clickable-not-focusable");
    expect(rules(raw([el({ cursor: "pointer", tag: "label" })]))).not.toContain("clickable-not-focusable");
    expect(rules(raw([el({ cursor: "pointer", interactive: true, focusable: true, role: "button", name: "x", rect: [0, 0, 40, 40] })]))).not.toContain("clickable-not-focusable");
  });
  it("vùng aria-hidden bị bỏ qua, nhưng phần tử nhận Tab bên trong là lỗi", () => {
    expect(rules(raw([el({ ariaHidden: true, interactive: true, name: "" })]))).toEqual([]);
    expect(rules(raw([el({ ariaHidden: true, focusable: true })]))).toEqual(["focusable-hidden"]);
  });
  it("tương phản: chữ thường < 4,5 ⇒ lỗi; chữ lớn 3,2 ⇒ qua; nền ảnh không đo ⇒ không báo bừa", () => {
    const base = { text: "Xin chào", fg: "rgb(130, 130, 130)", layers: ["rgb(255, 255, 255)"], opacity: 1, fontPx: 13, weight: 400 };
    expect(rules(raw([el(base)]))).toContain("contrast");
    expect(rules(raw([el({ ...base, fontPx: 26 })]))).not.toContain("contrast");
    expect(rules(raw([el({ ...base, bgUnknown: "background-image" })]))).not.toContain("contrast");
    // thành phần vô hiệu hóa được miễn (WCAG 1.4.3)
    expect(rules(raw([el({ ...base, inDisabled: true })]))).not.toContain("contrast");
    expect(rules(raw([el({ ...base, fg: "rgb(0, 0, 0)" })]))).not.toContain("contrast");
  });
  it("thống kê: đếm tên, đoạn chữ đo được/không đo được, tỉ lệ thấp nhất", () => {
    const r = raw([
      el({ tag: "button", role: "button", interactive: true, focusable: true, name: "A", rect: [0, 0, 40, 40] }),
      el({ tag: "button", role: "button", interactive: true, focusable: true, name: "", rect: [0, 0, 40, 40] }),
      el({ text: "x", fg: "rgb(0,0,0)", layers: ["rgb(255,255,255)"], opacity: 1, fontPx: 14, weight: 400 }),
      el({ text: "y", fg: "rgb(0,0,0)", layers: ["rgb(255,255,255)"], bgUnknown: "background-image", fontPx: 14, weight: 400 }),
    ]);
    const s = stats(r);
    expect(s).toMatchObject({ interactive: 2, named: 1, text: 2, measured: 1, unmeasured: 1 });
    expect(s.minRatio).toBeCloseTo(21, 3);
  });
  it("danh sách vai trò hợp lệ có các vai trò đang dùng trong app", () => {
    for (const r of ["button", "tab", "tablist", "dialog", "combobox", "listbox", "option", "switch", "radiogroup", "status", "alert"]) expect(KNOWN_ROLES.has(r), r).toBe(true);
  });
});


describe("sau khi sửa dương tính giả (bản quét thật đầu tiên)", () => {
  it("con của nút (thừa hưởng cursor:pointer) không bị báo là 'bấm được nhưng không nhận Tab'", () => {
    expect(rules(raw([el({ cursor: "pointer", inInteractive: true })]))).not.toContain("clickable-not-focusable");
    expect(rules(raw([el({ cursor: "pointer", inInteractive: false })]))).toContain("clickable-not-focusable");
    // con thừa hưởng cursor từ cha pointer không phải điểm bấm riêng
    expect(rules(raw([el({ cursor: "pointer", cursorInherited: true })]))).not.toContain("clickable-not-focusable");
  });
  it("aria-controls trỏ vào vùng chưa dựng khi aria-expanded=false là hợp lệ; khi đang mở hoặc thiếu aria-expanded thì là lỗi", () => {
    const b = (aria: Record<string, string>) => el({ role: "button", interactive: true, focusable: true, name: "x", aria, refs: { "aria-controls": [false] }, rect: [0, 0, 40, 40] });
    expect(rules(raw([b({ "aria-expanded": "false", "aria-controls": "p" })]))).not.toContain("dangling-ref");
    expect(rules(raw([b({ "aria-expanded": "true", "aria-controls": "p" })]))).toContain("dangling-ref");
    expect(rules(raw([b({ "aria-controls": "p" })]))).toContain("dangling-ref");
  });
  it("chữ tô bằng gradient (không đọc được màu thật) đánh dấu không đo được, không báo tương phản bừa", () => {
    expect(rules(raw([el({ text: "Agent Island", fg: "rgb(0, 0, 0)", layers: ["rgb(0, 0, 0)"], opacity: 1, fontPx: 15, weight: 700, bgUnknown: "text-fill-transparent" })]))).not.toContain("contrast");
  });
  it("nền phía sau lớp trong suốt cuối cùng theo giao diện: tối ⇒ đen, sáng ⇒ trắng", () => {
    expect(backdropsFor("dark")).toEqual([{ r: 0, g: 0, b: 0, a: 1 }]);
    expect(backdropsFor("light")).toEqual([{ r: 255, g: 255, b: 255, a: 1 }]);
    expect(backdropsFor(undefined)).toEqual(backdropsFor("dark"));
    // chữ trắng mờ trên lớp kính trong suốt: đạt trên canvas tối, hỏng trên canvas sáng — kết luận phụ thuộc đúng giao diện của trang
    const e = el({ text: "Nhãn", fg: "rgb(255, 255, 255)", layers: ["rgba(255, 255, 255, 0.04)"], opacity: 1, fontPx: 13, weight: 400 });
    expect(rules(raw([e], { scheme: "dark" }))).not.toContain("contrast");
    expect(rules(raw([e], { scheme: "light" }))).toContain("contrast");
  });
});

describe("đường cơ sở", () => {
  const f = [{ rule: "contrast", severity: "serious", sel: "div.a", detail: "d" }, { rule: "contrast", severity: "serious", sel: "div.b", detail: "d" }];
  it("khóa ổn định và tách mới/đã biết", () => {
    expect(findingKey("c", f[0])).toBe("c|contrast|div.a");
    const d = diffBaseline("c", f, ["c|contrast|div.a"]);
    expect(d.old).toHaveLength(1); expect(d.fresh).toHaveLength(1); expect(d.fresh[0].sel).toBe("div.b");
    expect(diffBaseline("c", f, undefined).fresh).toHaveLength(2);
  });
});

describe("chuỗi Tab (thuần, bộ giả lập)", () => {
  const stop = (n: string, o: Record<string, unknown> = {}) => ({ body: false, tag: "button", role: "", name: n, id: "", cls: "", dock: n, rect: [n.length, 0, 20, 20], ring: true, outline: true, shadow: false, inView: true, ...o });
  const lead = (order: Array<Record<string, unknown> | "body">) => {
    let i = 0;
    return { press: async () => { i++; }, describe: async () => { const x = order[(i - 1) % order.length]; return x === "body" ? { body: true } : x; } };
  };
  it("đi một vòng rồi quay lại điểm đầu ⇒ end=cycle, đủ điểm dừng", async () => {
    const seq = await tabSequence({ ...lead([stop("a"), stop("bb"), stop("ccc")]), max: 20 });
    expect(seq.end).toBe("cycle"); expect(seq.stops.map((s: { name: string }) => s.name)).toEqual(["a", "bb", "ccc"]);
  });
  it("rơi ra thân trang ⇒ end=body", async () => {
    const seq = await tabSequence({ ...lead([stop("a"), "body"]), max: 20 });
    expect(seq.end).toBe("body"); expect(seq.stops).toHaveLength(1);
  });
  it("kẹt bàn phím (cùng phần tử liên tiếp) ⇒ end=trap ⇒ phát hiện critical", async () => {
    const seq = await tabSequence({ press: async () => {}, describe: async () => stop("kẹt"), max: 20 });
    expect(seq.end).toBe("trap");
    expect(evaluateTabs(seq)[0]).toMatchObject({ rule: "keyboard-trap", severity: "critical" });
  });
  it("điểm dừng không tên/không dấu hiệu focus/ngoài khung nhìn đều bị báo; ít điểm dừng hơn yêu cầu ⇒ lỗi", () => {
    const seq = { end: "cycle", stops: [stop("a", { name: "" }), stop("b", { ring: false }), stop("c", { inView: false })] };
    expect(evaluateTabs(seq).map((x: { rule: string }) => x.rule).sort()).toEqual(["no-focus-indicator", "tab-stop-no-name", "tab-stop-offscreen"]);
    expect(evaluateTabs({ end: "body", stops: [] }, { minStops: 2 })[0].rule).toBe("no-tab-stops");
  });
  it("giới hạn max chặn vòng lặp vô hạn", async () => {
    let n = 0;
    const seq = await tabSequence({ press: async () => { n++; }, describe: async () => stop("x" + n), max: 7 });
    expect(seq.end).toBe("max"); expect(seq.stops).toHaveLength(7);
  });
});

describe("mã tiêm vào trang", () => {
  it("collectSource là biểu thức gọi hàm tự chứa, không tham chiếu mô-đun ngoài", () => {
    const src = collectSource();
    expect(src.startsWith("(function collectInPage") || src.startsWith("(function")).toBe(true);
    expect(src.endsWith(")()")).toBe(true);
    expect(() => new Function(`return ${src.slice(0, -2)}`)).not.toThrow(); // cú pháp hợp lệ
    expect(collectInPage.toString()).not.toMatch(/\bimport\b|\brequire\(/);
  });
  it("DESCRIBE_FOCUS là biểu thức hợp lệ", () => { expect(() => new Function(`return ${DESCRIBE_FOCUS}`)).not.toThrow(); });
});

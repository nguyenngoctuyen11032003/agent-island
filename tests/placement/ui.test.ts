import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DisplayInfo } from "../../src/core/m7-types";
import { computePlacement, type PlaceDisplay } from "../../src/core/placement";
import { createPlaceApi, parseDisplays } from "../../src/renderer/placement/api";
import { dict, makeTl } from "../../src/renderer/placement/i18n";
import { buildPreview, choiceOptions, decodeChoice, encodeChoice, isMissing, notchApplies } from "../../src/renderer/placement/model";
import { PlacementView, type PlacementViewProps } from "../../src/renderer/placement/PlacementView";

const info = (id: number, x: number, y: number, w: number, h: number, scale: number, over: Partial<DisplayInfo> = {}): DisplayInfo => ({ id, label: `D${id}`, primary: false, scaleFactor: scale, bounds: { x, y, width: w, height: h }, internal: false, ...over });
const A = info(1, 0, 0, 1536, 864, 1.25, { primary: true, internal: true });
const B = info(2, -2560, -200, 2560, 1440, 1.5);
const toPlace = (d: DisplayInfo): PlaceDisplay => ({ id: d.id, bounds: d.bounds, workArea: d.bounds, scaleFactor: d.scaleFactor, internal: d.internal, primary: d.primary });
const prefs = { align: "center", offsetX: 0, offsetY: 0, avoidNotch: false, pushWindows: false } as const;
const t = makeTl("vi");

function view(over: Partial<PlacementViewProps> = {}): string {
  const displays = [A, B];
  const result = computePlacement({ displays: displays.map(toPlace), choice: "primary", prefs })!;
  const props: PlacementViewProps = { t, status: "ready", displays, choice: "primary", placement: { ...prefs }, result, onChoice: vi.fn(), onPlacement: vi.fn(), onReset: vi.fn(), onRetry: vi.fn(), ...over };
  return renderToStaticMarkup(createElement(PlacementView, props));
}

describe("i18n", () => {
  it("vi và en có cùng bộ khóa, không chuỗi rỗng", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const l of ["vi", "en"] as const) for (const v of Object.values(dict[l])) expect(v.trim().length).toBeGreaterThan(0);
  });
  it("biến {n} được thay; khóa lạ trả về chính nó", () => {
    expect(t("screenN", { n: 2 })).toBe("Màn hình 2");
    expect(makeTl("en")("screenN", { n: 2 })).toBe("Display 2");
    expect(t("nope" as never)).toBe("nope");
  });
});

describe("model", () => {
  it("encode/decode lựa chọn màn hình, từ chối chuỗi lạ", () => {
    for (const c of ["primary", "cursor", 0, 7, 123456] as const) expect(decodeChoice(encodeChoice(c))).toBe(c);
    for (const bad of ["", "d:", "d:-1", "d:1.5", "d:abc", "all", "d:99999999999"]) expect(decodeChoice(bad)).toBeNull();
  });
  it("tùy chọn: chính, chuột, mỗi màn một dòng có độ phân giải và %", () => {
    const o = choiceOptions([A, B], t);
    expect(o.map((x) => x.value)).toEqual(["primary", "cursor", "d:1", "d:2"]);
    expect(o[2]!.label).toContain("1536×864");
    expect(o[2]!.label).toContain("125%");
    expect(o[2]!.label).toContain("chính");
    expect(o[3]!.label).toContain("150%");
  });
  it("isMissing và notchApplies", () => {
    expect(isMissing(2, [A])).toBe(true);
    expect(isMissing(1, [A])).toBe(false);
    expect(isMissing("cursor", [])).toBe(false);
    expect(notchApplies(A, { align: "center", offsetX: 0, offsetY: 0, avoidNotch: true })).toBe(true);
    expect(notchApplies(A, { align: "left", offsetX: 0, offsetY: 0, avoidNotch: true })).toBe(false);
    expect(notchApplies(B, { align: "center", offsetX: 0, offsetY: 0, avoidNotch: true })).toBe(false);
    expect(notchApplies(undefined, { align: "center", offsetX: 0, offsetY: 0, avoidNotch: true })).toBe(false);
  });
  it("buildPreview: giữ vị trí tương đối (tọa độ âm), vừa khung, island nằm trong màn hình được chọn", () => {
    const result = computePlacement({ displays: [A, B].map(toPlace), choice: 2, prefs })!;
    const m = buildPreview([A, B], result, { width: 320, height: 150 });
    const [s1, s2] = m.screens;
    expect(s2!.x).toBeLessThan(s1!.x);
    expect(s2!.selected).toBe(true);
    for (const s of m.screens) { expect(s.x).toBeGreaterThanOrEqual(0); expect(s.x + s.w).toBeLessThanOrEqual(320.001); expect(s.y + s.h).toBeLessThanOrEqual(150.001); }
    const i = m.island!;
    expect(i.x).toBeGreaterThanOrEqual(s2!.x); expect(i.x + i.w).toBeLessThanOrEqual(s2!.x + s2!.w + 0.001);
    expect(i.y).toBeGreaterThanOrEqual(s2!.y);
  });
  it("buildPreview: không màn hình → rỗng; căn trái/phải đặt island lệch về hai phía", () => {
    expect(buildPreview([], null, { width: 100, height: 50 }).screens).toEqual([]);
    const at = (align: "left" | "right") => buildPreview([A], computePlacement({ displays: [toPlace(A)], choice: "primary", prefs: { ...prefs, align } })!, { width: 320, height: 150 }).island!.x;
    expect(at("left")).toBeLessThan(at("right"));
  });
});

describe("PlacementView", () => {
  it("hiển thị chọn màn hình, căn lề (radiogroup), hai thanh trượt, hai công tắc và hình SVG có aria-label", () => {
    const h = view();
    expect(h).toContain("Vị trí island");
    expect(h).toContain("<select");
    expect(h).toContain('role="radiogroup"');
    expect(h.match(/role="radio"/g)!.length).toBe(3);
    expect(h.match(/type="range"/g)!.length).toBe(2);
    expect(h.match(/role="switch"/g)!.length).toBe(2);
    expect(h).toMatch(/<svg[^>]*role="img"[^>]*aria-label="Bản đồ màn hình/);
    expect(h).toContain("plc-island");
  });
  it("căn lề đang chọn có aria-checked=true duy nhất", () => {
    const h = view({ placement: { ...prefs, align: "right" } });
    expect(h.match(/aria-checked="true"/g)!.length).toBe(1);
    expect(h).toMatch(/aria-checked="true"[^>]*>Phải</);
  });
  it("đẩy cửa sổ xuống: công tắc tắt và khóa, có giải thích chưa khả dụng", () => {
    const h = view();
    expect(h).toMatch(/aria-label="Đẩy cửa sổ xuống \(Chưa khả dụng\)"[^>]*disabled|disabled[^>]*aria-label="Đẩy cửa sổ xuống \(Chưa khả dụng\)"/);
    expect(h).toContain("Chưa dùng được trong bản này");
  });
  it("trạng thái tải / lỗi (nút thử lại, role=alert)", () => {
    expect(view({ status: "loading", displays: [], result: null })).toContain('role="status"');
    const e = view({ status: "error", displays: [], result: null });
    expect(e).toContain('role="alert"');
    expect(e).toContain("Thử lại");
    expect(e).toContain("Chưa tính được vị trí xem trước");
  });
  it("màn hình cố định đã rút: cảnh báo, vẫn giữ lựa chọn trong select", () => {
    const h = view({ choice: 9, displays: [A] });
    expect(h).toContain("Màn hình đã chọn đang không cắm");
    expect(h).toContain('value="d:9"');
  });
  it("né notch bật nhưng vô tác dụng (màn ngoài): có ghi chú", () => {
    const result = computePlacement({ displays: [A, B].map(toPlace), choice: 2, prefs })!;
    expect(view({ choice: 2, result, placement: { ...prefs, avoidNotch: true } })).toContain("chưa có tác dụng");
    expect(view({ placement: { ...prefs, avoidNotch: true } })).not.toContain("chưa có tác dụng");
  });
  it("tiếng Anh", () => {
    expect(view({ t: makeTl("en") })).toContain("Island position");
  });
});

describe("api.ts: kiểm hình dạng dữ liệu từ main", () => {
  it("parseDisplays loại phần tử hỏng, ném khi không phải mảng", () => {
    expect(parseDisplays([A, { id: "x" }, null, { ...B, scaleFactor: 0 }])).toEqual([A]);
    expect(() => parseDisplays({})).toThrow();
  });
  it("thiếu cầu → reject; có cầu → gọi đúng kênh", async () => {
    await expect(createPlaceApi(() => null).displays()).rejects.toThrow();
    const invoke = vi.fn(async (name: string) => (name === "displays" ? [A] : { ok: false, error: "bad-args" }));
    const api = createPlaceApi(() => ({ invoke }));
    expect(await api.displays()).toEqual([A]);
    expect(await api.apply({ align: "left" }, 2)).toEqual({ ok: false, error: "bad-args" });
    expect(invoke).toHaveBeenLastCalledWith("apply", { align: "left" }, 2);
  });
  it("trả lời lạ → reject", async () => {
    const api = createPlaceApi(() => ({ invoke: async () => ({ ok: true, result: { bounds: 1 } }) }));
    await expect(api.preview({})).rejects.toThrow();
  });
  it("onDisplays: gói hỏng bị bỏ qua, gói tốt tới nơi", () => {
    let push: (d: unknown) => void = () => {};
    const got: DisplayInfo[][] = [];
    createPlaceApi(() => ({ invoke: async () => null, on: (_e, cb) => { push = cb; return () => {}; } })).onDisplays((l) => got.push(l));
    push("bad"); push([A]);
    expect(got).toEqual([[A]]);
  });
});

describe("tĩnh: CSS và mã", () => {
  const css = readFileSync("src/renderer/placement/placement.css", "utf8");
  it("CSS không #hex/rgb() và mọi lớp có tiền tố plc-", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
    for (const m of css.matchAll(/\.([a-zA-Z][\w-]*)/g)) expect(/^(plc|is-)/.test(m[1]!), m[1]).toBe(true);
  });
  it("CSS chỉ animate transform/opacity (không transition gì khác)", () => {
    expect(css).not.toMatch(/transition\s*:/);
  });
  it("mã nguồn không có emoji", () => {
    for (const f of ["PlacementView.tsx", "PlacementPreview.tsx", "PlacementSettings.tsx", "i18n.ts"]) {
      expect(readFileSync(`src/renderer/placement/${f}`, "utf8")).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});

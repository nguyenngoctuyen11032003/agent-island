import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { POINTER_VERBS, pointerSize } from "../../src/core/cu";
import { FADE_MS } from "../../src/main/cu/pointer";
import { hidesFromCapture } from "../../src/main/cu/pointer-build";
import { readCfg } from "../../src/renderer/cu/SettingsPage";
import { makeCuT } from "../../src/renderer/cu/i18n";
import { pointerLabel } from "../../src/renderer/cu/pointer-label";

const vi = makeCuT("vi"), en = makeCuT("en");
describe("nhãn dấu chỉ", () => {
  it("việc + tên nút; chờ duyệt; số bước của lô (vi/en)", () => {
    expect(pointerLabel({ phase: "go", verb: "click", name: "" }, vi)).toBe("Bấm"); expect(pointerLabel({ phase: "act", verb: "click", name: "Lưu" }, vi)).toBe("Bấm “Lưu”"); expect(pointerLabel({ phase: "wait", verb: "click", name: "Gửi" }, vi)).toBe("Chờ bạn cho phép: Bấm “Gửi”");
    expect(pointerLabel({ phase: "wait", verb: "click", name: "", step: { i: 2, n: 5 } }, vi)).toBe("Chờ bạn cho phép: Bấm (2/5)"); expect(pointerLabel({ phase: "wait", verb: "fill", name: "Name" }, en)).toBe("Waiting for your OK: Fill in “Name”");
  });
  it("mọi việc đều có chữ ở cả hai ngôn ngữ", () => { for (const t of [vi, en]) for (const verb of POINTER_VERBS) expect(pointerLabel({ phase: "go", verb, name: "" }, t)).not.toMatch(/ptr_|\{/); });
  it("tên nút chứa mẫu {t}, {n} không bị thay lung tung", () => { expect(pointerLabel({ phase: "wait", verb: "click", name: "{t} {n}", step: { i: 1, n: 3 } }, vi)).toBe("Chờ bạn cho phép: Bấm “{t} {n}” (1/3)"); });
});
describe("dấu chỉ: khớp giữa CSS và main", () => {
  const css = readFileSync(resolve(__dirname, "../../src/renderer/cu/pointer.css"), "utf8"), tokens = readFileSync(resolve(__dirname, "../../src/renderer/design/tokens.css"), "utf8");
  const px = (k: string) => Number(new RegExp(`--ai-${k}:\\s*([\\d.]+)`).exec(tokens)![1]);
  it("mờ xong rồi cửa sổ mới ẩn", () => { expect(css).toMatch(/data-phase="off"\][^}]*--ai-dur-base/); expect(FADE_MS).toBeGreaterThanOrEqual(px("dur-base")); });
  it("nhãn và nhịp loang nằm trọn trong nửa cửa sổ ở mọi cỡ chữ", () => {
    for (const f of [1, 1.25, 1.5, 2]) { const h = px("fs-caption") * f * px("lh-body") + 2 * px("stroke-strong") + 2 * px("stroke"); expect(px("sp-3") + h).toBeLessThanOrEqual(pointerSize(f).height / 2); }
    expect((px("sp-8") / 2) * 1.7).toBeLessThanOrEqual(pointerSize(1).height / 2);
  });
});
it("Windows không giấu được cửa sổ khỏi ảnh chụp thì không vẽ", () => { expect(hidesFromCapture("10.0.19041")).toBe(true); expect(hidesFromCapture("10.0.26300")).toBe(true); expect(hidesFromCapture("10.0.18363")).toBe(false); expect(hidesFromCapture("6.1.7601")).toBe(false); expect(hidesFromCapture("")).toBe(false); });
it("trang Cài đặt: cài đặt cũ chưa có mục con trỏ → bật; đã tắt → tắt", () => { expect(readCfg({ enabled: true }).showPointer).toBe(true); expect(readCfg({ showPointer: false }).showPointer).toBe(false); expect(readCfg(undefined).showPointer).toBe(true); });

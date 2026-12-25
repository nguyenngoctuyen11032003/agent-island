// applyUiSettings và các hàm thuần: không cần DOM (dùng đối tượng giả).
import { describe, expect, it } from "vitest";
import { DEFAULT_UI_SETTINGS, type UiSettings } from "../../src/core/m7-types";
import { applyUiSettings, normalizeUi, resolveReducedMotion, resolveScheme, uiAttrs, type RootLike } from "../../src/renderer/design/apply";

const fakeRoot = () => {
  const attrs: Record<string, string> = {}, vars: Record<string, string> = {};
  const root: RootLike = { setAttribute: (k, v) => { attrs[k] = v; }, style: { setProperty: (k, v) => { vars[k] = v; } } };
  return { root, attrs, vars };
};
const ui = (o: Partial<UiSettings> = {}): UiSettings => ({ ...DEFAULT_UI_SETTINGS, ...o });

describe("applyUiSettings", () => {
  it("mặc định: scheme theo hệ thống, motion=system, --ai-text-scale=1", () => {
    const r = fakeRoot();
    applyUiSettings(ui(), { systemDark: true, reducedMotion: "system" }, r.root);
    expect(r.attrs).toEqual({ "data-scheme": "dark", "data-motion": "system" });
    expect(r.vars).toEqual({ "--ai-text-scale": "1" });
  });
  it("hệ thống sáng + scheme=system → light; scheme cụ thể thắng hệ thống", () => {
    const a = fakeRoot(), b = fakeRoot();
    applyUiSettings(ui(), { systemDark: false, reducedMotion: "system" }, a.root);
    applyUiSettings(ui({ scheme: "dark" }), { systemDark: false, reducedMotion: "system" }, b.root);
    expect(a.attrs["data-scheme"]).toBe("light");
    expect(b.attrs["data-scheme"]).toBe("dark");
  });
  it("island luôn tối dù scheme=light", () => expect(resolveScheme("light", false, "island")).toBe("dark"));
  it("textScale → --ai-text-scale = textScale/100", () => {
    const r = fakeRoot();
    expect(applyUiSettings(ui({ textScale: 150 }), { systemDark: true, reducedMotion: "full" }, r.root).textScaleVar).toBe("1.5");
    expect(r.vars["--ai-text-scale"]).toBe("1.5");
    expect(r.attrs["data-motion"]).toBe("full");
    expect(uiAttrs(ui({ textScale: 125 }), { systemDark: true, reducedMotion: "reduced" }).textScaleVar).toBe("1.25");
  });
  it("chặn textScale ngoài 100–200 và giá trị lạ", () => {
    expect(uiAttrs(ui({ textScale: 400 }), { systemDark: true, reducedMotion: "system" }).textScale).toBe(200);
    expect(uiAttrs(ui({ textScale: 10 }), { systemDark: true, reducedMotion: "system" }).textScale).toBe(100);
    expect(uiAttrs(ui({ textScale: Number.NaN }), { systemDark: true, reducedMotion: "system" }).textScaleVar).toBe("1");
    expect(uiAttrs(ui(), { systemDark: true, reducedMotion: "bogus" as never }).motion).toBe("system");
  });
  it("không có root (không có document): không ném, vẫn trả giá trị", () => {
    expect(() => applyUiSettings(ui(), { systemDark: true, reducedMotion: "system" }, null)).not.toThrow();
  });
});

describe("resolveReducedMotion", () => {
  it("cài đặt riêng thắng hệ thống", () => {
    expect(resolveReducedMotion("reduced", false)).toBe(true);
    expect(resolveReducedMotion("full", true)).toBe(false);
    expect(resolveReducedMotion("system", true)).toBe(true);
    expect(resolveReducedMotion("system", false)).toBe(false);
  });
});

describe("normalizeUi", () => {
  it("thiếu/undefined → mặc định (không dùng chung tham chiếu lồng)", () => {
    const a = normalizeUi(undefined);
    expect(a).toEqual(DEFAULT_UI_SETTINGS);
    expect(a.hotzone).not.toBe(DEFAULT_UI_SETTINGS.hotzone);
    expect(normalizeUi(null)).toEqual(DEFAULT_UI_SETTINGS);
    expect(normalizeUi("rác")).toEqual(DEFAULT_UI_SETTINGS);
  });
  it("hợp nhất từng phần và chặn giá trị xấu", () => {
    const n = normalizeUi({ textScale: 175.4, scheme: "light", bubbles: false, hotzone: { widthPx: 99999, heightPx: -3 }, gestures: { touch: false }, placement: { align: "left", offsetY: "x" }, focusHotkey: 5 });
    expect(n.textScale).toBe(175);
    expect(n.scheme).toBe("light");
    expect(n.bubbles).toBe(false);
    expect(normalizeUi({ venom: true }).venom).toBe(true);
    expect(n.hotzone.widthPx).toBe(4000);
    expect(n.hotzone.heightPx).toBe(1);
    expect(n.hotzone.delayMs).toBe(DEFAULT_UI_SETTINGS.hotzone.delayMs);
    expect(n.gestures).toEqual({ touchpad: true, wheelVolume: true, touch: false });
    expect(n.placement.align).toBe("left");
    expect(n.placement.offsetY).toBe(0);
    expect(n.focusHotkey).toBe("");
  });
  it("scheme không hợp lệ → system", () => expect(normalizeUi({ scheme: "neon" }).scheme).toBe("system"));
});

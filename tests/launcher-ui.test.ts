import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import launcherI18n from "../src/renderer/i18n/launcher";
import { isComposing, launcherKey, launcherView, lt, resolveScheme, textScaleOf } from "../src/renderer/launcher-ui";

describe("phím Launcher (chỉ bàn phím)", () => {
  it("mũi tên / Page / Ctrl+Home/End chọn trong [0, count-1]", () => {
    expect(launcherKey({ key: "ArrowDown" }, 0, 3)).toEqual({ type: "move", to: 1 });
    expect(launcherKey({ key: "ArrowDown" }, 2, 3)).toEqual({ type: "move", to: 2 });
    expect(launcherKey({ key: "ArrowUp" }, 0, 3)).toEqual({ type: "move", to: 0 });
    expect(launcherKey({ key: "PageDown" }, 0, 20)).toEqual({ type: "move", to: 5 });
    expect(launcherKey({ key: "End", ctrlKey: true }, 0, 7)).toEqual({ type: "move", to: 6 });
    expect(launcherKey({ key: "Home" }, 3, 7)).toEqual({ type: "none" }); // Home thường: con trỏ trong ô nhập
  });
  it("Enter mở, Shift/Alt+Enter hiện trong thư mục, Esc đóng, không có kết quả thì Enter không làm gì", () => {
    expect(launcherKey({ key: "Enter" }, 1, 3)).toEqual({ type: "run", index: 1, alt: false });
    expect(launcherKey({ key: "Enter", shiftKey: true }, 1, 3)).toEqual({ type: "run", index: 1, alt: true });
    expect(launcherKey({ key: "Enter", altKey: true }, 5, 3)).toEqual({ type: "run", index: 2, alt: true });
    expect(launcherKey({ key: "Enter" }, 0, 0)).toEqual({ type: "none" });
    expect(launcherKey({ key: "Escape" }, 0, 0)).toEqual({ type: "hide" });
  });
  it("IME (Telex/VNI/CJK) đang ghép chữ: không xử lý phím nào, kể cả Enter/Esc/mũi tên", () => {
    for (const key of ["Enter", "Escape", "ArrowDown", "ArrowUp"]) {
      expect(launcherKey({ key, isComposing: true }, 0, 3), key).toEqual({ type: "none" });
      expect(launcherKey({ key, keyCode: 229 }, 0, 3), key).toEqual({ type: "none" });
    }
    expect(isComposing({})).toBe(false);
  });
});

describe("ba trạng thái của Launcher", () => {
  const base = { typed: "", settled: true, count: 0, slow: false, indexing: false };
  it("trống · đang tải · lỗi · không có kết quả · có kết quả", () => {
    expect(launcherView(base)).toBe("empty");
    expect(launcherView({ ...base, typed: "x", settled: false, slow: true })).toBe("loading");
    expect(launcherView({ ...base, typed: "x", settled: false })).toBe("pending"); // chưa chờ lâu: không nháy khung xương
    expect(launcherView({ ...base, typed: "x", indexing: true })).toBe("loading");
    expect(launcherView({ ...base, typed: "x" })).toBe("none");
    expect(launcherView({ ...base, typed: "x", error: "boom" })).toBe("error");
    expect(launcherView({ ...base, typed: "x", count: 2, settled: false })).toBe("results");
  });
});

describe("sáng/tối và cỡ chữ", () => {
  it("scheme theo cài đặt; không có cài đặt thì không đụng", () => {
    expect(resolveScheme("light", true)).toBe("light");
    expect(resolveScheme("dark", false)).toBe("dark");
    expect(resolveScheme("system", true)).toBe("dark");
    expect(resolveScheme("system", false)).toBe("light");
    expect(resolveScheme(undefined, true)).toBeUndefined();
  });
  it("cỡ chữ kẹp 100–200%", () => {
    expect(textScaleOf(150)).toBe("1.5");
    expect(textScaleOf(80)).toBe("1");
    expect(textScaleOf(999)).toBe("2");
    expect(textScaleOf("x")).toBeUndefined();
  });
});

describe("chuỗi Launcher (i18n)", () => {
  it("vi và en cùng bộ khóa, cùng biến {x}, không gạch dài", () => {
    const { vi, en } = launcherI18n as unknown as { vi: Record<string, string>; en: Record<string, string> };
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    for (const k of Object.keys(vi)) {
      expect([...vi[k]!.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), k).toEqual([...en[k]!.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort());
      expect(vi[k]! + en[k]!).not.toContain("—");
    }
  });
  it("lt thay biến và lùi về tiếng Việt", () => {
    expect(lt("en", "none", { q: "abc" })).toBe("No results for “abc”");
    expect(lt("vi", "count", { n: 3 })).toBe("3 kết quả");
  });
});

describe("Launcher.tsx / launcher.css", () => {
  const root = join(__dirname, "..", "src", "renderer");
  const tsx = readFileSync(join(root, "Launcher.tsx"), "utf8");
  const css = readFileSync(join(root, "launcher.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  it("kết quả là listbox/option + aria-activedescendant, không còn chuỗi viết cứng vi/en", () => {
    expect(tsx).toContain('role="listbox"'); expect(tsx).toContain('role="option"'); expect(tsx).toContain("aria-activedescendant");
    expect(tsx).not.toMatch(/\bvi \?/);
  });
  it("CSS không màu viết cứng, có giảm chuyển động + forced-colors", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(css).toContain("prefers-reduced-motion"); expect(css).toContain("forced-colors: active");
  });
});

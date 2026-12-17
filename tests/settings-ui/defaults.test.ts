import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CORE_DEFAULTS, fmtDefault, fmtHotkeyDefault } from "../../src/renderer/settings-defaults";

const W = { on: "Bật", off: "Tắt", empty: "(trống)" };
describe("giá trị mặc định hiển thị", () => {
  it("định dạng bool/số/chuỗi/phím tắt", () => {
    expect(fmtDefault(true, W)).toBe("Bật");
    expect(fmtDefault(false, W)).toBe("Tắt");
    expect(fmtDefault(6, W, "s")).toBe("6 s");
    expect(fmtDefault(72, W, "%")).toBe("72%");
    expect(fmtDefault(22, W, " px")).toBe("22 px");
    expect(fmtDefault("", W)).toBe("(trống)");
    expect(fmtDefault("system", W, undefined, { system: "Theo Windows" })).toBe("Theo Windows");
    expect(fmtDefault(undefined, W)).toBe("(trống)");
    expect(fmtHotkeyDefault("", W)).toBe("(trống)");
    expect(fmtHotkeyDefault("CommandOrControl+Alt+K", W)).toContain("Alt");
  });
  it("bản sao mặc định KHỚP DEFAULTS của main (đọc src/main/settings.ts)", () => {
    const src = readFileSync("src/main/settings.ts", "utf8");
    const block = src.slice(src.indexOf("export const DEFAULTS"), src.indexOf("export function loadSettings"));
    const skip = new Set(["hotkey", "assistantHotkey", "liveHotkey", "voiceHotkey", "launcherHotkey"]); // lấy từ DEFAULT_HOTKEYS dùng chung
    for (const [k, v] of Object.entries(CORE_DEFAULTS)) {
      if (skip.has(k)) continue;
      const m = new RegExp(`(?:^|[\\s,{])${k}:\\s*([^,\\n]+),`).exec(block);
      expect(m, `thiếu ${k} trong DEFAULTS`).toBeTruthy();
      const lit = m![1]!.trim();
      expect(lit, k).toBe(typeof v === "string" ? JSON.stringify(v) : String(v));
    }
  });
});

import { describe, expect, it } from "vitest";
import { launchText } from "../../src/renderer/agents/launch-msg";
import { teMaybe } from "../../src/renderer/agents/i18n";

const te = (lang: "vi" | "en") => ((k: string, v?: Record<string, string | number>) => teMaybe(lang, k, v) ?? k) as never;

describe("launchText", () => {
  it("dịch theo mã reason", () => {
    expect(launchText({ ok: false, message: "x", reason: "notFound", detail: "codex" }, te("en"))).toBe("Command “codex” was not found in PATH.");
    expect(launchText({ ok: false, message: "x", reason: "winOnly" }, te("vi"))).toContain("Windows");
  });
  it("mã lạ → message gốc; thiếu kết quả → lỗi chung", () => {
    expect(launchText({ ok: false, message: "gốc", reason: "zzz" }, te("vi"))).toBe("gốc");
    expect(launchText(null, te("en"))).toBe("Could not launch.");
  });
});

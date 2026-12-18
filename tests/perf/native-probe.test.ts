import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { exeNameFor, nativeProbeExe } from "../../src/main/profiles/native-probe";
import { FOREGROUND_PROBE_CS, FOREGROUND_PROBE_SCRIPT } from "../../src/main/profiles/foreground";

describe("probe tiền cảnh biên dịch sẵn", () => {
  it("tên exe theo băm nội dung: đổi mã thì đổi tên, cùng mã thì giữ", () => {
    expect(exeNameFor("p", "a")).toBe(exeNameFor("p", "a"));
    expect(exeNameFor("p", "a")).not.toBe(exeNameFor("p", "b"));
    expect(exeNameFor("p", "a")).toMatch(/^p-[0-9a-f]{10}\.exe$/);
  });
  it("đã có exe thì trả ngay, không biên dịch", () => {
    const d = mkdtempSync(join(tmpdir(), "np-"));
    try {
      writeFileSync(join(d, exeNameFor("p", "src")), "x");
      expect(nativeProbeExe(d, "p", "src")).toBe(join(d, exeNameFor("p", "src")));
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  it("cùng một mã C# cho exe và PowerShell; exe có Main nhận <ownPid> <intervalMs>", () => {
    expect(FOREGROUND_PROBE_SCRIPT).toContain(FOREGROUND_PROBE_CS.trim().slice(0, 60));
    expect(FOREGROUND_PROBE_CS).toContain("public static void Main(string[] a)");
  });
});

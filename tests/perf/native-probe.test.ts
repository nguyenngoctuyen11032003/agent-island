import { existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cscPath, exeNameFor, nativeProbeExe, primeExe } from "../../src/main/profiles/native-probe";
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

// Lần chạy ĐẦU của exe vừa biên dịch bị phần mềm diệt virus quét ngay trong spawn (đồng bộ): luồng chính từng đứng 2 giây. Exe phải được cmd chạy mồi trước khi giao cho app.
describe.runIf(!!cscPath())("exe vừa biên dịch được chạy mồi ngoài luồng chính", () => {
  const SRC = `using System; using System.IO; public static class P { public static void Main(string[] a) { while (Console.In.ReadLine() != null) {} File.AppendAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "da-chay.txt"), "[" + string.Join(",", a) + "]"); } }`;
  it("thư mục có dấu, khoảng trắng, &: exe đã chạy một lần và tự thoát TRƯỚC khi onReady được gọi", async () => {
    const d = mkdtempSync(join(tmpdir(), "mồi & thử "));
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const ready = new Promise<{ exe: string; ran: boolean }>((r) => { expect(nativeProbeExe(d, "p", SRC, undefined, [], (exe) => r({ exe, ran: existsSync(join(d, "da-chay.txt")) }))).toBeUndefined(); });
      vi.advanceTimersByTime(8000);
      vi.useRealTimers();
      expect(await ready).toEqual({ exe: join(d, exeNameFor("p", SRC)), ran: true });
    } finally { vi.useRealTimers(); rmSync(d, { recursive: true, force: true, maxRetries: 5 }); }
  }, 60_000);
  it("exe không chạy được (bị chặn, đã bị xóa): vẫn đi tiếp, không treo", async () => {
    const d = mkdtempSync(join(tmpdir(), "np-"));
    try { await new Promise<void>((r) => primeExe(join(d, "khong-co.exe"), [], r)); } finally { rmSync(d, { recursive: true, force: true }); }
  }, 30_000);
});

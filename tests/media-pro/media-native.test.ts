import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MEDIA_CS, winrtRefs } from "../../src/main/modules/media-native";
import { MEDIA_SCRIPT, parseMediaLine } from "../../src/main/modules/media";
import { cscPath } from "../../src/main/profiles/native-probe";

const win = process.platform === "win32";

describe("media.exe (bản nhẹ của media.ps1)", () => {
  it("nhận đủ mọi lệnh mà bản PowerShell nhận, cùng nhịp nghỉ", () => {
    for (const c of ["toggle", "next", "prev", "shuffle:1", "shuffle:0", "repeat:off", "repeat:all", "repeat:one", "seek:", "select:", "auto:", "eco:"]) {
      expect(MEDIA_SCRIPT, c).toContain(c.replace(/:$/, "")); expect(MEDIA_CS, c).toContain(`"${c}`);
    }
    expect(MEDIA_CS).toContain("quiet > 20 ? 30 : 15; if (eco && nap < 40) nap = 40; if (artWait) nap = 2");
  });
  it("thiếu tệp tham chiếu WinRT thì trả undefined (app dùng PowerShell)", () => {
    expect(winrtRefs({ windir: join(tmpdir(), "khong-co-windows") })).toBeUndefined();
  });
  // Mặc định bỏ qua như real-smtc.test.ts (cần csc + phiên WinRT thật). Chỉ ĐỌC, không gửi lệnh điều khiển.
  it.skipIf(!win || process.env.MEDIA_REAL !== "1")("biên dịch được, in dòng app đọc được, thoát khi stdin đóng", async () => {
    const d = mkdtempSync(join(tmpdir(), "ai-media-exe-"));
    try {
      writeFileSync(join(d, "m.cs"), MEDIA_CS);
      execFileSync(cscPath()!, ["/nologo", "/target:winexe", "/optimize+", ...winrtRefs()!, `/out:${join(d, "m.exe")}`, join(d, "m.cs")], { windowsHide: true });
      const p = spawn(join(d, "m.exe"), [], { windowsHide: true });
      const line = await new Promise<string>((res) => { let b = ""; p.stdout.on("data", (c) => { b += c; if (b.includes("\n")) res(b.split("\n")[0]!); }); });
      expect(["state", "none"]).toContain(parseMediaLine(line).kind);
      const code = new Promise((res) => p.on("exit", res)); p.stdin.end(); expect(await code).toBe(0);
    } finally { rmSync(d, { recursive: true, force: true }); }
  }, 60_000);
});

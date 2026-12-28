// Chạy script tra icon THẬT bằng PowerShell trên máy Windows: thông báo hệ thống không nằm trong shell:AppsFolder.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ICON_SCRIPT, pngUrl } from "../../src/main/aumid-icons";

const POWER = "Windows.SystemToast.BackgroundAccess"; // "Power & Battery": icon là hình đơn sắc khai trong registry
const UPDATE = "Windows.SystemToast.WindowsUpdate.MoNotification";
const UNKNOWN_SYSTEM = "Windows.SystemToast.AgentIslandTestKhongCo";
const UNKNOWN_APP = "AgentIslandTest.KhongCo";

function lookup(ids: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "ai-icons-"));
  try {
    const file = join(dir, "icons.ps1");
    writeFileSync(file, `\ufeff${ICON_SCRIPT}`);
    const out = execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file, ...ids], { encoding: "utf8", timeout: 60_000 });
    return new Map(out.split("\n").filter((l) => l.startsWith("{")).map((l) => { const r = JSON.parse(l) as { aumid: string; name: string; png: string }; return [r.aumid, r]; }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe.runIf(process.platform === "win32")("icon thông báo hệ thống Windows", () => {
  it("lấy ảnh và tên từ registry AppUserModelId; loại hệ thống lạ dùng icon Cài đặt; app lạ để trống", () => {
    const r = lookup([POWER, UPDATE, UNKNOWN_SYSTEM, UNKNOWN_APP]);
    for (const id of [POWER, UPDATE, UNKNOWN_SYSTEM]) expect(pngUrl(r.get(id)?.png), id).toBeTruthy();
    expect(r.get(POWER)?.name).toBeTruthy();
    expect(r.get(UPDATE)?.name).toBeTruthy();
    expect(r.get(UNKNOWN_APP)?.png).toBe("");
  }, 90_000);
});

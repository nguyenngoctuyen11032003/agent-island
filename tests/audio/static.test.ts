import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AUDIO_HELPER_SCRIPT } from "../../src/main/audio/helper";

const dir = join(__dirname, "../../src/main/audio");

describe("ràng buộc của mã nguồn helper", () => {
  it("không import electron ở bất kỳ file nào trong src/main/audio", () => {
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src, f).not.toMatch(/from\s+["']electron["']|require\(["']electron["']\)/);
    }
  });
  it("chỉ liệt kê thiết bị phát (render), không mở micro/capture", () => {
    expect(AUDIO_HELPER_SCRIPT).toMatch(/EnumAudioEndpoints\(0, 1,/);
    expect(AUDIO_HELPER_SCRIPT).not.toMatch(/EnumAudioEndpoints\(1/);
    expect(AUDIO_HELPER_SCRIPT).not.toMatch(/GetDefaultAudioEndpoint\(1/);
    expect(AUDIO_HELPER_SCRIPT).not.toMatch(/IAudioClient|IAudioCaptureClient|waveIn/i);
  });
  it("IPolicyConfig chỉ được gọi sau cổng allowSwitch, và được ghi chú là không chính thức", () => {
    const calls = AUDIO_HELPER_SCRIPT.match(/SetDefaultEndpoint\(id, role\)/g) ?? [];
    expect(calls.length).toBe(1);
    const sw = AUDIO_HELPER_SCRIPT.slice(AUDIO_HELPER_SCRIPT.indexOf("static void SwitchDevice"));
    expect(sw.indexOf("if (!allowSwitch)")).toBeGreaterThan(-1);
    expect(sw.indexOf("if (!allowSwitch)")).toBeLessThan(sw.indexOf("new PolicyConfigClient()"));
    expect(readFileSync(join(dir, "helper.ts"), "utf8")).toContain("KHÔNG CHÍNH THỨC");
  });
  it("script nhận cờ AllowSwitch từ tham số, mặc định 0", () => {
    expect(AUDIO_HELPER_SCRIPT).toMatch(/param\(\[int\]\$AllowSwitch = 0\)/);
    expect(AUDIO_HELPER_SCRIPT).toContain("Run($AllowSwitch -eq 1)");
  });
  it("khi không đo, vòng chính chặn vô hạn (không có vòng ngủ định kỳ)", () => {
    expect(AUDIO_HELPER_SCRIPT).toContain("meterOn ? (int)Math.Max(0, nextTick - sw.ElapsedMilliseconds) : Timeout.Infinite");
    expect(AUDIO_HELPER_SCRIPT).not.toMatch(/Thread\.Sleep|Start-Sleep/);
  });
});

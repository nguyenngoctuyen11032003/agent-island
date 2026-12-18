import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseWinSttLine } from "../../src/core/win-stt-protocol";
import { createWinStt } from "../../src/main/audio/win-stt";

/** Chạy thật trên Windows: biên dịch helper bằng csc.exe có sẵn rồi mở với ngôn ngữ không tồn tại (không cần mic, không phát âm thanh). */
const win = process.platform === "win32";
const dir = mkdtempSync(join(tmpdir(), "ai-winstt-"));
afterAll(async () => { await new Promise((r) => setTimeout(r, 800)); try { rmSync(dir, { recursive: true, force: true }); } catch { /* helper còn đang thoát: để hệ điều hành dọn thư mục tạm */ } });

describe.runIf(win)("helper nhận dạng Windows (chạy thật)", () => {
  const svc = createWinStt(() => {}, { dir });
  it("biên dịch được, mở nhanh và báo ngôn ngữ không có", async () => {
    const t0 = Date.now();
    const exe = await svc.ensureExe();
    expect(exe).toMatch(/winstt-[0-9a-f]{10}\.exe$/);
    const compileMs = Date.now() - t0;
    const out = await new Promise<string>((res) => {
      const p = spawn(exe!, ["xx-XX"], { windowsHide: true });
      let s = ""; p.stdout.on("data", (d: Buffer) => (s += d.toString("utf8")));
      p.on("exit", () => res(s));
    });
    const ev = parseWinSttLine(out.split("\n")[0]!);
    expect(ev).toEqual({ t: "error", x: "lang-unavailable:xx-XX" });
    expect(compileMs).toBeLessThan(30_000);
  }, 60_000);
  it("probe trả kết quả hợp lệ (có thể không dùng được tùy máy), không ném lỗi", async () => {
    const r = await svc.probe("vi");
    expect(typeof r.available).toBe("boolean");
    if (!r.available) expect(["lang", "privacy", "helper", "mic"]).toContain(r.reason);
  }, 60_000);
});

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MEDIA_SCRIPT, mediaSessionId, parseMediaLine, pickPrimary } from "../../src/main/modules/media";

/**
 * Chạy script SMTC THẬT bằng PowerShell (chỉ ĐỌC, không gửi lệnh điều khiển nào).
 * Mặc định bỏ qua; bật bằng: MEDIA_REAL=1 (chỉ Windows).
 */
const RUN = process.platform === "win32" && process.env.MEDIA_REAL === "1";

describe.skipIf(!RUN)("script SMTC thật (MEDIA_REAL=1)", () => {
  it("in dòng hợp lệ, id khớp băm TS, phiên chính khớp pickPrimary, thoát khi stdin đóng", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-media-real-"));
    const file = join(dir, "media.ps1");
    writeFileSync(file, "\ufeff" + MEDIA_SCRIPT);
    const p = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file], { windowsHide: true });
    const lines: string[] = [];
    let buf = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (c: string) => { buf += c; let i: number; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) lines.push(l); } });
    const exited = new Promise<number | null>((res) => p.on("exit", (c) => res(c)));
    const wait = async (pred: () => boolean, ms = 20000) => { const t0 = Date.now(); while (!pred() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 150)); };
    try {
      await wait(() => lines.length > 0);
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) {
        const r = parseMediaLine(l);
        expect(r.kind).not.toBe("ignore");
        if (r.kind !== "state") continue;
        for (const s of r.raw) expect(s.id.slice(0, 8)).toMatch(/^[0-9a-f]{8}$/);
        const j = JSON.parse(l) as { primary: string; pinned: boolean; sessions: { id: string; app: string }[] };
        // Id = băm của SourceAppUserModelId (đuôi -n chỉ khi hai phiên trùng ứng dụng).
        for (const s of j.sessions) expect(s.id.replace(/-\d+$/, "")).toBe(mediaSessionId(s.app));
        expect(pickPrimary(r.raw, j.pinned ? j.primary : null)?.id).toBe(j.primary);
      }
      // Ghim/bỏ ghim phiên đầu tiên (nếu có phiên): chỉ đổi lựa chọn, không điều khiển trình phát.
      const first = lines.map((l) => parseMediaLine(l)).find((r) => r.kind === "state");
      if (first?.kind === "state") {
        const id = first.raw[0]!.id;
        const n = lines.length;
        p.stdin.write(`select:${id}\n`);
        await wait(() => lines.slice(n).some((l) => (JSON.parse(l) as { pinned?: boolean }).pinned === true), 8000);
        expect(lines.slice(n).some((l) => (JSON.parse(l) as { pinned?: boolean }).pinned === true)).toBe(true);
        const m = lines.length;
        p.stdin.write("select:\n");
        await wait(() => lines.slice(m).some((l) => (JSON.parse(l) as { pinned?: boolean }).pinned === false), 8000);
        expect(lines.slice(m).some((l) => (JSON.parse(l) as { pinned?: boolean }).pinned === false)).toBe(true);
      }
    } finally {
      p.stdin.end();
    }
    const code = await Promise.race([exited, new Promise<string>((r) => setTimeout(() => r("timeout"), 8000))]);
    if (code === "timeout") p.kill();
    rmSync(dir, { recursive: true, force: true });
    expect(code).not.toBe("timeout");
  }, 60000);
});

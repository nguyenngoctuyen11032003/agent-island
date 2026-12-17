import { appendFileSync, mkdtempSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { LiveActivityInput } from "../../src/core/m9-types";
import { createDownloadsConnector } from "../../src/main/la-int/downloads";
import { checkInput, fakeDeps } from "./helpers";

// Thử fs.watch THẬT trong thư mục tạm riêng (không đụng Downloads thật). Đồng hồ và timer thật.
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

async function until(cond: () => boolean, ms = 6000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return true; await new Promise((r) => setTimeout(r, 25)); }
  return cond();
}

describe("downloads với fs.watch thật (thư mục tạm)", () => {
  it("tạo .crdownload → progress; đổi tên thành tên cuối → 'Đã tải xong'; stop gỡ sạch", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-la-dl-"));
    dirs.push(dir);
    const deps = fakeDeps();
    (deps as any).now = () => Date.now();
    const conn = createDownloadsConnector(() => ({ enabled: true, dir }));
    await conn.start(deps);
    try {
      expect(deps.failed).toEqual([]);
      writeFileSync(join(dir, "bao-cao.pdf.crdownload"), "x".repeat(2048));
      expect(await until(() => deps.pushed.some((p) => p.kind === "progress" && p.title === "bao-cao.pdf"))).toBe(true);
      const prog = deps.pushed.find((p) => p.kind === "progress")!;
      expect(prog.privacy).toBe("private");
      expect(prog.subtitle).toMatch(/KB|B$/);
      appendFileSync(join(dir, "bao-cao.pdf.crdownload"), "y".repeat(3 * 1024 * 1024));
      // kích thước mới được đẩy trong vòng ~2 s (gộp)
      expect(await until(() => deps.pushed.some((p) => /MB/.test(p.subtitle ?? "")), 7000)).toBe(true);
      renameSync(join(dir, "bao-cao.pdf.crdownload"), join(dir, "bao-cao.pdf"));
      expect(await until(() => deps.pushed.some((p) => p.kind === "status" && p.title === "Đã tải xong" && p.subtitle === "bao-cao.pdf"))).toBe(true);
      for (const p of deps.pushed) expect(checkInput(p)).toEqual([]);

      // tải khác bị xóa không có tên cuối → gỡ
      writeFileSync(join(dir, "huy.zip.part"), "zz");
      expect(await until(() => deps.pushed.some((p: LiveActivityInput) => p.title === "huy.zip"))).toBe(true);
      const id = deps.pushed.find((p) => p.title === "huy.zip")!.id;
      unlinkSync(join(dir, "huy.zip.part"));
      expect(await until(() => deps.removed.includes(id), 8000)).toBe(true);
    } finally {
      await conn.stop();
    }
    expect(deps.removed.length).toBeGreaterThanOrEqual(2); // stop gỡ cả activity 'đã xong'
    // sau stop không còn sự kiện nào được xử lý
    const n = deps.pushed.length;
    writeFileSync(join(dir, "sau.bin.crdownload"), "1");
    await new Promise((r) => setTimeout(r, 400));
    expect(deps.pushed.length).toBe(n);
  }, 30_000);
});

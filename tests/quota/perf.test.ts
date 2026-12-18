import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ClaudeLocalScanner } from "../../src/adapters/quota-scan";
import { claudeLine } from "./fixtures";

/**
 * Hiệu năng quét: tệp nhật ký tổng hợp ~200 MB (nhiều dòng có nội dung dài như thật). Hai điều kiện:
 *  1) thông lượng đủ (không treo máy ở lần quét đầu tiên);
 *  2) KHÔNG chặn vòng lặp sự kiện: độ trễ bộ hẹn giờ lớn nhất trong lúc quét nhỏ (giao diện/IPC vẫn mượt).
 */
describe("hiệu năng quét nhật ký Claude", () => {
  it("~200 MB: đủ nhanh và không chặn event loop; lần quét thứ hai (không đổi) gần như tức thì", async () => {
    const root = mkdtempSync(join(tmpdir(), "qa-perf-"));
    try {
      const d = join(root, "projects", "p");
      mkdirSync(d, { recursive: true });
      const now = Date.now();
      const text = "Nội dung dài ".repeat(120);
      const lines: string[] = [];
      for (let i = 0; i < 12000; i++) lines.push(claudeLine({ at: now - 60_000 - i, id: `msg_${String(i).padStart(8, "0")}`, input: 3, output: 4, content: i % 3 === 0 ? text.repeat(4) : text }));
      const body = lines.join("\n") + "\n";
      for (let f = 0; f < 4; f++) writeFileSync(join(d, `s${f}.jsonl`), body);
      const s = new ClaudeLocalScanner(root);

      let maxLag = 0, last = Date.now();
      const iv = setInterval(() => { const t = Date.now(); maxLag = Math.max(maxLag, t - last - 10); last = t; }, 10);
      const t0 = Date.now();
      let bytes = 0, more = true;
      while (more) { const r = await s.tick(now); bytes += r.bytes; more = r.more; }
      const ms = Date.now() - t0;
      clearInterval(iv);

      const t1 = Date.now();
      const again = await s.tick(now);
      const idle = Date.now() - t1;

      console.log(`[perf] ${(bytes / 1048576).toFixed(1)} MB trong ${ms} ms (${((bytes / 1048576) / (ms / 1000)).toFixed(0)} MB/s), trễ event loop lớn nhất ${maxLag} ms; quét lại không đổi ${idle} ms`);
      expect(bytes).toBeGreaterThan(30 * 1048576);
      expect(s.summary(now).d7).toBe(12000 * 7); // 4 tệp trùng id → khử trùng lặp
      expect(ms).toBeLessThan(15_000);
      expect(maxLag).toBeLessThan(400);
      expect(again.bytes).toBe(0);
      expect(idle).toBeLessThan(250);
    } finally { rmSync(root, { recursive: true, force: true }); }
  }, 60_000);
});

import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Mốc thời gian khởi động (ms kể từ khi tiến trình bắt đầu). Chỉ ghi ra tệp khi có AGENT_ISLAND_STARTUP_OUT
 * (scripts/startup-measure.mjs); bình thường mỗi mốc chỉ là một phép gán vào object nhỏ, không I/O.
 */
const marks: Record<string, number> = {};
const out = process.env.AGENT_ISLAND_STARTUP_OUT;

export function mark(name: string): void {
  if (name in marks) return;
  marks[name] = Math.round(process.uptime() * 1000);
  if (!out) return;
  try {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out + ".tmp", JSON.stringify(marks, null, 2));
    renameSync(out + ".tmp", out);
  } catch { /* đo đạc không được làm hỏng app */ }
}

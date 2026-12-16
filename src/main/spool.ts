import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { SPOOL_FILE } from "./paths";
import type { HookEnvelope } from "../adapters/hooks";

/**
 * Đọc spool để bù sự kiện bỏ lỡ lúc app tắt, rồi xóa.
 * Đổi tên trước khi đọc để hook mới vẫn ghi được vào file mới.
 */
export function drainSpool(): HookEnvelope[] {
  if (!existsSync(SPOOL_FILE)) return [];
  const tmp = SPOOL_FILE + ".reading";
  try {
    renameSync(SPOOL_FILE, tmp);
  } catch {
    return [];
  }
  const out: HookEnvelope[] = [];
  for (const line of readFileSync(tmp, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line) as HookEnvelope); } catch { /* dòng hỏng: bỏ qua */ }
  }
  rmSync(tmp, { force: true });
  return out.sort((a, b) => a.ts - b.ts);
}

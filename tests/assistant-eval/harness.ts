import { it } from "vitest";

/**
 * Bộ EVAL offline của Trợ lý (G3). Mỗi ca = `evalCase(nhóm, mã, mô tả, thân)`: một tình huống người dùng thật, kiểm bằng
 * provider giả / CLI giả / dữ liệu dựng sẵn — KHÔNG gọi mô hình, KHÔNG tốn token, chạy trong `npm test`.
 * Đường chạy thật (có gọi mô hình, mặc định KHÔNG chạy): scripts/eval/run-real.mjs.
 * `eval-meta.test.ts` đếm số ca (≥ 40), mã không trùng, mỗi nhóm có ca — để bộ eval không teo dần.
 */
export const EVAL_GROUPS = ["agent-board", "gate", "actions", "routing", "voice", "memory", "work", "live", "stream", "privacy", "codex"] as const;
export type EvalGroup = (typeof EVAL_GROUPS)[number];

export function evalCase(group: EvalGroup, id: string, title: string, fn: () => void | Promise<void>, timeoutMs?: number): void {
  it(`[${group}] ${id}: ${title}`, fn, timeoutMs);
}

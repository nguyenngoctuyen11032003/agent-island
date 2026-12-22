/**
 * Ngân sách của một phiên điều khiển máy (D-F9): đếm bước/ảnh/thời gian và viết MỘT dòng báo cho model biết còn bao nhiêu,
 * để nó biết chốt việc thay vì bị cắt ngang giữa chừng. Thuần túy, không I/O.
 *
 * Đây là thông tin cho model, KHÔNG phải một lớp chặn mới: việc dừng khi chạm trần vẫn do chế độ làm việc (agent service) đảm nhiệm.
 * Con số mặc định phải KHỚP với trần của chế độ máy tính (COMPUTER_MIN_STEPS/COMPUTER_MIN_SHOTS trong providers/agent/service.ts).
 */

/** Trần tối thiểu của chế độ máy tính (khớp providers/agent/service.ts). */
export const CU_MIN_STEPS = 200;
export const CU_MIN_SHOTS = 150;
/** Báo động khi còn ≤ 10% bất kỳ khoản nào. */
export const BUDGET_WARN_FRACTION = 0.1;

export interface BudgetLimits { steps: number; images: number }
export interface BudgetUsage { steps: number; images: number; elapsedMs: number; totalMs: number }

/** Trần dùng cho phiên điều khiển máy từ cấu hình chế độ làm việc: lấy MAX(cấu hình, trần tối thiểu của chế độ máy tính) — giống cách agent service áp. */
export function computerBudgetLimits(maxSteps: number, maxScreenshots: number): BudgetLimits {
  const ok = (n: number) => (Number.isFinite(n) ? Math.floor(n) : 0);
  return { steps: Math.max(ok(maxSteps), CU_MIN_STEPS), images: Math.max(ok(maxScreenshots), CU_MIN_SHOTS) };
}

/** Số bước một lời gọi tốn: lô tính theo số thao tác (tối đa 8, giống toolStepCost của chế độ làm việc), còn lại 1. */
export function stepCost(tool: unknown, args: unknown): number {
  if (tool === "batch" && args && typeof args === "object") {
    const list = (args as Record<string, unknown>).actions;
    if (Array.isArray(list)) return Math.min(8, Math.max(1, list.length));
  }
  return 1;
}

const mmss = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

export interface BudgetStatus { level: "ok" | "low" | "out"; line: string }

/** Dòng ngân sách gắn vào cuối kết quả công cụ. Tiếng Anh (kết quả công cụ cho model luôn tiếng Anh). */
export function budgetStatus(u: BudgetUsage, l: BudgetLimits): BudgetStatus {
  const timeLimit = Math.max(1, u.totalMs);
  const base = `steps ${u.steps}/${l.steps}, images ${u.images}/${l.images}, time ${mmss(u.elapsedMs)}/${mmss(u.totalMs)}`;
  const left = { steps: l.steps - u.steps, images: l.images - u.images, ms: u.totalMs - u.elapsedMs };
  const out = left.steps <= 0 || left.images <= 0 || left.ms <= 0;
  if (out) {
    const what = [left.steps <= 0 ? "steps" : "", left.images <= 0 ? "images" : "", left.ms <= 0 ? "time" : ""].filter(Boolean).join(" + ");
    return { level: "out", line: `[budget EXHAUSTED (${what}): ${base}. The task is about to be stopped by the app. Do NOT start anything new: write your final report NOW in the user's language — what is done, what is NOT done, and what the user must do next.]` };
  }
  const low = left.steps <= Math.ceil(l.steps * BUDGET_WARN_FRACTION) || left.images <= Math.ceil(l.images * BUDGET_WARN_FRACTION) || left.ms <= timeLimit * BUDGET_WARN_FRACTION;
  if (low) {
    return { level: "low", line: `[budget LOW: ${base} — only ${left.steps} steps, ${left.images} images and ${mmss(left.ms)} left. Wrap up: finish the most important part, verify it, and keep enough budget to write the final report. Do not start long new sub-tasks.]` };
  }
  return { level: "ok", line: `[budget: ${base}]` };
}

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { budgetStatus, computerBudgetLimits, CU_MIN_SHOTS, CU_MIN_STEPS, stepCost } from "../../src/core/cu";

const L = { steps: 200, images: 150 };
const u = (steps: number, images: number) => ({ steps, images });

describe("ngân sách phiên (D-F9)", () => {
  it("dòng thường: nêu bước/ảnh đã dùng trên tổng, KHÔNG có hạn giờ", () => {
    expect(budgetStatus(u(12, 9), L)).toEqual({ level: "ok", line: "[budget: steps 12/200, images 9/150]" });
  });
  it("còn ≤ 10% bất kỳ khoản nào → cảnh báo LOW kèm số còn lại", () => {
    expect(budgetStatus(u(179, 10), L).level).toBe("ok"); // còn 21 bước (10,5%)
    const s = budgetStatus(u(180, 10), L); expect(s.level).toBe("low"); expect(s.line).toMatch(/budget LOW: .*only 20 steps and 140 images left/); expect(s.line).toMatch(/Wrap up/);
    expect(budgetStatus(u(10, 135), L).level).toBe("low"); // ảnh còn 15 = 10%
  });
  it("chạm trần → EXHAUSTED nêu khoản nào, bảo viết báo cáo cuối ngay bằng ngôn ngữ người dùng", () => {
    const s = budgetStatus(u(200, 10), L); expect(s.level).toBe("out"); expect(s.line).toMatch(/EXHAUSTED \(steps\)/); expect(s.line).toMatch(/final report NOW in the user's language/);
    expect(budgetStatus(u(210, 151), L).line).toMatch(/EXHAUSTED \(steps \+ images\)/);
  });
  it("trần chế độ máy tính = MAX(cấu hình, 200/150) và khớp hằng trong agent service", () => {
    expect(computerBudgetLimits(60, 40)).toEqual({ steps: 200, images: 150 });
    expect(computerBudgetLimits(300, 250)).toEqual({ steps: 300, images: 250 });
    expect(computerBudgetLimits(Number.NaN, -5)).toEqual({ steps: 200, images: 150 });
    const src = readFileSync("src/main/providers/agent/service.ts", "utf8");
    expect(src).toContain(`const COMPUTER_MIN_STEPS = ${CU_MIN_STEPS};`); expect(src).toContain(`const COMPUTER_MIN_SHOTS = ${CU_MIN_SHOTS};`);
  });
  it("stepCost: lô tính theo số thao tác (≤ 8), còn lại 1", () => {
    expect(stepCost("batch", { actions: [1, 2, 3] })).toBe(3); expect(stepCost("batch", { actions: new Array(12).fill(0) })).toBe(8);
    expect(stepCost("batch", {})).toBe(1); expect(stepCost("computer", { action: "click" })).toBe(1); expect(stepCost("batch", null)).toBe(1);
  });
});

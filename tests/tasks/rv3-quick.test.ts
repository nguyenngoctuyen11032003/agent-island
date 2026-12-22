import { describe, expect, it } from "vitest";
import { parseQuickTask } from "../../src/core/task-quick";

// Thứ năm 17/12/2026 10:00 giờ địa phương.
const NOW = new Date(2026, 11, 17, 10, 0).getTime();
const d = (y: number, mo: number, day: number, h = 0, mi = 0) => new Date(y, mo - 1, day, h, mi).getTime();

describe("rv3: thêm nhanh việc", () => {
  it("'tuần này thứ sáu 3h chiều' không để sót 'tuần này' trong tiêu đề", () => {
    const r = parseQuickTask("họp tuần này thứ sáu 3h chiều", NOW);
    expect(r).toEqual({ title: "họp", due: d(2026, 12, 18, 15, 0), hasTime: true });
  });
  it("'tuần sau thứ hai' đặt đúng thứ hai tuần sau và bỏ cụm 'tuần sau'", () => {
    const r = parseQuickTask("nộp bài tuần sau thứ hai", NOW);
    expect(r).toEqual({ title: "nộp bài", due: d(2026, 12, 21), hasTime: false });
  });
  it("ngày 29 tháng 2 (không có năm nhuận gần) không bị hiểu thành 'ngày 29' của tháng này", () => {
    const r = parseQuickTask("ngày 29 tháng 2 nộp hồ sơ", NOW);
    expect(r).toEqual({ title: "ngày 29 tháng 2 nộp hồ sơ" });
  });
  it("ngày 15 tháng 12 vẫn nhận bình thường (không đổi)", () => {
    const r = parseQuickTask("nộp thuế ngày 25 tháng 12", NOW);
    expect(r).toEqual({ title: "nộp thuế", due: d(2026, 12, 25), hasTime: false });
  });
});

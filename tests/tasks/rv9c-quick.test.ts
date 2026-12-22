import { describe, expect, it } from "vitest";
import { parseQuickTask } from "../../src/core/task-quick";

// Thứ năm 17/12/2026 10:00 giờ địa phương.
const NOW = new Date(2026, 11, 17, 10, 0).getTime();
const d = (y: number, mo: number, day: number, h = 0, mi = 0) => new Date(y, mo - 1, day, h, mi).getTime();

describe("rv9c: thêm nhanh việc", () => {
  it("'trước 5h chiều' không để sót chữ 'trước' trong tiêu đề", () => {
    const r = parseQuickTask("nộp báo cáo trước 5h chiều", NOW);
    expect(r).toEqual({ title: "nộp báo cáo", due: d(2026, 12, 17, 17, 0), hasTime: true });
  });
  it("'thứ ba 9h30 tuần này' bỏ cả 'tuần này' khỏi tiêu đề", () => {
    const r = parseQuickTask("họp nhóm thứ ba 9h30 tuần này", NOW);
    expect(r).toEqual({ title: "họp nhóm", due: d(2026, 12, 22, 9, 30), hasTime: true });
  });
  it("'tuần này thứ ba 9h30' vẫn đúng", () => {
    const r = parseQuickTask("họp nhóm tuần này thứ ba 9h30", NOW);
    expect(r).toEqual({ title: "họp nhóm", due: d(2026, 12, 22, 9, 30), hasTime: true });
  });
});

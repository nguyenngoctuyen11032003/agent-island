import { describe, expect, it } from "vitest";
import type { TaskItem } from "../../src/core/m8-types";
import { bucketOf, groupTasks, openCount, sortTasks } from "../../src/core/task-sort";

const at = (d: number, h = 0, mi = 0) => new Date(2026, 11, d, h, mi).getTime();
const NOW = at(17, 10);
const t = (id: string, o: Partial<TaskItem> = {}): TaskItem => ({ id, source: "local", title: id, done: false, createdAt: 1000, updatedAt: 1000, ...o });

describe("bucketOf", () => {
  it("hạn chỉ-ngày: hôm qua quá hạn, hôm nay là 'hôm nay' dù đã qua nửa đêm, mai là sắp tới", () => {
    expect(bucketOf({ done: false, due: at(16) }, NOW)).toBe("overdue");
    expect(bucketOf({ done: false, due: at(17) }, NOW)).toBe("today");
    expect(bucketOf({ done: false, due: at(18) }, NOW)).toBe("upcoming");
  });
  it("hạn có giờ: qua giờ là quá hạn, còn giờ hôm nay là 'hôm nay', 0h mai là sắp tới", () => {
    expect(bucketOf({ done: false, due: at(17, 9, 59) }, NOW)).toBe("overdue");
    expect(bucketOf({ done: false, due: at(17, 10, 1) }, NOW)).toBe("today");
    expect(bucketOf({ done: false, due: at(17, 23, 59) }, NOW)).toBe("today");
    expect(bucketOf({ done: false, due: at(18) }, NOW)).toBe("upcoming");
  });
  it("không hạn / xong", () => {
    expect(bucketOf({ done: false }, NOW)).toBe("none");
    expect(bucketOf({ done: true, due: at(1) }, NOW)).toBe("done");
  });
});

describe("sortTasks / groupTasks", () => {
  const list = [
    t("none-old", { createdAt: 1 }), t("up2", { due: at(20) }), t("done-old", { done: true, updatedAt: 5 }), t("today-pm", { due: at(17, 18) }),
    t("over2", { due: at(15) }), t("up1", { due: at(18) }), t("none-new", { createdAt: 9 }), t("over1", { due: at(10) }), t("today-am", { due: at(17, 11) }), t("done-new", { done: true, updatedAt: 50 }),
  ];
  it("thứ tự: quá hạn → hôm nay → sắp tới → không hạn → xong; trong nhóm theo hạn tăng dần", () => {
    expect(sortTasks(list, NOW).map((x) => x.id)).toEqual(["over1", "over2", "today-am", "today-pm", "up1", "up2", "none-new", "none-old", "done-new", "done-old"]);
  });
  it("không sửa mảng gốc, ổn định khi gọi lại", () => {
    const copy = [...list];
    const a = sortTasks(list, NOW);
    expect(list).toEqual(copy);
    expect(sortTasks(a, NOW)).toEqual(a);
  });
  it("groupTasks chỉ trả nhóm không rỗng đúng thứ tự", () => {
    expect(groupTasks(list, NOW).map((g) => [g.bucket, g.tasks.length])).toEqual([["overdue", 2], ["today", 2], ["upcoming", 2], ["none", 2], ["done", 2]]);
    expect(groupTasks([t("a", { done: true }), t("b", { due: at(18) })], NOW).map((g) => g.bucket)).toEqual(["upcoming", "done"]);
    expect(groupTasks([], NOW)).toEqual([]);
  });
  it("openCount", () => { expect(openCount(list)).toBe(8); });
});

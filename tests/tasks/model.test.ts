import { describe, expect, it } from "vitest";
import type { TaskItem } from "../../src/core/m8-types";
import {
  addTask, cleanTitle, createTask, editTask, encodeLink, focusTarget, linkOf, linkTask, makeTaskId, normalizeTask, removeTask, TASK_MAX_COUNT, tasksForEvent, tasksForFocus, toggleTask,
} from "../../src/core/task-model";

const NOW = 1_800_000_000_000;
const rnd = () => 0.5;
const task = (o: Partial<TaskItem> = {}): TaskItem => ({ id: "t1", source: "local", title: "A", done: false, createdAt: NOW, updatedAt: NOW, ...o });

describe("normalizeTask (kiểm hình dạng)", () => {
  it("chấp nhận bản hợp lệ và chỉ giữ trường đã biết", () => {
    expect(normalizeTask({ ...task({ due: NOW + 1, calendarEventId: "ev1" }), extra: "x" })).toEqual(task({ due: NOW + 1, calendarEventId: "ev1" }));
  });
  it("từ chối: không phải object, thiếu/sai kiểu trường, id rỗng, nguồn lạ, thời gian âm/NaN", () => {
    for (const bad of [null, 1, "x", [], {}, { ...task(), id: "" }, { ...task(), id: 5 }, { ...task(), source: "evil" }, { ...task(), title: 5 }, { ...task(), done: "no" }, { ...task(), createdAt: -1 }, { ...task(), updatedAt: Number.NaN }, { ...task(), due: "x" }, { ...task(), calendarEventId: "" }, { ...task(), title: "" }]) {
      expect(normalizeTask(bad)).toBeNull();
    }
  });
  it("nguồn ngoài bắt buộc có remoteId, cho phép tiêu đề rỗng", () => {
    expect(normalizeTask(task({ source: "google" }))).toBeNull();
    expect(normalizeTask(task({ source: "google", remoteId: "L/T", title: "" }))).toMatchObject({ source: "google", title: "" });
  });
  it("cắt tiêu đề quá dài, bỏ ký tự điều khiển", () => {
    expect(normalizeTask(task({ title: "x".repeat(900) }))!.title).toHaveLength(200);
    expect(normalizeTask(task({ title: "a\u0000b\nc" }))!.title).toBe("a b c");
  });
  it("id có ký tự điều khiển hoặc quá dài bị từ chối", () => {
    expect(normalizeTask(task({ id: "a\nb" }))).toBeNull();
    expect(normalizeTask(task({ id: "x".repeat(301) }))).toBeNull();
  });
});

describe("tạo/sửa/xong/xóa", () => {
  it("createTask: tiêu đề rỗng bị từ chối, id có tiền tố l_, hạn không hợp lệ bị bỏ", () => {
    expect(createTask({ title: "   " }, { now: NOW, rnd })).toBeNull();
    const t = createTask({ title: "  mua  sữa ", due: NOW + 5 }, { now: NOW, rnd })!;
    expect(t).toMatchObject({ source: "local", title: "mua sữa", done: false, due: NOW + 5, createdAt: NOW, updatedAt: NOW });
    expect(t.id).toBe(makeTaskId(NOW, rnd));
    expect(createTask({ title: "x", due: Number.NaN }, { now: NOW, rnd })!.due).toBeUndefined();
  });
  it("addTask chặn id trùng và vượt trần", () => {
    expect(addTask([task()], task())).toBeNull();
    expect(addTask([task()], task({ id: "t2" }))).toHaveLength(2);
    const full = Array.from({ length: TASK_MAX_COUNT }, (_, i) => task({ id: "i" + i }));
    expect(addTask(full, task({ id: "z" }))).toBeNull();
  });
  it("toggleTask đảo/đặt trạng thái, tăng updatedAt, không đổi mảng gốc", () => {
    const src = [task()];
    const r = toggleTask(src, "t1", NOW + 10)!;
    expect(r.task).toMatchObject({ done: true, updatedAt: NOW + 10 });
    expect(src[0]!.done).toBe(false);
    expect(toggleTask(r.tasks, "t1", NOW + 20)!.task.done).toBe(false);
    expect(toggleTask(r.tasks, "t1", NOW + 20, true)!.task.updatedAt).toBe(NOW + 10); // không đổi → không tăng
    expect(toggleTask(src, "nope", NOW)).toBeNull();
  });
  it("updatedAt luôn tăng dù đồng hồ lùi", () => {
    expect(toggleTask([task({ updatedAt: NOW + 100 })], "t1", NOW)!.task.updatedAt).toBe(NOW + 101);
  });
  it("editTask: sửa tiêu đề/hạn, null xóa hạn, rỗng bị từ chối, không đổi thì không tăng updatedAt", () => {
    const src = [task({ due: NOW + 9 })];
    expect(editTask(src, "t1", { title: " Mới " }, NOW + 5)!.task).toMatchObject({ title: "Mới", due: NOW + 9, updatedAt: NOW + 5 });
    expect(editTask(src, "t1", { due: null }, NOW + 5)!.task.due).toBeUndefined();
    expect(editTask(src, "t1", { due: 123 }, NOW + 5)!.task.due).toBe(123);
    expect(editTask(src, "t1", { title: "  " }, NOW + 5)).toBeNull();
    expect(editTask(src, "t1", { due: Number.POSITIVE_INFINITY }, NOW + 5)).toBeNull();
    expect(editTask(src, "t1", { title: "A" }, NOW + 5)!.task.updatedAt).toBe(NOW);
    expect(editTask(src, "x", { title: "B" }, NOW)).toBeNull();
  });
  it("removeTask", () => {
    expect(removeTask([task(), task({ id: "t2" })], "t1")!.tasks.map((t) => t.id)).toEqual(["t2"]);
    expect(removeTask([task()], "q")).toBeNull();
  });
  it("cleanTitle", () => {
    expect(cleanTitle(5)).toBe("");
    expect(cleanTitle("  a   b ")).toBe("a b");
  });
});

describe("liên kết sự kiện lịch / phiên focus", () => {
  it("event: lưu nguyên id; focus: tiền tố focus:; đọc ngược đúng", () => {
    const a = linkTask([task()], "t1", { kind: "event", id: "g|cal|ev1" })!;
    expect(a.task.calendarEventId).toBe("g|cal|ev1");
    expect(linkOf(a.task)).toEqual({ kind: "event", id: "g|cal|ev1" });
    const b = linkTask(a.tasks, "t1", { kind: "focus", id: "s-42" })!;
    expect(b.task.calendarEventId).toBe("focus:s-42");
    expect(linkOf(b.task)).toEqual({ kind: "focus", id: "s-42" });
    expect(linkTask(b.tasks, "t1", null)!.task.calendarEventId).toBeUndefined();
    expect(linkOf(task())).toBeNull();
  });
  it("liên kết KHÔNG đổi updatedAt (chỉ ở máy này, không đẩy lên nguồn ngoài)", () => {
    expect(linkTask([task()], "t1", { kind: "event", id: "e" })!.task.updatedAt).toBe(NOW);
  });
  it("từ chối id rỗng/quá dài, id sự kiện giả dạng focus:", () => {
    expect(encodeLink({ kind: "event", id: "" })).toBeNull();
    expect(encodeLink({ kind: "event", id: "focus:1" })).toBeNull();
    expect(encodeLink({ kind: "focus", id: "x".repeat(800) })).toBeNull();
    expect(linkTask([task()], "t1", { kind: "event", id: "" })).toBeNull();
    expect(linkTask([task()], "zz", null)).toBeNull();
  });
  it("tra cứu theo sự kiện/phiên và dữ liệu cho module focus", () => {
    const ts = [task({ id: "a", calendarEventId: "E" }), task({ id: "b", calendarEventId: "focus:S" }), task({ id: "c" })];
    expect(tasksForEvent(ts, "E").map((t) => t.id)).toEqual(["a"]);
    expect(tasksForFocus(ts, "S").map((t) => t.id)).toEqual(["b"]);
    expect(focusTarget(task({ id: "a", title: "Báo cáo" }))).toEqual({ task: "Báo cáo", taskId: "a" });
  });
});

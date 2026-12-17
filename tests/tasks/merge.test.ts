import { describe, expect, it } from "vitest";
import type { TaskItem } from "../../src/core/m8-types";
import { isDirty, markPushed, mergeSource } from "../../src/core/task-merge";

const G = (rid: string, o: Partial<TaskItem> = {}): TaskItem => ({ id: `google:${rid}`, source: "google", remoteId: rid, title: rid, done: false, createdAt: 100, updatedAt: 100, ...o });
const L = (id: string, o: Partial<TaskItem> = {}): TaskItem => ({ id, source: "local", title: id, done: false, createdAt: 100, updatedAt: 100, ...o });
const run = (local: TaskItem[], remote: TaskItem[], base: Record<string, number> = {}, o: { complete?: boolean; hidden?: string[] } = {}) =>
  mergeSource({ source: "google", local, remote, base, complete: o.complete ?? true, hidden: new Set(o.hidden ?? []) });
const ids = (r: { tasks: TaskItem[] }) => r.tasks.map((t) => t.id).sort();

describe("mergeSource: kéo về", () => {
  it("việc mới ở xa được thêm, id = <nguồn>:<remoteId>, base ghi nhận; việc cục bộ khác nguồn không đụng", () => {
    const r = run([L("l1")], [G("a")]);
    expect(ids(r)).toEqual(["google:a", "l1"]);
    expect(r.base["google:a"]).toBe(100);
    expect(r.changed).toBe(true);
    expect(r.pushes).toEqual([]);
  });
  it("cục bộ sạch, xa đổi nội dung → lấy bản xa, giữ liên kết và createdAt cục bộ", () => {
    const local = [G("a", { calendarEventId: "EV", createdAt: 7 })];
    const r = run(local, [G("a", { title: "Đổi tên", done: true, updatedAt: 200 })], { "google:a": 100 });
    expect(r.tasks[0]).toMatchObject({ title: "Đổi tên", done: true, updatedAt: 200, calendarEventId: "EV", createdAt: 7 });
    expect(r.base["google:a"]).toBe(200);
    expect(r.pushes).toEqual([]);
  });
  it("giống hệt thì không đổi gì", () => {
    const r = run([G("a")], [G("a")], { "google:a": 100 });
    expect(r.changed).toBe(false);
    expect(r.pushes).toEqual([]);
  });
  it("remote trùng remoteId chỉ nhận một, phần tử sai nguồn bị bỏ", () => {
    const r = run([], [G("a"), G("a", { title: "dup" }), { ...G("b"), source: "microsoft" }]);
    expect(ids(r)).toEqual(["google:a"]);
    expect(r.tasks[0]!.title).toBe("a");
  });
  it("việc người dùng đã xóa (hidden) không được nhập lại", () => {
    const r = run([], [G("a"), G("b")], {}, { hidden: ["a"] });
    expect(ids(r)).toEqual(["google:b"]);
  });
});

describe("mergeSource: xung đột và đẩy lên", () => {
  it("cục bộ chưa đồng bộ và MỚI hơn → giữ cục bộ, đưa vào pushes", () => {
    const l = G("a", { done: true, updatedAt: 300 });
    const r = run([l], [G("a", { updatedAt: 200 })], { "google:a": 100 });
    expect(r.tasks[0]!.done).toBe(true);
    expect(r.pushes.map((t) => t.id)).toEqual(["google:a"]);
  });
  it("cục bộ chưa đồng bộ nhưng xa MỚI hơn → xa thắng, không đẩy", () => {
    const r = run([G("a", { done: true, updatedAt: 150 })], [G("a", { title: "xa", updatedAt: 200 })], { "google:a": 100 });
    expect(r.tasks[0]).toMatchObject({ title: "xa", done: false, updatedAt: 200 });
    expect(r.pushes).toEqual([]);
  });
  it("bằng thời điểm mà nội dung khác → cục bộ thắng", () => {
    const r = run([G("a", { done: true, updatedAt: 200 })], [G("a", { updatedAt: 200 })], { "google:a": 100 });
    expect(r.tasks[0]!.done).toBe(true);
    expect(r.pushes).toHaveLength(1);
  });
  it("thiếu base (mất tệp) coi như chưa đồng bộ: so thời điểm", () => {
    expect(isDirty({ id: "x", updatedAt: 1 }, {})).toBe(true);
    const r = run([G("a", { done: true, updatedAt: 300 })], [G("a", { updatedAt: 200 })], {});
    expect(r.pushes).toHaveLength(1);
  });
  it("markPushed ghi base, dùng mốc của nguồn nếu mới hơn", () => {
    const l = [G("a", { updatedAt: 300 })];
    const a = markPushed(l, {}, "google:a");
    expect(a.base["google:a"]).toBe(300);
    const b = markPushed(l, {}, "google:a", 999);
    expect(b.tasks[0]!.updatedAt).toBe(999);
    expect(b.base["google:a"]).toBe(999);
    expect(isDirty(b.tasks[0]!, b.base)).toBe(false);
    expect(markPushed(l, {}, "google:a", 5).tasks[0]!.updatedAt).toBe(300);
  });
});

describe("mergeSource: việc biến mất ở phía xa", () => {
  it("cục bộ sạch + danh sách đầy đủ → xóa theo", () => {
    const r = run([G("a"), G("b")], [G("b")], { "google:a": 100, "google:b": 100 });
    expect(ids(r)).toEqual(["google:b"]);
    expect(r.removed).toEqual(["google:a"]);
    expect(r.base["google:a"]).toBeUndefined();
  });
  it("cục bộ CHƯA đồng bộ → KHÔNG xóa, tách thành việc cục bộ (mất remoteId)", () => {
    const r = run([G("a", { done: true, updatedAt: 500, calendarEventId: "E" })], [], { "google:a": 100 });
    expect(r.tasks).toHaveLength(1);
    expect(r.tasks[0]).toMatchObject({ id: "google:a", source: "local", done: true, calendarEventId: "E" });
    expect("remoteId" in r.tasks[0]!).toBe(false);
    expect(r.detached).toEqual(["google:a"]);
    expect(r.pushes).toEqual([]);
  });
  it("việc hoàn toàn cục bộ (source local) không bao giờ bị xóa bởi đồng bộ", () => {
    const r = run([L("mine")], [], {});
    expect(ids(r)).toEqual(["mine"]);
  });
  it("danh sách xa bị cắt (complete=false) → giữ mọi thứ không thấy", () => {
    const r = run([G("a"), G("b", { updatedAt: 900 })], [], { "google:a": 100, "google:b": 100 }, { complete: false });
    expect(ids(r)).toEqual(["google:a", "google:b"]);
    expect(r.removed).toEqual([]);
    expect(r.detached).toEqual([]);
  });
  it("xa trả danh sách rỗng và đầy đủ với mọi việc đã đồng bộ → xóa hết (chính xác theo định nghĩa)", () => {
    expect(run([G("a")], [], { "google:a": 100 }).tasks).toEqual([]);
  });
  it("không sửa đầu vào", () => {
    const local = [G("a")];
    const base = { "google:a": 100 };
    const snap = JSON.stringify([local, base]);
    run(local, [], base);
    expect(JSON.stringify([local, base])).toBe(snap);
  });
});

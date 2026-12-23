import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { TaskItem } from "../../src/core/m8-types";
import { TASK_MAX_COUNT } from "../../src/core/task-model";
import { createTaskStore, emptyFile, parseTaskFile, TASKS_FILE_MAX_BYTES } from "../../src/main/tasks/store";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-tasks-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
const t = (id: string, o: Partial<TaskItem> = {}): TaskItem => ({ id, source: "local", title: id, done: false, createdAt: 1, updatedAt: 1, ...o });
const corrupt = () => readdirSync(dir).filter((n) => n.includes(".corrupt-"));

describe("tasks.json", () => {
  it("chưa có tệp → rỗng, không tạo tệp", () => {
    const s = createTaskStore({ path: join(dir, "tasks.json") });
    expect(s.load()).toEqual(emptyFile());
    expect(existsSync(join(dir, "tasks.json"))).toBe(false);
  });
  it("ghi rồi đọc lại bằng store mới (cả base/hidden/syncedAt); không để lại tệp tạm", () => {
    const path = join(dir, "sub", "tasks.json");
    const s = createTaskStore({ path });
    const f = s.load();
    f.tasks = [t("a", { due: 5, calendarEventId: "E" })];
    f.base = { a: 1 };
    f.hidden = ["google:x|y"];
    f.syncedAt = { google: 99 };
    expect(s.save(f)).toBe(true);
    expect(createTaskStore({ path }).load()).toEqual({ version: 1, tasks: f.tasks, base: { a: 1 }, hidden: ["google:x|y"], syncedAt: { google: 99 } });
    expect(readdirSync(join(dir, "sub"))).toEqual(["tasks.json"]);
  });
  it("load trả bản sao: sửa không ảnh hưởng bộ nhớ cho tới khi save", () => {
    const s = createTaskStore({ path: join(dir, "tasks.json") });
    s.load().tasks.push(t("x"));
    expect(s.load().tasks).toEqual([]);
  });
  it("JSON hỏng → đổi tên .corrupt-<ms>, bắt đầu rỗng, không ghi đè bản hỏng", () => {
    const path = join(dir, "tasks.json");
    writeFileSync(path, "{ không phải json");
    const s = createTaskStore({ path, now: () => 777 });
    expect(s.load().tasks).toEqual([]);
    expect(existsSync(path)).toBe(false);
    expect(corrupt()).toEqual(["tasks.json.corrupt-777"]);
    expect(readFileSync(join(dir, "tasks.json.corrupt-777"), "utf8")).toBe("{ không phải json");
  });
  it("hình dạng sai (không phải object/ thiếu tasks / version lạ) → cách ly", () => {
    for (const [i, body] of ["[]", "123", '{"version":1}', '{"version":2,"tasks":[]}', "null"].entries()) {
      const path = join(dir, `t${i}.json`);
      writeFileSync(path, body);
      expect(createTaskStore({ path, now: () => i }).load().tasks).toEqual([]);
    }
    expect(corrupt()).toHaveLength(5);
  });
  it("tệp vượt trần kích thước → cách ly, không đọc", () => {
    const path = join(dir, "tasks.json");
    writeFileSync(path, JSON.stringify({ version: 1, tasks: [], pad: "x".repeat(TASKS_FILE_MAX_BYTES) }));
    expect(createTaskStore({ path, now: () => 1 }).load().tasks).toEqual([]);
    expect(corrupt()).toHaveLength(1);
  });
  it("phần tử hỏng bị bỏ, phần tử tốt giữ; bản gốc được sao lưu .corrupt", () => {
    const path = join(dir, "tasks.json");
    writeFileSync(path, JSON.stringify({ version: 1, tasks: [t("ok"), { id: 5 }, null, t("ok"), t("bad", { title: "" }), t("g", { source: "google" })], base: { ok: 3, zzz: 4, g: "x" } }));
    const s = createTaskStore({ path, now: () => 5 });
    const f = s.load();
    expect(f.tasks.map((x) => x.id)).toEqual(["ok"]);
    expect(f.base).toEqual({ ok: 3 }); // base của việc không tồn tại / sai kiểu bị bỏ
    expect(corrupt()).toEqual(["tasks.json.corrupt-5"]);
    expect(existsSync(path)).toBe(true);
  });
  it("trần số việc khi đọc", () => {
    const tasks = Array.from({ length: TASK_MAX_COUNT + 50 }, (_, i) => t("i" + i));
    const r = parseTaskFile({ version: 1, tasks })!;
    expect(r.file.tasks).toHaveLength(TASK_MAX_COUNT);
    expect(r.dropped).toBe(50);
  });
  it("save từ chối khi quá trần kích thước (không ghi tệp)", () => {
    const path = join(dir, "tasks.json");
    const s = createTaskStore({ path });
    const f = s.load();
    f.base = Object.fromEntries(Array.from({ length: 80_000 }, (_, i) => ["k".repeat(30) + i, 1]));
    expect(s.save(f)).toBe(false);
    expect(existsSync(path)).toBe(false);
  });
  it("ghi lỗi (thư mục là một tệp) → false, không ném", () => {
    writeFileSync(join(dir, "blocker"), "x");
    const s = createTaskStore({ path: join(dir, "blocker", "tasks.json") });
    expect(s.save(s.load())).toBe(false);
  });
});

describe("đĩa lỗi hoặc tệp bị khóa", () => {
  it("ghi lỗi → bản trong bộ nhớ KHÔNG đổi (báo hỏng thì việc không được hiện như đã lưu rồi biến mất)", () => {
    const path = join(dir, "tasks.json");
    const s = createTaskStore({ path });
    const f = s.load(); f.tasks = [t("a")]; expect(s.save(f)).toBe(true);
    mkdirSync(`${path}.tmp`);
    const g = s.load(); g.tasks = []; expect(s.save(g)).toBe(false);
    expect(s.load().tasks).toHaveLength(1); expect(s.lastError()).toBe("disk");
    rmSync(`${path}.tmp`, { recursive: true });
    expect(s.save(g)).toBe(true); expect(s.lastError()).toBeNull();
  });
});

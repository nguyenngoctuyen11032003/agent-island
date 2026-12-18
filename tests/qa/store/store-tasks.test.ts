import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { TaskItem } from "../../../src/core/m8-types";
import { recentRecoveries, resetRecoveries } from "../../../src/main/safe-fs";
import { createTaskStore } from "../../../src/main/tasks/store";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-qa-tasks-")); resetRecoveries(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); resetRecoveries(); });
const t = (id: string): TaskItem => ({ id, source: "local", title: `việc ${id}`, done: false, createdAt: 1, updatedAt: 1 });

describe("tasks store + safe-fs", () => {
  it("cắt cụt ở nhiều vị trí → khôi phục từ .bak (log nói rõ), không mất cả danh sách", () => {
    const path = join(dir, "tasks.json");
    const s = createTaskStore({ path, now: () => 5 });
    const f = s.load(); f.tasks = [t("a")]; s.save(f);
    f.tasks = [t("a"), t("b")]; s.save(f);
    const full = readFileSync(path), bak = readFileSync(`${path}.bak`);
    for (let k = 0; k < full.length; k += 7) {
      writeFileSync(path, full.subarray(0, k)); writeFileSync(`${path}.bak`, bak); resetRecoveries();
      const logs: string[] = [];
      const again = createTaskStore({ path, now: () => 77, log: (m) => logs.push(m) });
      expect(again.load().tasks.map((x) => x.id), `cắt ${k}`).toEqual(["a"]);
      expect(logs.join("|")).toContain("khôi phục từ bản sao lưu");
      expect(recentRecoveries()[0]).toMatchObject({ label: "tasks", kind: "restored" });
    }
    expect(readdirSync(dir).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });
  it("hỏng và không có .bak: rỗng, bản gốc giữ ở .corrupt-<ms> (hành vi cũ), báo lost", () => {
    const path = join(dir, "tasks.json"); writeFileSync(path, "{ hỏng");
    const logs: string[] = [];
    expect(createTaskStore({ path, now: () => 9, log: (m) => logs.push(m) }).load().tasks).toEqual([]);
    expect(readFileSync(`${path}.corrupt-9`, "utf8")).toBe("{ hỏng");
    expect(recentRecoveries()[0]).toMatchObject({ kind: "lost" });
    expect(logs[0]).toContain(".corrupt-9");
  });
  it("phần tử hỏng bị bỏ nhưng phần còn lại giữ; bản gốc được SAO sang .corrupt-<ms> (hành vi cũ), không báo 'khôi phục'", () => {
    const path = join(dir, "tasks.json");
    writeFileSync(path, JSON.stringify({ version: 1, tasks: [t("a"), { rác: true }], base: {}, hidden: [], syncedAt: {} }));
    const s = createTaskStore({ path, now: () => 3 });
    expect(s.load().tasks.map((x) => x.id)).toEqual(["a"]);
    expect(readdirSync(dir).some((n) => n === "tasks.json.corrupt-3")).toBe(true);
    expect(recentRecoveries()).toEqual([]);
  });
});

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createReminderStore } from "../../../src/main/remind/store";
import { recentRecoveries, resetRecoveries } from "../../../src/main/safe-fs";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-qa-rmd-")); resetRecoveries(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); resetRecoveries(); });
const rem = (id: string) => ({ id, text: `nhắc ${id}`, trigger: { kind: "time" as const, at: 5000 }, createdAt: 1 });

describe("kho lời nhắc + safe-fs (fs thật)", () => {
  it("cắt cụt ở nhiều vị trí → nạp lại bản sao lưu; báo; file chính được sửa; bản hỏng giữ ở .corrupt-<ms>", () => {
    const file = join(dir, "reminders.json");
    const s = createReminderStore({ file, now: () => 1 });
    s.add(rem("a")); s.add(rem("b"));
    const full = readFileSync(file), bak = readFileSync(`${file}.bak`);
    expect(JSON.parse(bak.toString("utf8")).items).toHaveLength(1);
    for (let k = 0; k < full.length; k += 9) {
      writeFileSync(file, full.subarray(0, k)); writeFileSync(`${file}.bak`, bak); resetRecoveries();
      const r = createReminderStore({ file, now: () => 77 });
      expect(r.list().map((x) => x.id), `cắt ${k}`).toEqual(["a"]);
      expect(recentRecoveries()[0]).toMatchObject({ label: "remind", kind: "restored" });
      expect(JSON.parse(readFileSync(file, "utf8")).items).toHaveLength(1);
      expect(existsSync(`${file}.corrupt-77`)).toBe(true);
    }
    expect(readdirSync(dir).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });
  it("không có .bak và hỏng: rỗng, báo lost, bản hỏng ở .corrupt-<ms> (hành vi cũ giữ nguyên)", () => {
    const file = join(dir, "reminders.json"); writeFileSync(file, "{ hỏng");
    expect(createReminderStore({ file, now: () => 9 }).list()).toEqual([]);
    expect(readFileSync(`${file}.corrupt-9`, "utf8")).toBe("{ hỏng");
    expect(recentRecoveries()[0]).toMatchObject({ kind: "lost" });
  });
});

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FOCUS_FILE, openFocusStore } from "../../../src/main/focus/store";
import { recentRecoveries, resetRecoveries } from "../../../src/main/safe-fs";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-qa-focus-")); resetRecoveries(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); resetRecoveries(); });
const NOW = new Date(2026, 5, 10, 9, 0, 0).getTime();
const day = (ms: number) => ({ ms, sessions: 1, tasks: {} });

describe("focus store + safe-fs (fs thật)", () => {
  it("ghi nguyên tử, lần 2 có .bak; file cụt ở nhiều vị trí → nạp lại bản trước; bản hỏng giữ ở .corrupt-<ms>", () => {
    const file = join(dir, FOCUS_FILE);
    const s = openFocusStore(dir, undefined, () => NOW);
    s.log = { v: 1, days: { "2026-06-09": day(60_000) } } as never; expect(s.save()).toBe(true);
    s.log = { v: 1, days: { "2026-06-09": day(60_000), "2026-06-10": day(120_000) } } as never; expect(s.save()).toBe(true);
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    const full = readFileSync(file), bak = readFileSync(`${file}.bak`);
    for (let k = 0; k < full.length; k += 5) {
      writeFileSync(file, full.subarray(0, k)); writeFileSync(`${file}.bak`, bak); resetRecoveries();
      const r = openFocusStore(dir, undefined, () => NOW);
      expect(Object.keys(r.log.days), `cắt ${k}`).toEqual(["2026-06-09"]);
      expect(r.corruptBackup).toBe(`${file}.corrupt-${NOW}`);
      expect(recentRecoveries()[0]).toMatchObject({ label: "focus", kind: "restored", from: "bak" });
    }
  });
  it("hỏng và không có .bak: rỗng, bản hỏng ở .corrupt, báo lost; lưu tiếp bình thường", () => {
    const file = join(dir, FOCUS_FILE); writeFileSync(file, "{không phải json");
    const s = openFocusStore(dir, undefined, () => NOW);
    expect(s.log.days).toEqual({});
    expect(readFileSync(`${file}.corrupt-${NOW}`, "utf8")).toBe("{không phải json");
    expect(recentRecoveries()[0]).toMatchObject({ kind: "lost" });
    expect(s.save()).toBe(true); expect(existsSync(file)).toBe(true);
  });
});

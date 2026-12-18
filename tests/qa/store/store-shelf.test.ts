import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SHELF_SETTINGS } from "../../../src/core/m8-types";
import { recentRecoveries, resetRecoveries } from "../../../src/main/safe-fs";
import { ShelfStore, type Clock } from "../../../src/main/shelf/store";

const clock: Clock = { now: () => 1_700_000_000_000, setTimeout: () => 0, clearTimeout: () => {} };
let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-qa-shelf-")); resetRecoveries(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); resetRecoveries(); });
const mk = () => new ShelfStore({ file: join(dir, "shelf.json"), settings: () => ({ ...DEFAULT_SHELF_SETTINGS }), clock });
const src = (n: string) => { mkdirSync(join(dir, "src"), { recursive: true }); const p = join(dir, "src", n); writeFileSync(p, "x"); return p; };

describe("kệ thả + safe-fs", () => {
  it("ghi nguyên tử + .bak (trước đây ghi thẳng); cắt cụt ở nhiều vị trí → nạp lại mục của bản trước", async () => {
    const file = join(dir, "shelf.json");
    const s = mk();
    await s.add([src("a.txt")]); await s.add([src("b.txt")]);
    const full = readFileSync(file), bak = readFileSync(`${file}.bak`);
    expect(JSON.parse(bak.toString("utf8"))).toHaveLength(1);
    for (let k = 0; k < full.length; k += 17) {
      writeFileSync(file, full.subarray(0, k)); writeFileSync(`${file}.bak`, bak); resetRecoveries();
      expect(mk().list().map((i) => i.name), `cắt ${k}`).toEqual(["a.txt"]);
      expect(recentRecoveries()[0]).toMatchObject({ label: "shelf", kind: "restored" });
    }
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });
  it("chưa có file: kệ trống, không báo; hỏng không .bak: kệ trống + báo lost", () => {
    expect(mk().list()).toEqual([]); expect(recentRecoveries()).toEqual([]);
    writeFileSync(join(dir, "shelf.json"), "[{ hỏng");
    expect(mk().list()).toEqual([]);
    expect(recentRecoveries()[0]).toMatchObject({ kind: "lost" });
  });
});

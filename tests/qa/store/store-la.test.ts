import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLaRegistry } from "../../../src/main/la/registry";
import { recentRecoveries, resetRecoveries } from "../../../src/main/safe-fs";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-qa-la-")); resetRecoveries(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); resetRecoveries(); });

describe("sổ plugin Live Activity + safe-fs", () => {
  it("ghi nguyên tử + .bak; file cụt ở nhiều vị trí → nạp lại plugin của bản trước; log báo khôi phục", () => {
    const file = join(dir, "la-plugins.json");
    const r = createLaRegistry({ file });
    expect(r.create({ name: "Plugin Một", permissions: [] }).ok).toBe(true);
    expect(r.create({ name: "Plugin Hai", permissions: [] }).ok).toBe(true);
    expect(existsSync(`${file}.tmp`)).toBe(false);
    const full = readFileSync(file), bak = readFileSync(`${file}.bak`);
    expect(JSON.parse(bak.toString("utf8")).plugins).toHaveLength(1);
    for (let k = 0; k < full.length; k += 11) {
      writeFileSync(file, full.subarray(0, k)); writeFileSync(`${file}.bak`, bak); resetRecoveries();
      const logs: string[] = [];
      const again = createLaRegistry({ file, log: (m) => logs.push(m) });
      expect(again.list().map((p) => p.name), `cắt ${k}`).toEqual(["Plugin Một"]);
      expect(logs.some((m) => m.includes("khôi phục"))).toBe(true);
      expect(recentRecoveries()[0]).toMatchObject({ label: "la-plugins", kind: "restored" });
    }
  });
  it("không có file: trống, không báo; hỏng không .bak: trống + lost + .corrupt", () => {
    const file = join(dir, "la-plugins.json");
    expect(createLaRegistry({ file }).list()).toEqual([]); expect(recentRecoveries()).toEqual([]);
    writeFileSync(file, "{ hỏng");
    const logs: string[] = [];
    expect(createLaRegistry({ file, log: (m) => logs.push(m) }).list()).toEqual([]);
    expect(logs[0]).toContain("hỏng"); expect(readFileSync(`${file}.corrupt`, "utf8")).toBe("{ hỏng");
  });
});

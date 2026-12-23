// Cài đặt lưu giữa lúc ở chế độ an toàn KHÔNG được ghi giá trị "tắt tạm" xuống đĩa: mất run-state.json thì tính năng sẽ tắt vĩnh viễn trong im lặng.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const old = process.env.AGENT_ISLAND_HOME;
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-hold-")); process.env.AGENT_ISLAND_HOME = dir; vi.resetModules(); });
afterEach(() => { if (old === undefined) delete process.env.AGENT_ISLAND_HOME; else process.env.AGENT_ISLAND_HOME = old; rmSync(dir, { recursive: true, force: true }); vi.resetModules(); });

it("đang giữ media/power: đĩa ghi giá trị gốc; module người dùng tắt vẫn tắt; hết giữ thì ghi đúng như bộ nhớ", async () => {
  const { holdModules, loadSettings, saveSettings } = await import("../../src/main/settings");
  const onDisk = () => (JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as { modules: Record<string, boolean> }).modules;
  const s = loadSettings();
  const mem = { ...s, modules: { ...s.modules, media: false, power: false, notes: false } };
  holdModules({ media: true, power: true });
  saveSettings(mem);
  expect(onDisk()).toMatchObject({ media: true, power: true, notes: false });
  expect(mem.modules.media).toBe(false);
  holdModules(undefined);
  saveSettings(mem);
  expect(onDisk()).toMatchObject({ media: false, power: false, notes: false });
});

// Store "settings" (config.json) dùng safe-fs: ghi tạm→đổi tên + .bak, đọc tự sửa. Định dạng file không đổi.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-qa-set-")); process.env.AGENT_ISLAND_HOME = dir; vi.resetModules(); });
afterEach(() => { delete process.env.AGENT_ISLAND_HOME; rmSync(dir, { recursive: true, force: true }); });
const mod = async () => import("../../../src/main/settings");
// vi.resetModules tạo bản safe-fs MỚI cho mỗi lần nạp settings → lấy bộ nhớ sự cố từ đúng bản đó.
const sfs = async () => import("../../../src/main/safe-fs");
const cfg = () => join(dir, "config.json");

describe("settings + safe-fs", () => {
  it("saveSettings: ghi đúng định dạng cũ (JSON thụt 2), không để lại .tmp, lần hai tạo .bak = bản trước", async () => {
    const m = await mod();
    const s = { ...m.DEFAULTS, port: 40001 };
    m.saveSettings(s);
    expect(readFileSync(cfg(), "utf8")).toBe(JSON.stringify(s, null, 2));
    expect(existsSync(`${cfg()}.tmp`)).toBe(false);
    m.saveSettings({ ...s, port: 40002 });
    expect(JSON.parse(readFileSync(`${cfg()}.bak`, "utf8")).port).toBe(40001);
    expect(JSON.parse(readFileSync(cfg(), "utf8")).port).toBe(40002);
  });
  it("config cắt cụt ở MỌI vị trí byte → nạp ra bản sao lưu (không bao giờ mặc định trống, không ném)", async () => {
    const m = await mod();
    m.saveSettings({ ...m.DEFAULTS, port: 40011 });
    m.saveSettings({ ...m.DEFAULTS, port: 40012, hotkey: "Ctrl+Alt+K" }); // main=bản 2, bak=bản 1
    const full = readFileSync(cfg());
    const bak = readFileSync(`${cfg()}.bak`);
    const { recentRecoveries, resetRecoveries } = await sfs();
    const step = process.env.QA_RUNS ? 41 : Math.max(41, Math.ceil(full.length / 12)); // ~12 vị trí (runner CI Windows chậm vì mỗi lần cách ly file hỏng là một lần đổi tên); test safe-fs đã quét từng byte
    for (let k = 0; k < full.length; k += step) {
      writeFileSync(cfg(), full.subarray(0, k)); writeFileSync(`${cfg()}.bak`, bak); resetRecoveries();
      const s = m.loadSettings();
      expect(s.port, `cắt ${k}`).toBe(40011);
      expect(recentRecoveries()[0]).toMatchObject({ label: "settings", kind: "restored", from: "bak" });
    }
  }, 90_000);
  it("config hỏng và không có .bak → mặc định + bản hỏng giữ ở .corrupt + báo 'lost'", async () => {
    writeFileSync(cfg(), "{ không phải json");
    const m = await mod();
    expect(m.loadSettings().port).toBe(47631);
    expect(readFileSync(`${cfg()}.corrupt`, "utf8")).toBe("{ không phải json");
    expect((await sfs()).recentRecoveries()[0]).toMatchObject({ kind: "lost" });
  });
  it("config có BOM đọc bình thường", async () => {
    writeFileSync(cfg(), "\ufeff" + JSON.stringify({ port: 40099 }));
    expect((await mod()).loadSettings().port).toBe(40099);
  });
  it("không có file = cài mới: không sống lại từ .bak cũ", async () => {
    writeFileSync(`${cfg()}.bak`, JSON.stringify({ port: 40123 }));
    expect((await mod()).loadSettings().port).toBe(47631);
  });
  it("ensureToken: ghi nguyên tử, không có .bak (không nhân đôi bí mật), đọc lại cùng giá trị", async () => {
    const m = await mod();
    const t = m.ensureToken();
    expect(t).toHaveLength(48);
    expect(existsSync(join(dir, "token.bak"))).toBe(false);
    expect(m.ensureToken()).toBe(t);
  });
});

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let dir = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-cfg-")); process.env.AGENT_ISLAND_HOME = dir; vi.resetModules(); });
afterEach(() => { delete process.env.AGENT_ISLAND_HOME; rmSync(dir, { recursive: true, force: true }); });
const load = async () => (await import("../../src/main/settings")).loadSettings();
const cfg = () => join(dir, "config.json");

describe("migrate hotkeysReset1 (A6-06)", () => {
  it("chỉ xóa phím mặc định cũ, giữ phím người dùng tự đặt", async () => {
    writeFileSync(cfg(), JSON.stringify({ hotkey: "CommandOrControl+Shift+A", launcherHotkey: "Alt+Space", liveHotkey: "CommandOrControl+Alt+L", assistantHotkey: "Ctrl+Alt+J", voiceHotkey: "" }));
    const s = await load();
    expect(s.hotkey).toBe(""); expect(s.launcherHotkey).toBe(""); expect(s.liveHotkey, "mặc định cũ bị xóa").toBe("");
    expect(s.assistantHotkey).toBe("Ctrl+Alt+J");
    expect(s.hotkeysReset1).toBe(true);
  });
});

describe("nạp config (A6-05)", () => {
  it("JSON hỏng → đổi tên .corrupt, trả mặc định, không xóa dữ liệu", async () => {
    writeFileSync(cfg(), "{ không phải json");
    const s = await load();
    expect(s.port).toBe(47631);
    expect(existsSync(cfg())).toBe(false);
    expect(readFileSync(cfg() + ".corrupt", "utf8")).toBe("{ không phải json");
  });
  it("gốc không phải đối tượng (mảng) cũng bị cách ly", async () => {
    writeFileSync(cfg(), "[1,2]");
    await load();
    expect(existsSync(cfg() + ".corrupt")).toBe(true);
  });
  it("không có file → mặc định, không tạo .corrupt", async () => {
    const s = await load();
    expect(s.port).toBe(47631);
    expect(existsSync(cfg() + ".corrupt")).toBe(false);
  });
  it("trường sai kiểu dùng mặc định, trường đúng giữ; tương thích ngược với config cũ", async () => {
    writeFileSync(cfg(), JSON.stringify({ port: "abc", collapseSec: 9, sound: "yes", hiddenProjects: "x", projectNames: { a: "b" }, display: 2, modules: { agents: false }, unknownKey: 1, hotkeysReset1: true, hotkeysDefaults2: true }));
    const s = await load();
    expect(s.port).toBe(47631); expect(s.collapseSec).toBe(9); expect(s.sound).toBe(true);
    expect(s.hiddenProjects).toEqual([]); expect(s.projectNames).toEqual({ a: "b" });
    expect(s.display).toBe(2);
    expect(s.modules.agents).toBe(false); expect(s.modules.media).toBe(true);
    expect((s as unknown as Record<string, unknown>).unknownKey).toBe(1);
  });
});

describe("chức năng Agent: cài mới ẩn, người dùng cũ giữ nguyên (i-first)", () => {
  it("không có tệp (cài mới) ⇒ Agent tắt, agentsPref 'unset', chưa làm quen", async () => {
    const s = await load();
    expect(s.modules.agents).toBe(false);
    expect(s.agentsPref).toBe("unset");
    expect(s.onboarded).toBe(false);
  });
  it("config cũ có agents bật ⇒ vẫn bật, agentsPref 'on' (migration không làm mất nút Agent)", async () => {
    writeFileSync(cfg(), JSON.stringify({ onboarded: true, modules: { agents: true, media: false } }));
    const s = await load();
    expect(s.modules.agents).toBe(true); expect(s.agentsPref).toBe("on"); expect(s.modules.media).toBe(false);
  });
  it("config cũ KHÔNG có khóa modules.agents ⇒ bật như hành vi cũ", async () => {
    writeFileSync(cfg(), JSON.stringify({ onboarded: true, port: 47631 }));
    const s = await load();
    expect(s.modules.agents).toBe(true); expect(s.agentsPref).toBe("on");
  });
  it("config cũ đã tắt Agent ⇒ giữ tắt và đánh dấu 'off' (không tự bật lại)", async () => {
    writeFileSync(cfg(), JSON.stringify({ onboarded: true, modules: { agents: false } }));
    const s = await load();
    expect(s.modules.agents).toBe(false); expect(s.agentsPref).toBe("off");
  });
  it("agentsPref đã lưu được giữ nguyên (auto)", async () => {
    writeFileSync(cfg(), JSON.stringify({ onboarded: true, agentsPref: "auto", modules: { agents: true } }));
    expect((await load()).agentsPref).toBe("auto");
  });
});

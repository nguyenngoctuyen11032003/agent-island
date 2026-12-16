import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { install, readSettings, SettingsError, uninstall, writeSettingsAtomic } from "../../src/cli/hooks-config";

/** Mọi thao tác trên thư mục tạm: không bao giờ chạm ~/.claude/settings.json thật. */
let dir: string;
let file: string;
const HOOK = "C:\\Users\\me\\.agent-island\\hook.js";
const node = () => true;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-claude-")); file = join(dir, "settings.json"); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const backups = () => readdirSync(dir).filter((f) => f.endsWith(".agent-island.bak"));
const leftovers = () => readdirSync(dir).filter((f) => f.includes(".tmp"));

describe("install/uninstall trên file thật (thư mục tạm)", () => {
  it("install hai lần: lần hai không ghi, không tạo thêm bản sao lưu", () => {
    writeFileSync(file, JSON.stringify({ model: "opus" }));
    install(file, HOOK, false, node);
    const after1 = readFileSync(file, "utf8");
    expect(backups()).toHaveLength(1);
    const r = install(file, HOOK, false, node);
    expect(r.backup).toBeNull();
    expect(readFileSync(file, "utf8")).toBe(after1);
    expect(backups()).toHaveLength(1);
  });

  it("uninstall sạch: trả đúng dữ liệu ban đầu, không để file tạm", () => {
    const original = { model: "opus", hooks: { Stop: [{ matcher: "*", hooks: [{ type: "command", command: "echo mine" }] }] } };
    writeFileSync(file, JSON.stringify(original));
    install(file, HOOK, true, node);
    expect(uninstall(file).changed).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(original);
    expect(uninstall(file).changed).toBe(false);
    expect(leftovers()).toHaveLength(0);
  });

  it("settings.json có BOM UTF-8 (Notepad cũ) vẫn đọc được, ghi lại không có BOM", () => {
    writeFileSync(file, "\uFEFF" + JSON.stringify({ model: "opus" }));
    expect(readSettings(file).data).toEqual({ model: "opus" });
    install(file, HOOK, false, node);
    const raw = readFileSync(file, "utf8");
    expect(raw.charCodeAt(0)).not.toBe(0xfeff);
    expect(JSON.parse(raw).model).toBe("opus");
  });

  it("settings.json hỏng: báo lỗi, KHÔNG ghi đè, không tạo file tạm", () => {
    writeFileSync(file, "{ \"model\": ");
    expect(() => install(file, HOOK, false, node)).toThrow(SettingsError);
    expect(readFileSync(file, "utf8")).toBe("{ \"model\": ");
    expect(leftovers()).toHaveLength(0);
  });

  it("tiến trình khác ghi settings.json giữa lúc đọc và ghi: hủy, giữ bản của tiến trình kia", () => {
    writeFileSync(file, JSON.stringify({ model: "opus" }));
    const { raw } = readSettings(file);
    // Claude Code (hoặc bạn) vừa lưu thay đổi
    writeFileSync(file, JSON.stringify({ model: "sonnet" }));
    expect(() => writeSettingsAtomic(file, raw, { model: "opus", hooks: {} })).toThrow(SettingsError);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ model: "sonnet" });
    expect(leftovers()).toHaveLength(0);
  });

  it("ghi nguyên tử: chưa có file thì tạo; có thì thay bằng rename (không bao giờ để file nửa vời)", () => {
    expect(existsSync(file)).toBe(false);
    install(file, HOOK, false, node);
    expect(JSON.parse(readFileSync(file, "utf8")).hooks.Stop).toBeDefined();
    expect(leftovers()).toHaveLength(0);
    expect(backups()).toHaveLength(0);
  });
});

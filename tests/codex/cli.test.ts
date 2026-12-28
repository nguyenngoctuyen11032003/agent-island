import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { codexStatus, installCodex, runCodexCli, type CodexPaths } from "../../src/cli/codex-cli";

let root: string;
let paths: CodexPaths;
const SOURCE = resolve(__dirname, "../../hook/codex-hook.js");
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "codex-cli-"));
  paths = { codexDir: join(root, ".codex"), hooksFile: join(root, ".codex", "hooks.json"), dataDir: join(root, ".agent-island") };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const io = () => { const out: string[] = []; const err: string[] = []; return { out, err, io: { log: (m: string) => out.push(m), error: (m: string) => err.push(m) } }; };

describe("installCodex / CLI install-codex, uninstall-codex (CODEX_HOME tạm)", () => {
  it("Codex chưa cài (không có thư mục) → lỗi rõ ràng, không tạo gì", () => {
    const c = io();
    expect(runCodexCli("install-codex", [], c.io, paths)).toBe(1);
    expect(c.err.join()).toContain("Không thấy thư mục Codex");
    expect(existsSync(paths.hooksFile)).toBe(false);
  });

  it("cài: chép hook vào ~/.agent-island, lệnh trỏ tới bản chép, trạng thái on; cài lại không đổi", () => {
    mkdirSync(paths.codexDir);
    const r = installCodex({ permissions: true, paths, source: SOURCE, platform: "win32", hasNode: () => true });
    expect(r).toMatchObject({ changed: true, backup: null, nodeMissing: false });
    expect(readFileSync(r.hookFile, "utf8")).toBe(readFileSync(SOURCE, "utf8"));
    expect(readFileSync(paths.hooksFile, "utf8")).toContain(r.hookFile.replace(/\\/g, "\\\\"));
    expect(codexStatus(paths, "win32")).toEqual({ state: "on", permissions: true });
    expect(installCodex({ permissions: true, paths, source: SOURCE, platform: "win32", hasNode: () => true }).changed).toBe(false);
  });

  it("thiếu Node → vẫn cài nhưng báo", () => {
    mkdirSync(paths.codexDir);
    // Windows: chuyển sang hook.ps1 nên không còn là "thiếu Node"; nơi khác vẫn báo.
    expect(installCodex({ permissions: false, paths, source: SOURCE, platform: "win32", hasNode: () => false }).nodeMissing).toBe(false);
    expect(installCodex({ permissions: false, paths, source: SOURCE, platform: "linux", hasNode: () => false }).nodeMissing).toBe(true);
  });

  it("đường dẫn hook đổi → trạng thái outdated", () => {
    mkdirSync(paths.codexDir);
    installCodex({ permissions: false, paths, source: SOURCE, platform: "win32", hasNode: () => true });
    expect(codexStatus({ ...paths, dataDir: join(root, "khác", ".agent-island") }, "win32").outdated).toBe(true);
  });

  it("CLI: hooks.json hỏng → mã 1, không ghi; lệnh lạ → null", () => {
    mkdirSync(paths.codexDir);
    writeFileSync(paths.hooksFile, "{oops");
    const c = io();
    expect(runCodexCli("uninstall-codex", [], c.io, paths)).toBe(1);
    expect(c.err.join()).toContain("không phải JSON hợp lệ");
    expect(readFileSync(paths.hooksFile, "utf8")).toBe("{oops");
    expect(runCodexCli("install-hooks", [], c.io, paths)).toBeNull();
  });

  it("CLI gỡ sau khi cài: in sao lưu; gỡ lần 2 báo không có", () => {
    mkdirSync(paths.codexDir);
    writeFileSync(paths.hooksFile, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "echo mine" }] }] } }));
    const c = io();
    expect(runCodexCli("install-codex", ["--permissions"], c.io, paths)).toBe(0);
    expect(runCodexCli("uninstall-codex", [], c.io, paths)).toBe(0);
    expect(c.out[1]).toContain("Sao lưu:");
    expect(JSON.parse(readFileSync(paths.hooksFile, "utf8"))).toEqual({ hooks: { Stop: [{ hooks: [{ type: "command", command: "echo mine" }] }] } });
    expect(runCodexCli("uninstall-codex", [], c.io, paths)).toBe(0);
    expect(c.out[2]).toContain("Không có hook");
  });
});

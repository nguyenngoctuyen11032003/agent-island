import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cleanAppName, createClipForegroundApp } from "../../src/main/clip/foreground-app";

/** Tiến trình PowerShell giả: đọc "<id>\tapp", trả "<id>\t<reply>". */
function fakeSpawn(reply: (id: string) => string | null) {
  const spawned: unknown[] = [];
  const fn = vi.fn(() => {
    const stdin = new PassThrough(), stdout = new PassThrough(), stderr = new PassThrough();
    const p = Object.assign(new EventEmitter(), { stdin, stdout, stderr, exitCode: null as number | null, kill: vi.fn(() => { p.exitCode = 0; p.emit("close"); return true; }) });
    let acc = "";
    stdin.on("data", (b: Buffer) => { acc += b.toString(); let i: number; while ((i = acc.indexOf("\n")) >= 0) { const line = acc.slice(0, i); acc = acc.slice(i + 1); const id = line.split("\t")[0]!; const r = reply(id); if (r !== null) stdout.write(`${id}\t${r}\r\n`); } });
    spawned.push(p);
    return p;
  });
  return { fn: fn as never, spawned, spy: fn };
}

describe("foreground-app", () => {
  const dir = mkdtempSync(join(tmpdir(), "clipfg-"));
  it("cleanAppName: chỉ tên tệp, cắt dài, bỏ ký tự điều khiển", () => {
    expect(cleanAppName("C:\\Program Files\\KeePass\\KeePass.exe")).toBe("KeePass.exe");
    expect(cleanAppName("  a\u0001b.exe ")).toBe("ab.exe");
    expect(cleanAppName("")).toBeUndefined();
    expect(cleanAppName("x".repeat(300))!.length).toBe(80);
  });
  it("trả tên tiến trình, dựng tiến trình lười một lần", async () => {
    const s = fakeSpawn(() => "KeePass.exe");
    const fg = createClipForegroundApp({ dir, spawn: s.fn, platform: "win32" });
    expect(s.spy).not.toHaveBeenCalled();
    expect(await fg.appName()).toBe("KeePass.exe");
    expect(await fg.appName()).toBe("KeePass.exe");
    expect(s.spy).toHaveBeenCalledTimes(1);
    fg.stop();
  });
  it("không trả lời → hết hạn → undefined", async () => {
    const s = fakeSpawn(() => null);
    const fg = createClipForegroundApp({ dir, spawn: s.fn, platform: "win32", timeoutMs: 30 });
    expect(await fg.appName()).toBeUndefined();
    fg.stop();
  });
  it("trả lời rỗng → undefined; tiến trình chết → undefined rồi dựng lại", async () => {
    let r: string | null = "";
    const s = fakeSpawn(() => r);
    const fg = createClipForegroundApp({ dir, spawn: s.fn, platform: "win32" });
    expect(await fg.appName()).toBeUndefined();
    (s.spawned[0] as { kill(): void }).kill();
    r = "notepad.exe";
    expect(await fg.appName()).toBe("notepad.exe");
    expect(s.spy).toHaveBeenCalledTimes(2);
    fg.stop();
  });
  it("tự thoát khi rảnh", async () => {
    const s = fakeSpawn(() => "a.exe");
    const fg = createClipForegroundApp({ dir, spawn: s.fn, platform: "win32", idleMs: 20 });
    await fg.appName();
    await new Promise((r) => setTimeout(r, 60));
    expect((s.spawned[0] as { kill: { mock: { calls: unknown[] } } }).kill.mock.calls.length).toBeGreaterThan(0);
  });
  it("không phải Windows → undefined, không dựng tiến trình", async () => {
    const s = fakeSpawn(() => "x");
    const fg = createClipForegroundApp({ dir, spawn: s.fn, platform: "linux" });
    expect(await fg.appName()).toBeUndefined();
    expect(s.spy).not.toHaveBeenCalled();
    rmSync(dir, { recursive: true, force: true });
  });
});

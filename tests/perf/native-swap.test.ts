import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Lần chạy đầu sau khi cài, exe nhẹ chưa có nên app dùng PowerShell (~80–95 MB mỗi tiến trình). Exe biên dịch xong phải thay PowerShell NGAY trong phiên
// đó, không mất dòng nào, không để lại tiến trình thừa; exe hỏng (bị diệt virus chặn) thì PowerShell chạy tiếp.
type P = EventEmitter & { file: string; lines: string[]; stdin: { destroyed: boolean; write(s: string): void }; exitCode: number | null; kill(): void; line(l: string): void; die(): void };
const h = vi.hoisted(() => ({ procs: [] as unknown[], ready: undefined as ((exe: string) => void) | undefined, have: undefined as string | undefined }));
const procs = h.procs as P[];
vi.mock("../../src/main/modules/ps", () => {
  const mk = (file: string, onLine: (l: string) => void) => {
    const lines: string[] = [];
    const p = Object.assign(new EventEmitter(), {
      file, lines, stdin: { destroyed: false, write(s: string) { lines.push(s.trim()); } }, exitCode: null as number | null, pid: 1,
      kill() { if (this.exitCode !== null) return; this.exitCode = 0; this.emit("exit", 0); }, line: onLine, die() { this.exitCode = 1; this.emit("exit", 1); },
    });
    h.procs.push(p);
    return p;
  };
  return { writeScript: (n: string) => n, runPs: async () => "{}", spawnPs: (s: string, f: (l: string) => void) => mk(s, f), spawnLines: (file: string, _a: string[], f: (l: string) => void) => mk(file, f) };
});
vi.mock("../../src/main/power", () => ({ isPowerSaving: () => false, onPowerSaving: () => () => {} }));
vi.mock("../../src/main/modules/media-native", () => ({ MEDIA_CS: "", winrtRefs: () => ["/r:x"] }));
vi.mock("../../src/main/profiles/native-probe", () => ({ nativeProbeExe: (_d: string, _p: string, _s: string, _l: unknown, _a: unknown, cb: (e: string) => void) => { h.ready = cb; return h.have; } }));

import { ModuleHost } from "../../src/main/modules/host";
import { createMedia } from "../../src/main/modules/media";
import { powershellForegroundProbe } from "../../src/main/profiles/foreground";
import type { SpawnFn } from "../../src/main/profiles/line-process";

const settings = () => ({ language: "vi", features: {} }) as never;
const song = (title: string) => JSON.stringify({ primary: "0000000a", sessions: [{ id: "0000000a", app: "Spotify.exe", title, artist: "Ca sĩ", status: "Playing", pos: 1, dur: 100, caps: [] }] });
beforeEach(() => { vi.useFakeTimers(); procs.length = 0; h.ready = undefined; h.have = undefined; });
afterEach(() => { vi.useRealTimers(); });

describe.runIf(process.platform === "win32")("media: đổi từ PowerShell sang exe trong phiên", () => {
  const boot = async () => { const host = new ModuleHost(settings); const media = createMedia(host); host.register(media); await host.startModule("media"); return { host, media }; };
  const alive = () => procs.filter((p) => p.exitCode === null).map((p) => p.file);

  it("dòng đầu của exe tới rồi mới dừng PowerShell; giữ phiên đang ghim và bài đang hiện; module không báo lỗi", async () => {
    const { host, media } = await boot();
    media.setAuto(false);
    procs[0]!.line(song("Bài 1"));
    expect(media.select("0000000a")).toBe(true);
    h.ready!("media.exe");
    expect(alive()).toEqual(["media.ps1", "media.exe"]);
    expect(procs[1]!.lines).toEqual(["eco:0", "auto:0", "select:0000000a"]);
    procs[0]!.line(song("Bài 2"));
    expect(host.dataOf("media")).toMatchObject({ title: "Bài 2" }); // trong lúc chờ, PowerShell vẫn là nguồn
    procs[1]!.line(song("Bài 3"));
    expect(alive()).toEqual(["media.exe"]);
    expect(host.dataOf("media")).toMatchObject({ title: "Bài 3" });
    media.command("next");
    expect(procs[1]!.lines.at(-1)).toBe("next");
    expect(host.status().media!.status).toBe("running");
    await host.stopAll();
    expect(alive()).toEqual([]);
  });
  it("exe chết trước khi in dòng nào: PowerShell chạy tiếp, không thử exe nữa", async () => {
    const { host } = await boot();
    h.ready!("media.exe");
    procs[1]!.die();
    expect(alive()).toEqual(["media.ps1"]);
    h.ready!("media.exe");
    expect(procs.length).toBe(2);
    procs[0]!.line(song("Bài"));
    expect(host.dataOf("media")).toMatchObject({ title: "Bài" });
    await host.stopAll();
  });
  it("tắt module lúc exe đang chờ hoặc trước khi biên dịch xong: không còn tiến trình nào; bật lại vẫn được dùng exe", async () => {
    const { host } = await boot();
    const late = h.ready!;
    late("media.exe");
    await host.stopModule("media");
    expect(alive()).toEqual([]);
    late("media.exe");
    expect(procs.length).toBe(2);
    h.have = "media.exe";
    await host.startModule("media");
    expect(alive()).toEqual(["media.exe"]);
    await host.stopAll();
  });
});

describe("probe tiền cảnh: đổi từ PowerShell sang exe trong phiên", () => {
  const setup = (have?: string) => {
    const ps: Array<{ file: string; args: string[]; ended: boolean; say(l: string): void; die(): void }> = [];
    let ready: ((exe: string) => void) | undefined;
    const spawnFn = ((file: string, args: string[]) => {
      const p = new EventEmitter() as any; p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.stdin = new PassThrough();
      const rec = { file, args, ended: false, say: (l: string) => { p.stdout.emit("data", l + "\n"); }, die: () => { p.emit("exit", 1); } };
      p.stdin.end = () => { rec.ended = true; }; p.kill = () => { rec.ended = true; };
      ps.push(rec); return p;
    }) as unknown as SpawnFn;
    const probe = powershellForegroundProbe({ ownPid: 1, writeScript: () => "p.ps1", spawnFn, native: (cb) => { ready = cb; return have; } });
    const lines: string[] = [], exits: string[] = [];
    const start = () => probe.start({ intervalMs: 500 }, (l) => lines.push(l), (e) => exits.push(e.message));
    return { ps, lines, exits, start, ready: () => ready!("fg.exe"), running: () => ps.filter((x) => !x.ended).map((x) => x.file) };
  };
  it("nối liền: exe in dòng đầu thì PowerShell dừng; dừng probe thì exe cũng dừng", () => {
    const t = setup(); const stop = t.start();
    t.ps[0]!.say("a"); t.ready();
    expect(t.ps[1]).toMatchObject({ file: "fg.exe", args: ["1", "500"] });
    t.ps[0]!.say("b"); t.ps[1]!.say("c");
    expect(t.lines).toEqual(["a", "b", "c"]);
    expect(t.running()).toEqual(["fg.exe"]);
    stop();
    expect(t.running()).toEqual([]);
    expect(t.exits).toEqual([]);
  });
  it("exe đã thay chỗ mà chết: báo onExit đúng một lần (người dùng tự dựng lại)", () => {
    const t = setup(); t.start(); t.ready(); t.ps[1]!.say("c"); t.ps[1]!.die();
    expect(t.exits.length).toBe(1);
  });
  it("exe hỏng trước dòng đầu: PowerShell chạy tiếp; lần dựng sau dùng PowerShell thay vì lặp lại exe hỏng", () => {
    const t = setup(); t.start(); t.ready(); t.ps[1]!.die();
    expect(t.exits).toEqual([]); expect(t.running()[0]).toBe("powershell.exe");
    const b = setup("fg.exe"); b.start(); b.ps[0]!.die();
    expect(b.exits.length).toBe(1);
    b.start();
    expect(b.ps[1]!.file).toBe("powershell.exe");
  });
  it("dừng trước khi biên dịch xong: không dựng thêm tiến trình", () => {
    const t = setup(); const stop = t.start(); stop(); t.ready();
    expect(t.ps.length).toBe(1);
  });
});

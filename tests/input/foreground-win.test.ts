import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createForegroundTracker, FG_SCRIPT, parseReply } from "../../src/main/input/foreground-win";

function fakeSpawn(reply: (line: string, out: PassThrough) => void) {
  const spawned: Array<{ killed: boolean }> = [];
  const fn = (() => {
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; stdin: PassThrough; exitCode: number | null; kill(): void };
    child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough(); child.exitCode = null;
    const rec = { killed: false };
    child.kill = () => { rec.killed = true; child.exitCode = 0; child.emit("close"); };
    spawned.push(rec);
    let acc = "";
    child.stdin.on("data", (d: Buffer) => { acc += d.toString(); let i: number; while ((i = acc.indexOf("\n")) >= 0) { const l = acc.slice(0, i); acc = acc.slice(i + 1); reply(l, child.stdout); } });
    return child;
  }) as never;
  return { fn, spawned };
}
const dir = () => mkdtempSync(join(tmpdir(), "ai-input-"));

describe("foreground-win", () => {
  it("parseReply: chỉ nhận '<id số nguyên dương>\\t<giá trị>'", () => {
    expect(parseReply("12\t345")).toEqual({ id: 12, value: "345" });
    expect(parseReply("ready")).toBeNull();
    expect(parseReply("0\tx")).toBeNull();
    expect(parseReply("a\tb")).toBeNull();
  });
  it("script chỉ gồm ASCII (PowerShell 5.1 đọc an toàn)", () => {
    expect([...FG_SCRIPT].every((c) => c.charCodeAt(0) < 128)).toBe(true);
  });
  it("không phải Windows: current → null, raise → false, không tạo tiến trình", async () => {
    const t = createForegroundTracker({ dir: dir(), platform: "linux", spawn: (() => { throw new Error("không được spawn"); }) as never });
    expect(await t.current()).toBeNull();
    expect(await t.raise(5)).toBe(false);
  });
  it("hỏi cửa sổ foreground và trả cửa sổ qua giao thức một dòng có id", async () => {
    const { fn } = fakeSpawn((l, out) => { const [id, cmd, arg] = l.split("\t"); out.write(`${id}\t${cmd === "fg" ? "4242" : cmd === "raise" ? (arg === "7" ? "ok" : "gone") : "pong"}\n`); });
    const t = createForegroundTracker({ dir: dir(), platform: "win32", spawn: fn });
    expect(await t.current()).toBe(4242);
    expect(await t.raise(7)).toBe(true);
    expect(await t.raise(8)).toBe(false);
    expect(await t.raise(-1)).toBe(false);
    expect(await t.raise(1.5)).toBe(false);
    t.stop();
  });
  it("trả lời đến muộn không bị ghép nhầm vào yêu cầu sau", async () => {
    let first = true;
    const held: Array<() => void> = [];
    const { fn } = fakeSpawn((l, out) => {
      const [id] = l.split("\t");
      if (first) { first = false; held.push(() => out.write(`${id}\t111\n`)); return; } // yêu cầu 1: chưa trả lời
      out.write(`${id}\t222\n`);
    });
    const t = createForegroundTracker({ dir: dir(), platform: "win32", spawn: fn, timeoutMs: 60 });
    expect(await t.current()).toBeNull(); // quá hạn
    held[0]!(); // câu trả lời của yêu cầu 1 đến muộn
    expect(await t.current()).toBe(222);
    t.stop();
  });
  it("rác trên stdout (dòng 'ready', dòng hỏng) bị bỏ qua; tiến trình chết thì yêu cầu đang chờ trả null và lần sau dựng lại", async () => {
    let n = 0;
    const { fn, spawned } = fakeSpawn((l, out) => { out.write("ready\nrác\n"); const [id] = l.split("\t"); n++; if (n === 1) return void out.emit("end"); out.write(`${id}\t9\n`); });
    const t = createForegroundTracker({ dir: dir(), platform: "win32", spawn: fn, timeoutMs: 50 });
    expect(await t.current()).toBeNull();
    t.stop();
    expect(await t.current()).toBe(9);
    expect(spawned.length).toBe(2);
    t.stop();
  });
});

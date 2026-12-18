import { describe, expect, it } from "vitest";
import { createCaptureKeys, KEYS_SCRIPT, type KeysProcess } from "../../src/main/smart/capture-keys";

function fakeProc() {
  const out: Array<(c: string) => void> = [];
  const exit: Array<(c: number | null) => void> = [];
  const err: Array<(e: Error) => void> = [];
  const writes: string[] = [];
  const log: string[] = [];
  const p: KeysProcess = {
    stdout: { setEncoding() {}, on: (_e, fn) => { out.push(fn); } },
    stderr: { on() {} },
    stdin: { on() {}, write: (s: string) => { writes.push(s); log.push(`write:${s.trim()}`); }, end() { log.push("end"); } },
    on: ((ev: string, fn: (x: never) => void) => { if (ev === "exit") exit.push(fn as never); else err.push(fn as never); }) as KeysProcess["on"],
    kill() { log.push("kill"); },
  };
  return { p, writes, log, feed: (s: string) => out.forEach((f) => f(s)), die: (c = 1) => exit.forEach((f) => f(c)), error: (e: Error) => err.forEach((f) => f(e)) };
}

function mk(extra: Partial<Parameters<typeof createCaptureKeys>[0]> = {}) {
  const procs: ReturnType<typeof fakeProc>[] = [];
  const keys: string[] = [];
  const timers: Array<{ fn: () => void; ms: number }> = [];
  let t = 1000;
  const k = createCaptureKeys({
    onKey: (kind) => { keys.push(kind); procs.at(-1)!.log.push(`onKey:${kind}`); },
    spawn: () => { const f = fakeProc(); procs.push(f); return f.p; },
    platform: "win32", now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {},
    ...extra,
  });
  return { k, procs, keys, timers, tick: (ms: number) => { t += ms; } };
}

describe("capture-keys: nghe phím chụp", () => {
  it("onKey chạy TRƯỚC, ack ('a') gửi SAU — thứ tự bảo đảm bảo vệ chụp đã bật khi phím được thả đi", () => {
    const m = mk();
    m.k.start();
    m.procs[0]!.feed("R\nprtsc 100\n");
    expect(m.keys).toEqual(["prtsc"]);
    expect(m.procs[0]!.log).toEqual(["onKey:prtsc", "write:a"]);
  });
  it("dòng rác/lạ bị bỏ, không ack cho dòng lạ; dòng bị cắt đôi được ghép lại", () => {
    const m = mk();
    m.k.start();
    m.procs[0]!.feed("zzz\nprt");
    m.procs[0]!.feed("sc 5\nwinshifts 6\n");
    expect(m.keys).toEqual(["prtsc", "winshifts"]);
    expect(m.procs[0]!.writes).toEqual(["a\n", "a\n"]);
  });
  it("onKey ném lỗi vẫn ack (không kẹt phím)", () => {
    const m = mk({ onKey: () => { throw new Error("hỏng"); } });
    m.k.start();
    m.procs[0]!.feed("prtsc 1\n");
    expect(m.procs[0]!.writes).toEqual(["a\n"]);
  });
  it("không phải Windows: không chạy gì", () => {
    const m = mk({ platform: "linux" });
    m.k.start();
    expect(m.procs).toHaveLength(0);
    expect(m.k.running()).toBe(false);
  });
  it("start hai lần chỉ dựng một tiến trình; stop đóng stdin và kill, không tự chạy lại", () => {
    const m = mk();
    m.k.start(); m.k.start();
    expect(m.procs).toHaveLength(1);
    m.k.stop();
    expect(m.procs[0]!.log).toEqual(["end", "kill"]);
    m.procs[0]!.die();
    expect(m.timers).toHaveLength(0);
  });
  it("chết ngoài ý muốn: chạy lại lùi dần (1 s, 2 s, ...), dồn dập quá 5 lần thì dừng hẳn", () => {
    const m = mk();
    m.k.start();
    const delays: number[] = [];
    for (let i = 0; i < 5; i++) {
      m.procs.at(-1)!.die();
      delays.push(m.timers.at(-1)!.ms);
      m.timers.at(-1)!.fn();
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000]);
    expect(m.procs).toHaveLength(6);
    const before = m.timers.length;
    m.procs.at(-1)!.die(); // lần thứ 6 trong cửa sổ 2 phút
    expect(m.timers.length).toBe(before);
    expect(m.k.running()).toBe(false);
  });
  it("chạy ổn ≥ 60 s thì đếm lỗi lại từ đầu", () => {
    const m = mk();
    m.k.start();
    m.procs[0]!.die();
    m.timers.at(-1)!.fn();
    m.tick(61_000);
    m.procs[1]!.die();
    expect(m.timers.at(-1)!.ms).toBe(1000);
  });
});

describe("KEYS_SCRIPT (nội dung tiến trình nghe phím)", () => {
  it("chỉ in loại phím chụp, không bao giờ in mã phím khác; có chờ ack có hạn; tự thoát khi stdin đóng", () => {
    expect(KEYS_SCRIPT).toContain("0x2C"); // Print Screen
    expect(KEYS_SCRIPT).toMatch(/ack\.WaitOne\(ackMs\)/);
    expect(KEYS_SCRIPT).toMatch(/Math\.Min\(250, ackMillis\)/); // ack tối đa 250 ms: không bao giờ kẹt phím lâu
    expect(KEYS_SCRIPT).toMatch(/Math\.Min\(100, settle\)/); // chờ thêm sau ack có trần
    expect(KEYS_SCRIPT).toMatch(/Console\.In\.ReadLine/);
    // mọi Console.Out.Write chỉ in "kind time" hoặc R/E
    const writes = [...KEYS_SCRIPT.matchAll(/Console\.Out\.Write(?:Line)?\(([^;]*)\);/g)].map((m) => m[1]!);
    for (const w of writes) expect(w).toMatch(/^(kind \+ " " \+ time \+ "\\n"|"R"|"E " \+ Marshal\.GetLastWin32Error\(\))$/);
    // không gửi phím ra ngoài
    expect(KEYS_SCRIPT).not.toMatch(/keybd_event|SendInput|SendKeys/);
  });
});

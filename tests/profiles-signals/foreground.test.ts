import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { createForegroundWatch, parseForeground, powershellForegroundProbe, FOREGROUND_PROBE_SCRIPT, type ForegroundProbe } from "../../src/main/profiles/foreground";
import { spawnLineProcess, superviseLineProcess, type SpawnFn } from "../../src/main/profiles/line-process";

const LINE = JSON.stringify({ exe: "Code", path: "C:\\Program Files\\Microsoft VS Code\\Code.exe", cls: "Chrome_WidgetWin_1", covers: false, zoomed: true, ignored: false, qns: 5, mon: [0, 0, 1920, 1080] });

describe("parseForeground", () => {
  it("dòng đầy đủ", () => {
    const s = parseForeground(LINE)!;
    expect(s.facts).toEqual({ exe: "code", path: "C:\\Program Files\\Microsoft VS Code\\Code.exe", cls: "Chrome_WidgetWin_1", covers: false, zoomed: true, ignored: false, onIslandMonitor: true });
    expect(s.qns).toBe(5);
    expect(s.monitor).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
  });
  it("chuẩn hóa exe: chữ thường, bỏ .exe", () => {
    expect(parseForeground('{"exe":"Zoom.EXE"}')!.facts!.exe).toBe("zoom");
  });
  it("không có cửa sổ: facts null, vẫn giữ qns", () => {
    expect(parseForeground('{"none":true,"qns":4}')).toEqual({ facts: null, qns: 4 });
  });
  it("thiếu trường: mặc định rỗng/false, qns 0", () => {
    const s = parseForeground('{"exe":"vlc"}')!;
    expect(s.facts).toEqual({ exe: "vlc", path: "", cls: "", covers: false, zoomed: false, ignored: false, onIslandMonitor: true });
    expect(s.qns).toBe(0);
    expect(s.monitor).toBeUndefined();
  });
  it("qns ngoài 1..7 hoặc sai kiểu → 0", () => {
    expect(parseForeground('{"exe":"a","qns":9}')!.qns).toBe(0);
    expect(parseForeground('{"exe":"a","qns":"3"}')!.qns).toBe(0);
    expect(parseForeground('{"exe":"a","qns":2.5}')!.qns).toBe(0);
  });
  it("dòng hỏng / lạ → undefined", () => {
    for (const l of ["", "not json", "[]", "null", "42", "{}", '{"foo":1}', "{\"exe\":"]) expect(parseForeground(l)).toBeUndefined();
  });
  it("chuỗi dài bị cắt", () => {
    const s = parseForeground(JSON.stringify({ exe: "x".repeat(500), path: "p".repeat(5000), cls: "c".repeat(900) }))!;
    expect(s.facts!.exe.length).toBe(64);
    expect(s.facts!.path.length).toBe(520);
    expect(s.facts!.cls.length).toBe(128);
  });
  it("mon sai dạng bị bỏ", () => {
    expect(parseForeground('{"exe":"a","mon":[1,2,3]}')!.monitor).toBeUndefined();
    expect(parseForeground('{"exe":"a","mon":[1,2,"x",4]}')!.monitor).toBeUndefined();
  });
});

describe("probe script", () => {
  it("chỉ dùng quyền hạn chế, không đọc bộ nhớ tiến trình", () => {
    expect(FOREGROUND_PROBE_SCRIPT).toContain("OpenProcess(0x1000");
    expect(FOREGROUND_PROBE_SCRIPT).not.toMatch(/ReadProcessMemory|WriteProcessMemory|CreateRemoteThread|PROCESS_ALL_ACCESS|0x1F0FFF/i);
  });
  it("powershellForegroundProbe: tham số dạng mảng và ghi script qua writeScript tiêm", () => {
    const calls: unknown[][] = [];
    const written: string[] = [];
    const fake: SpawnFn = ((f: string, a: string[]) => { calls.push([f, a]); const p = new EventEmitter() as any; p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.stdin = new PassThrough(); p.kill = () => {}; return p; }) as SpawnFn;
    const probe = powershellForegroundProbe({ ownPid: 123, writeScript: (n, b) => { written.push(n); expect(b).toBe(FOREGROUND_PROBE_SCRIPT); return "C:\\x\\p.ps1"; }, spawnFn: fake });
    const stop = probe.start({ intervalMs: 50 }, () => {}, () => {});
    expect(written).toEqual(["profile-foreground.ps1"]);
    expect(calls[0]![0]).toBe("powershell.exe");
    expect(calls[0]![1]).toEqual(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "C:\\x\\p.ps1", "-OwnPid", "123", "-IntervalMs", "100"]); // chặn dưới 100 ms
    stop();
  });
});

/** Probe giả: lưu callback để test đẩy dòng/làm chết. */
function fakeProbe() {
  const starts: Array<{ onLine: (l: string) => void; onExit: (e: Error) => void; stopped: boolean; opts: { intervalMs: number } }> = [];
  const probe: ForegroundProbe = {
    start(opts, onLine, onExit) {
      const h = { onLine, onExit, stopped: false, opts };
      starts.push(h);
      return () => { h.stopped = true; };
    },
  };
  return { probe, starts };
}

describe("createForegroundWatch", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("chỉ phát khi dữ liệu đổi và truyền intervalMs cho probe", () => {
    const { probe, starts } = fakeProbe();
    const seen: Array<[unknown, number]> = [];
    const w = createForegroundWatch({ probe, intervalMs: 250, onChange: (f, q) => seen.push([f?.exe ?? null, q]) });
    w.start();
    expect(starts[0]!.opts.intervalMs).toBe(250);
    starts[0]!.onLine(LINE);
    starts[0]!.onLine(LINE); // trùng
    starts[0]!.onLine("rác"); // hỏng
    starts[0]!.onLine('{"exe":"vlc","qns":5}');
    expect(seen).toEqual([["code", 5], ["vlc", 5]]);
    expect(w.current().facts!.exe).toBe("vlc");
  });

  it("onIslandMonitor theo khung màn hình island; refresh tính lại", () => {
    const { probe, starts } = fakeProbe();
    let isl: { x: number; y: number; w: number; h: number } | undefined = { x: 1920, y: 0, w: 1920, h: 1080 };
    const seen: boolean[] = [];
    const w = createForegroundWatch({ probe, onChange: (f) => seen.push(f!.onIslandMonitor), islandMonitor: () => isl });
    w.start();
    starts[0]!.onLine(LINE); // cửa sổ ở màn hình 0..1920, island ở màn hình thứ hai
    expect(seen).toEqual([false]);
    isl = { x: 0, y: 0, w: 1920, h: 1080 };
    w.refresh();
    expect(seen).toEqual([false, true]);
    isl = undefined; w.refresh(); // không biết màn hình island: coi như đúng, không đổi nên không phát
    expect(seen).toEqual([false, true]);
  });

  it("probe chết: phát null, tự khởi động lại lùi dần, có dòng thì đặt lại bộ đếm", () => {
    const { probe, starts } = fakeProbe();
    const seen: Array<string | null> = [];
    const w = createForegroundWatch({ probe, onChange: (f) => seen.push(f?.exe ?? null), backoff: { initialMs: 1000, maxMs: 4000 } });
    w.start();
    starts[0]!.onLine('{"exe":"a"}');
    starts[0]!.onExit(new Error("chết"));
    expect(seen).toEqual(["a", null]);
    vi.advanceTimersByTime(999); expect(starts.length).toBe(1);
    vi.advanceTimersByTime(1); expect(starts.length).toBe(2);
    // chết tiếp mà chưa có dòng nào: 2 s
    starts[1]!.onExit(new Error("chết"));
    vi.advanceTimersByTime(1999); expect(starts.length).toBe(2);
    vi.advanceTimersByTime(1); expect(starts.length).toBe(3);
    // lần nữa: 4 s, rồi chặn ở 4 s
    starts[2]!.onExit(new Error("chết"));
    vi.advanceTimersByTime(4000); expect(starts.length).toBe(4);
    starts[3]!.onExit(new Error("chết"));
    vi.advanceTimersByTime(3999); expect(starts.length).toBe(4);
    vi.advanceTimersByTime(1); expect(starts.length).toBe(5);
    // có dòng → đặt lại: lần chết kế lại là 1 s
    starts[4]!.onLine('{"exe":"b"}');
    starts[4]!.onExit(new Error("chết"));
    vi.advanceTimersByTime(1000); expect(starts.length).toBe(6);
    expect(seen.at(-1)).toBeNull();
    w.stop();
  });

  it("stop(): dừng probe, hủy lịch khởi động lại, không phát thêm gì sau đó", () => {
    const { probe, starts } = fakeProbe();
    const seen: Array<string | null> = [];
    const w = createForegroundWatch({ probe, onChange: (f) => seen.push(f?.exe ?? null) });
    w.start();
    starts[0]!.onLine('{"exe":"a"}');
    w.stop();
    expect(starts[0]!.stopped).toBe(true);
    expect(seen).toEqual(["a", null]);
    starts[0]!.onLine('{"exe":"zzz"}'); // dòng muộn của probe đã dừng bị bỏ
    starts[0]!.onExit(new Error("x"));
    vi.advanceTimersByTime(120_000);
    expect(starts.length).toBe(1);
    expect(seen).toEqual(["a", null]);
  });

  it("stop() khi đang chờ khởi động lại thì hủy hẹn", () => {
    const { probe, starts } = fakeProbe();
    const w = createForegroundWatch({ probe, onChange: () => {} });
    w.start();
    starts[0]!.onExit(new Error("chết"));
    w.stop();
    vi.advanceTimersByTime(120_000);
    expect(starts.length).toBe(1);
  });

  it("start() gọi hai lần chỉ chạy một probe; onChange ném lỗi không làm sập", () => {
    const { probe, starts } = fakeProbe();
    const w = createForegroundWatch({ probe, onChange: () => { throw new Error("hỏng"); } });
    w.start(); w.start();
    expect(starts.length).toBe(1);
    expect(() => starts[0]!.onLine('{"exe":"a"}')).not.toThrow();
  });
});

function fakeChild() {
  const p = new EventEmitter() as any;
  p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.stdin = new PassThrough();
  p.killed = 0; p.kill = () => { p.killed++; };
  return p;
}

describe("spawnLineProcess", () => {
  it("tách dòng qua nhiều chunk, bỏ dòng trống, bỏ bộ đệm quá lớn", () => {
    const p = fakeChild();
    const lines: string[] = [];
    spawnLineProcess("x", [], (l) => lines.push(l), () => {}, (() => p) as SpawnFn);
    p.stdout.write('{"a":1}\n{"b"');
    p.stdout.write(':2}\r\n\n');
    p.stdout.write("z".repeat(70_000)); // không có xuống dòng: bị bỏ
    p.stdout.write('\n{"c":3}\n');
    expect(lines[0]).toBe('{"a":1}');
    expect(lines[1]).toBe('{"b":2}');
    expect(lines.at(-1)).toBe('{"c":3}');
  });
  it("stop(): đóng stdin trước, kill sau 1,5 s nếu còn sống", () => {
    vi.useFakeTimers();
    try {
      const p = fakeChild();
      const end = vi.fn();
      p.stdin.end = end;
      const stop = spawnLineProcess("x", [], () => {}, () => { throw new Error("không được gọi onExit khi tự dừng"); }, (() => p) as SpawnFn);
      stop();
      vi.advanceTimersByTime(1000); expect(p.killed).toBe(0);
      vi.advanceTimersByTime(600); expect(p.killed).toBe(1);
      p.emit("exit", 0); // đã dừng chủ động: không báo onExit
      expect(end).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it("tiến trình thoát/ lỗi spawn → onExit đúng một lần", async () => {
    const p = fakeChild();
    const errs: string[] = [];
    spawnLineProcess("x", [], () => {}, (e) => errs.push(e.message), (() => p) as SpawnFn);
    p.emit("exit", 3); p.emit("error", new Error("sau"));
    expect(errs).toEqual(["probe thoát (mã 3)"]);
    const errs2: string[] = [];
    spawnLineProcess("x", [], () => {}, (e) => errs2.push(e.message), (() => { throw new Error("ENOENT"); }) as SpawnFn);
    await Promise.resolve();
    expect(errs2).toEqual(["ENOENT"]);
  });
});

describe("superviseLineProcess", () => {
  it("khởi động lại khi chết, dừng thì thôi", () => {
    vi.useFakeTimers();
    try {
      let n = 0; const exits: Array<(e: Error) => void> = [];
      const s = superviseLineProcess({ start: (_l, onExit) => { n++; exits.push(onExit); return () => {}; }, onLine: () => {}, backoff: { initialMs: 100, maxMs: 400 } });
      s.start(); expect(n).toBe(1);
      exits[0]!(new Error("x")); vi.advanceTimersByTime(100); expect(n).toBe(2);
      s.stop(); exits[1]!(new Error("x")); vi.advanceTimersByTime(10_000); expect(n).toBe(2);
    } finally { vi.useRealTimers(); }
  });
});

import { describe, expect, it, vi } from "vitest";
import { createDoubleCtrlWatch, DoubleTap, GAP_MAX_MS, parseKeyLine, TAP_MAX_MS, type TapProcess } from "../../src/main/key-tap";

const run = (seq: Array<[string, number]>) => {
  const d = new DoubleTap();
  return seq.map(([k, t]) => d.step(k as "d" | "u" | "x", t));
};

describe("DoubleTap", () => {
  it("hai lần nhấn Ctrl nhanh → bật đúng lúc thả lần hai", () => {
    expect(run([["d", 0], ["u", 80], ["d", 200], ["u", 280]])).toEqual([false, false, false, true]);
  });
  it("một lần nhấn không bật; ba lần chỉ bật một lần", () => {
    expect(run([["d", 0], ["u", 80]])).toEqual([false, false]);
    expect(run([["d", 0], ["u", 80], ["d", 200], ["u", 280], ["d", 380], ["u", 450]]).filter(Boolean)).toHaveLength(1);
  });
  it("Ctrl+C rồi Ctrl+V nhanh không bao giờ bật", () => {
    expect(run([["d", 0], ["x", 40], ["u", 90], ["d", 200], ["x", 240], ["u", 290]]).some(Boolean)).toBe(false);
  });
  it("gõ phím khác giữa hai lần nhấn → không bật", () => {
    expect(run([["d", 0], ["u", 80], ["x", 150], ["d", 200], ["u", 280]]).some(Boolean)).toBe(false);
  });
  it("giữ Ctrl lâu hoặc nghỉ quá lâu giữa hai lần → không bật", () => {
    expect(run([["d", 0], ["u", TAP_MAX_MS + 50], ["d", TAP_MAX_MS + 100], ["u", TAP_MAX_MS + 150]]).some(Boolean)).toBe(false);
    expect(run([["d", 0], ["u", 80], ["d", 80 + GAP_MAX_MS + 1], ["u", 80 + GAP_MAX_MS + 60]]).some(Boolean)).toBe(false);
    // Nhấn lại thật sự (lần ba) sau khi lần hai quá muộn thì vẫn bật.
    expect(run([["d", 0], ["u", 80], ["d", 1000], ["u", 1060], ["d", 1200], ["u", 1260]])).toEqual([false, false, false, false, false, true]);
  });
  it("tự lặp khi giữ phím (nhiều 'd') được bỏ qua", () => {
    expect(run([["d", 0], ["d", 30], ["u", 90], ["d", 200], ["u", 260]])[4]).toBe(true);
  });
  it("đồng hồ GetTickCount quay vòng (uint32)", () => {
    const top = 2 ** 32 - 50;
    expect(run([["d", top], ["u", top + 40], ["d", 60], ["u", 120]])[3]).toBe(true);
  });
});

describe("parseKeyLine", () => {
  it("chỉ nhận đúng dạng", () => {
    expect(parseKeyLine("d 123\r")).toEqual({ kind: "d", t: 123 });
    expect(parseKeyLine("x 1")).toEqual({ kind: "x", t: 1 });
    for (const bad of ["R", "E 5", "d", "d -1", "q 1", "d 12345678901", "d 1 2"]) expect(parseKeyLine(bad)).toBeNull();
  });
});

function fakeProc() {
  const h: Record<string, ((...a: never[]) => void)[]> = {};
  const add = (k: string) => (ev: string, fn: (...a: never[]) => void) => { (h[`${k}:${ev}`] ??= []).push(fn); };
  const p = {
    killed: false,
    stdout: { setEncoding: () => {}, on: add("out") },
    stderr: { on: add("err") },
    stdin: { on: add("in") },
    on: add("p"),
    kill() { this.killed = true; },
    emit(k: string, ...a: unknown[]) { for (const f of h[k] ?? []) (f as (...x: unknown[]) => void)(...a); },
  };
  return p as typeof p & TapProcess;
}

describe("createDoubleCtrlWatch", () => {
  const setup = () => {
    const procs: ReturnType<typeof fakeProc>[] = [];
    const timers: Array<() => void> = [];
    let now = 0;
    const onDouble = vi.fn();
    const w = createDoubleCtrlWatch({
      onDouble, platform: "win32", now: () => now,
      spawn: () => { const p = fakeProc(); procs.push(p); return p; },
      setTimer: (fn) => { timers.push(fn); return timers.length; },
      clearTimer: () => { timers.length = 0; },
    });
    return { w, procs, timers, onDouble, tick: (ms: number) => { now += ms; } };
  };

  it("đọc dòng từ tiến trình hook và gọi onDouble", () => {
    const { w, procs, onDouble } = setup();
    w.start();
    expect(w.running()).toBe(true);
    procs[0]!.emit("out:data", "R\nd 0\nu 50\n");
    procs[0]!.emit("out:data", "d 150\nu 2");
    expect(onDouble).not.toHaveBeenCalled();
    procs[0]!.emit("out:data", "00\n");
    expect(onDouble).toHaveBeenCalledOnce();
  });

  it("không chạy ngoài Windows", () => {
    const spawn = vi.fn();
    createDoubleCtrlWatch({ onDouble: () => {}, platform: "linux", spawn }).start();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("chết ngoài ý muốn → chạy lại; chết dồn dập → dừng hẳn", () => {
    const { w, procs, timers } = setup();
    w.start();
    for (let i = 0; i < 5; i++) {
      procs[procs.length - 1]!.emit("p:exit", 1);
      expect(timers.length).toBe(i + 1);
      timers[i]!();
    }
    expect(procs.length).toBe(6);
    procs[5]!.emit("p:exit", 1);
    expect(timers.length).toBe(5); // không hẹn thêm
    expect(w.running()).toBe(false);
  });

  it("chạy ổn lâu thì đếm lại số lần chết", () => {
    const { w, procs, timers, tick } = setup();
    w.start();
    for (let i = 0; i < 20; i++) {
      tick(120_000);
      procs[procs.length - 1]!.emit("p:exit", 1);
      timers[timers.length - 1]!();
    }
    expect(procs.length).toBe(21);
  });

  it("stop(): kill tiến trình, huỷ hẹn chạy lại, không tự sống lại", () => {
    const { w, procs, timers } = setup();
    w.start();
    procs[0]!.emit("p:exit", 1);
    expect(timers.length).toBe(1);
    w.stop();
    expect(timers.length).toBe(0);
    w.start();
    w.stop();
    expect(procs[1]!.killed).toBe(true);
    procs[1]!.emit("p:exit", null);
    expect(timers.length).toBe(0);
    expect(w.running()).toBe(false);
  });
});

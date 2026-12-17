import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { XB, PAD_PROBE, createGamepad, createPadNav, parsePadLine, type PadAction, type PadEvent, type PadSource } from "../../src/main/game/gamepad";

const nav = (o = {}) => createPadNav({ repeatDelayMs: 400, repeatIntervalMs: 100, debounceMs: 25, ...o });

describe("createPadNav: phím, lặp, chống rung", () => {
  it("nhấn phát đúng một lần, giữ không phát thêm cho tới khi lặp", () => {
    const n = nav();
    expect(n.feed(0, XB.A)).toEqual(["accept"]);
    expect(n.feed(10, XB.A)).toEqual([]);
    expect(n.tick(1000)).toEqual([]); // accept không lặp
    expect(n.feed(1100, 0)).toEqual([]);
    expect(n.feed(1200, XB.A)).toEqual(["accept"]);
  });

  it("ánh xạ nút: A=accept, B/Back=back, Start=menu, dpad và analog=hướng", () => {
    const n = nav();
    let t = 1000;
    const p = (b: number): PadAction[] => { const r = n.feed(t, b); t += 100; n.feed(t, 0); t += 100; return r; };
    expect(p(XB.A)).toEqual(["accept"]);
    expect(p(XB.B)).toEqual(["back"]);
    expect(p(XB.BACK)).toEqual(["back"]);
    expect(p(XB.START)).toEqual(["menu"]);
    expect(p(XB.DPAD_UP)).toEqual(["up"]);
    expect(p(XB.DPAD_DOWN)).toEqual(["down"]);
    expect(p(XB.DPAD_LEFT)).toEqual(["left"]);
    expect(p(XB.DPAD_RIGHT)).toEqual(["right"]);
    expect(p(XB.STICK_UP)).toEqual(["up"]);
    expect(p(XB.STICK_RIGHT)).toEqual(["right"]);
    expect(p(0x0100 | 0x0200 | 0x4000)).toEqual([]); // LB/RB/X chưa gán
  });

  it("giữ hướng: lặp sau 400 ms rồi mỗi 100 ms; nhả thì dừng", () => {
    const n = nav();
    expect(n.feed(0, XB.DPAD_DOWN)).toEqual(["down"]);
    expect(n.holding()).toBe(true);
    expect(n.tick(399)).toEqual([]);
    expect(n.tick(400)).toEqual(["down"]);
    expect(n.tick(450)).toEqual([]);
    expect(n.tick(500)).toEqual(["down"]);
    expect(n.tick(600)).toEqual(["down"]);
    n.feed(650, 0);
    expect(n.holding()).toBe(false);
    expect(n.tick(2000)).toEqual([]);
  });

  it("treo lâu (tiến trình bị khựng) chỉ lặp một lần, không bắn dồn", () => {
    const n = nav();
    n.feed(0, XB.DPAD_UP);
    expect(n.tick(5000)).toEqual(["up"]);
    expect(n.tick(5050)).toEqual([]);
  });

  it("chống rung: nhấn lại ngay sau khi vừa nhả (< 25 ms) bị bỏ, kể cả khi vẫn giữ", () => {
    const n = nav();
    expect(n.feed(0, XB.A)).toEqual(["accept"]);
    expect(n.feed(5, 0)).toEqual([]);
    expect(n.feed(10, XB.A)).toEqual([]); // nẩy
    expect(n.feed(60, XB.A)).toEqual([]); // vẫn giữ: không bắn trễ
    expect(n.feed(100, 0)).toEqual([]);
    expect(n.feed(200, XB.A)).toEqual(["accept"]); // nhấn thật sau đó
  });

  it("nhấn lại sau khoảng debounce thì tính", () => {
    const n = nav();
    n.feed(0, XB.A);
    n.feed(5, 0);
    expect(n.feed(40, XB.A)).toEqual(["accept"]);
  });

  it("hướng đối nhau bấm cùng lúc: bỏ cả hai (nhiễu)", () => {
    const n = nav();
    expect(n.feed(0, XB.DPAD_UP | XB.DPAD_DOWN)).toEqual([]);
    expect(n.feed(10, XB.DPAD_LEFT | XB.STICK_RIGHT)).toEqual([]);
    expect(n.feed(20, XB.DPAD_UP | XB.DPAD_DOWN | XB.A)).toEqual(["accept"]);
  });

  it("baseline: nút đang giữ khi vừa hết tạm dừng không phát, chỉ nhấn mới mới phát", () => {
    const n = nav();
    n.baseline(1000, XB.A | XB.DPAD_UP);
    expect(n.feed(1010, XB.A | XB.DPAD_UP)).toEqual([]);
    expect(n.feed(1100, 0)).toEqual([]);
    expect(n.feed(1200, XB.A)).toEqual(["accept"]);
  });

  it("reset quên mọi thứ", () => {
    const n = nav();
    n.feed(0, XB.DPAD_UP);
    n.reset();
    expect(n.holding()).toBe(false);
    expect(n.tick(9999)).toEqual([]);
  });
});

describe("parsePadLine", () => {
  it("dòng hợp lệ / lỗi / hỏng", () => {
    expect(parsePadLine('{"c":1,"b":4096}')).toEqual({ kind: "state", mask: 1, buttons: 4096 });
    expect(parsePadLine('{"c":0,"b":0}')).toEqual({ kind: "state", mask: 0, buttons: 0 });
    expect(parsePadLine('{"err":"xinput"}')).toEqual({ kind: "error" });
    for (const bad of ["", "x", "[]", "null", '{"c":16,"b":0}', '{"c":1}', '{"c":"1","b":0}', '{"c":1,"b":-1}', '{"c":1,"b":99999999}', '{"c":1.5,"b":0}']) expect(parsePadLine(bad)).toBeUndefined();
  });
});

describe("PAD_PROBE (nguyên tắc an toàn)", () => {
  it("chỉ dùng XInputGetState công khai, không inject/đọc bộ nhớ", () => {
    expect(PAD_PROBE).toContain("xinput1_4.dll");
    expect(PAD_PROBE).toContain("XInputGetState");
    for (const banned of ["ReadProcessMemory", "WriteProcessMemory", "CreateRemoteThread", "SetWindowsHookEx", "VirtualAllocEx", "OpenProcess", "LoadLibrary", "SendInput", "keybd_event"]) {
      expect(PAD_PROBE).not.toContain(banned);
    }
  });
});

// ---------------------------------------------------------------- Bộ điều khiển với nguồn giả

function fakeSource() {
  const procs: { onLine: (l: string) => void; onExit: (e: Error) => void; sent: string[]; stopped: boolean }[] = [];
  const source: PadSource = (onLine, onExit) => {
    const p = { onLine, onExit, sent: [] as string[], stopped: false };
    procs.push(p);
    return { send: (c) => { p.sent.push(c); }, stop: () => { p.stopped = true; } };
  };
  return { procs, source, cur: () => procs[procs.length - 1]! };
}
const line = (c: number, b: number) => JSON.stringify({ c, b });

describe("createGamepad", () => {
  let events: PadEvent[];
  let fs: ReturnType<typeof fakeSource>;
  let g: ReturnType<typeof createGamepad>;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    events = [];
    fs = fakeSource();
    g = createGamepad({ source: fs.source, onEvent: (e) => events.push(e), nav: { repeatDelayMs: 400, repeatIntervalMs: 100, debounceMs: 25 }, backoff: { initialMs: 100, maxMs: 100 } });
  });
  afterEach(() => { g.stop(); vi.useRealTimers(); });

  it("chưa start: không tiến trình, không timer", () => {
    expect(fs.procs).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(g.running()).toBe(false);
  });

  it("kết nối, nhấn, giữ để lặp, ngắt kết nối", async () => {
    g.start();
    expect(fs.procs).toHaveLength(1);
    fs.cur().onLine(line(0, 0));
    expect(events).toEqual([]); // chưa có tay cầm: im lặng
    fs.cur().onLine(line(1, 0));
    expect(events).toEqual([{ type: "connected", connected: true }]);
    expect(g.connected()).toBe(true);

    fs.cur().onLine(line(1, XB.A));
    expect(events.slice(1)).toEqual([{ type: "nav", action: "accept" }]);
    fs.cur().onLine(line(1, 0));

    events.length = 0;
    fs.cur().onLine(line(1, XB.DPAD_DOWN));
    expect(events).toEqual([{ type: "nav", action: "down" }]);
    await vi.advanceTimersByTimeAsync(450);
    expect(events.filter((e) => e.type === "nav")).toHaveLength(2); // đã lặp một lần
    await vi.advanceTimersByTimeAsync(300);
    expect(events.filter((e) => e.type === "nav").length).toBeGreaterThanOrEqual(4);
    fs.cur().onLine(line(1, 0));
    const n = events.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(events).toHaveLength(n); // nhả rồi: hết lặp
    expect(vi.getTimerCount()).toBe(0);

    fs.cur().onLine(line(0, 0));
    expect(events[events.length - 1]).toEqual({ type: "connected", connected: false });
    expect(g.connected()).toBe(false);
  });

  it("suspended: gửi S 1 cho probe, thôi phát phím nhưng vẫn báo connected", () => {
    g.start();
    fs.cur().onLine(line(1, 0));
    events.length = 0;
    g.setSuspended(true);
    expect(fs.cur().sent).toEqual(["S 1"]);
    expect(g.suspended()).toBe(true);
    fs.cur().onLine(line(1, XB.A));
    expect(events).toEqual([]);
    fs.cur().onLine(line(0, 0));
    expect(events).toEqual([{ type: "connected", connected: false }]);
    fs.cur().onLine(line(2, 0));
    expect(events[1]).toEqual({ type: "connected", connected: true });
  });

  it("đang giữ hướng thì bị tạm dừng: dừng lặp ngay", async () => {
    g.start();
    fs.cur().onLine(line(1, 0));
    fs.cur().onLine(line(1, XB.DPAD_UP));
    expect(vi.getTimerCount()).toBe(1);
    events.length = 0;
    g.setSuspended(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(events).toEqual([]);
  });

  it("hết tạm dừng: nút đang giữ không bắn, nhấn mới mới bắn", () => {
    g.start();
    fs.cur().onLine(line(1, 0));
    g.setSuspended(true);
    g.setSuspended(false);
    expect(fs.cur().sent).toEqual(["S 1", "S 0"]);
    events.length = 0;
    fs.cur().onLine(line(1, XB.A)); // probe phát lại trạng thái hiện tại sau S 0: đang giữ A từ trong game
    expect(events).toEqual([]);
    fs.cur().onLine(line(1, 0));
    vi.advanceTimersByTime(100);
    fs.cur().onLine(line(1, XB.A));
    expect(events).toEqual([{ type: "nav", action: "accept" }]);
  });

  it("hết tạm dừng khi không giữ gì: nhấn đầu tiên không bị nuốt", () => {
    g.start();
    fs.cur().onLine(line(1, 0));
    g.setSuspended(true);
    g.setSuspended(false);
    events.length = 0;
    fs.cur().onLine(line(1, 0)); // dòng phát lại bắt buộc sau S 0 (baseline)
    fs.cur().onLine(line(1, XB.START));
    expect(events).toEqual([{ type: "nav", action: "menu" }]);
  });

  it("tạm dừng trước khi start: probe mới nhận S 1 ngay", () => {
    g.setSuspended(true);
    g.start();
    expect(fs.cur().sent).toEqual(["S 1"]);
  });

  it("probe chết: báo mất kết nối rồi tự khởi động lại; stop thì không", async () => {
    g.start();
    fs.cur().onLine(line(1, 0));
    events.length = 0;
    fs.procs[0]!.onExit(new Error("chết"));
    expect(events).toEqual([{ type: "connected", connected: false }]);
    await vi.advanceTimersByTimeAsync(150);
    expect(fs.procs).toHaveLength(2);
    g.stop();
    expect(fs.procs[1]!.stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fs.procs).toHaveLength(2);
  });

  it("stop(): dừng probe, không timer; báo mất kết nối nếu đang nối", () => {
    g.start();
    fs.cur().onLine(line(1, 0));
    fs.cur().onLine(line(1, XB.DPAD_LEFT));
    events.length = 0;
    g.stop();
    expect(fs.procs[0]!.stopped).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(events).toEqual([{ type: "connected", connected: false }]);
    expect(g.running()).toBe(false);
  });

  it("dòng lỗi XInput (thiếu DLL): coi như không có tay cầm", () => {
    g.start();
    fs.cur().onLine(line(1, 0));
    events.length = 0;
    fs.cur().onLine('{"err":"xinput"}');
    expect(events).toEqual([{ type: "connected", connected: false }]);
  });

  it("dòng rác và người nghe ném lỗi không làm sập", () => {
    const bad = createGamepad({ source: fs.source, onEvent: () => { throw new Error("x"); } });
    bad.start();
    expect(() => { fs.cur().onLine("rác"); fs.cur().onLine(line(1, XB.A)); }).not.toThrow();
    bad.stop();
  });
});

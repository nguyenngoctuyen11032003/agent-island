import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { writeScript as defaultWriteScript } from "../modules/ps";
import { superviseLineProcess, MAX_LINE_BUFFER, type SpawnFn } from "../profiles/line-process";

/**
 * Điều khiển island bằng tay cầm XInput (M5, chỉ khi ở desktop, KHÔNG có game ở foreground). Electron-free.
 *
 * Cách đọc: một tiến trình PowerShell/C# thường trú gọi `XInputGetState` (xinput1_4.dll, API công khai của Windows).
 * XInputGetState chỉ ĐỌC trạng thái, không nuốt phím của game, không chèn gì vào tiến trình khác.
 *  - Không có tay cầm: dò kết nối mỗi `slowMs` (3 s); KHÔNG có vòng đọc nhanh.
 *  - Có tay cầm và không bị tạm dừng: đọc mỗi `fastMs` (~20 ms), chỉ in dòng khi nút đổi.
 *  - Bị tạm dừng (có game ở foreground): quay về dò kết nối chậm; vẫn báo `connected` nhưng không phát phím.
 * Giao thức probe → app (mỗi dòng JSON): {"c":<mặt nạ 4 khe>,"b":<mặt nạ nút>} hoặc {"err":"xinput"}.
 * app → probe (stdin): "S 1" (tạm dừng) / "S 0" (tiếp tục). Đóng stdin = thoát.
 */

export type PadAction = "up" | "down" | "left" | "right" | "accept" | "back" | "menu";
export type PadEvent = { type: "nav"; action: PadAction } | { type: "connected"; connected: boolean };

/** Bit nút XInput chuẩn + bit cần analog trái đã số hóa (có trễ) do probe thêm vào. */
export const XB = {
  DPAD_UP: 0x0001, DPAD_DOWN: 0x0002, DPAD_LEFT: 0x0004, DPAD_RIGHT: 0x0008,
  START: 0x0010, BACK: 0x0020,
  A: 0x1000, B: 0x2000,
  STICK_UP: 0x10000, STICK_DOWN: 0x20000, STICK_LEFT: 0x40000, STICK_RIGHT: 0x80000,
} as const;

const ACTION_BITS: Record<PadAction, number> = {
  up: XB.DPAD_UP | XB.STICK_UP,
  down: XB.DPAD_DOWN | XB.STICK_DOWN,
  left: XB.DPAD_LEFT | XB.STICK_LEFT,
  right: XB.DPAD_RIGHT | XB.STICK_RIGHT,
  accept: XB.A,
  back: XB.B | XB.BACK,
  menu: XB.START,
};
const ACTIONS = Object.keys(ACTION_BITS) as PadAction[];
const REPEATABLE = new Set<PadAction>(["up", "down", "left", "right"]);

// ---------------------------------------------------------------- Máy trạng thái phím (thuần)

export interface PadNavOptions {
  /** Giữ hướng bao lâu thì bắt đầu lặp. */
  repeatDelayMs?: number;
  repeatIntervalMs?: number;
  /** Nhấn lại trong khoảng này sau khi vừa nhả = nẩy phím, bỏ. */
  debounceMs?: number;
}
export interface PadNav {
  /** Nạp mặt nạ nút mới đọc được; trả các hành động nhấn mới. */
  feed(now: number, buttons: number): PadAction[];
  /** Gọi định kỳ khi đang giữ hướng; trả các lần lặp đến hạn. */
  tick(now: number): PadAction[];
  /** Có hướng đang giữ (cần timer lặp). */
  holding(): boolean;
  /** Quên mọi trạng thái (mất kết nối, tạm dừng). */
  reset(): void;
  /** Coi các nút đang giữ lúc này là "đã xử lý": chỉ nhấn MỚI mới phát (dùng khi vừa hết tạm dừng). */
  baseline(now: number, buttons: number): void;
}

interface ActionState { down: boolean; ignoring: boolean; lastRelease: number; nextRepeat: number }

export function createPadNav(o: PadNavOptions = {}): PadNav {
  const delay = o.repeatDelayMs ?? 400, every = o.repeatIntervalMs ?? 120, debounce = o.debounceMs ?? 25;
  const st = {} as Record<PadAction, ActionState>;
  const clear = () => { for (const a of ACTIONS) st[a] = { down: false, ignoring: false, lastRelease: -Infinity, nextRepeat: Infinity }; };
  clear();
  /** Mặt nạ sau khi bỏ hướng đối nhau bấm cùng lúc (lên+xuống, trái+phải: thường là nhiễu analog/dpad). */
  const sane = (b: number): number => {
    if ((b & ACTION_BITS.up) && (b & ACTION_BITS.down)) b &= ~(ACTION_BITS.up | ACTION_BITS.down);
    if ((b & ACTION_BITS.left) && (b & ACTION_BITS.right)) b &= ~(ACTION_BITS.left | ACTION_BITS.right);
    return b;
  };
  return {
    feed(now, buttons) {
      const b = sane(buttons);
      const out: PadAction[] = [];
      for (const a of ACTIONS) {
        const raw = (b & ACTION_BITS[a]) !== 0, s = st[a];
        if (raw) {
          if (s.down || s.ignoring) continue;
          if (now - s.lastRelease < debounce) { s.ignoring = true; continue; } // nẩy phím: bỏ cả lần nhấn này
          s.down = true; s.nextRepeat = REPEATABLE.has(a) ? now + delay : Infinity;
          out.push(a);
        } else {
          if (s.down || s.ignoring) s.lastRelease = now;
          s.down = false; s.ignoring = false; s.nextRepeat = Infinity;
        }
      }
      return out;
    },
    tick(now) {
      const out: PadAction[] = [];
      for (const a of ACTIONS) {
        const s = st[a];
        if (s.down && now >= s.nextRepeat) { out.push(a); s.nextRepeat = now + every; }
      }
      return out;
    },
    holding: () => ACTIONS.some((a) => st[a].down && st[a].nextRepeat !== Infinity),
    reset: clear,
    baseline(now, buttons) {
      clear();
      const b = sane(buttons);
      for (const a of ACTIONS) if (b & ACTION_BITS[a]) { st[a].ignoring = true; st[a].lastRelease = now; }
    },
  };
}

// ---------------------------------------------------------------- Giao thức probe

export type PadLine = { kind: "state"; mask: number; buttons: number } | { kind: "error" };
export function parsePadLine(line: string): PadLine | undefined {
  let j: unknown;
  try { j = JSON.parse(line); } catch { return undefined; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return undefined;
  const r = j as Record<string, unknown>;
  if (typeof r.err === "string") return { kind: "error" };
  const c = r.c, b = r.b;
  if (typeof c !== "number" || !Number.isInteger(c) || c < 0 || c > 15) return undefined;
  if (typeof b !== "number" || !Number.isInteger(b) || b < 0 || b > 0xfffff) return undefined;
  return { kind: "state", mask: c, buttons: b };
}

export const PAD_PROBE = String.raw`
param([int]$FastMs = 20, [int]$SlowMs = 3000)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public static class AiPad {
  [StructLayout(LayoutKind.Sequential)] struct GP { public ushort Buttons; public byte LT; public byte RT; public short LX; public short LY; public short RX; public short RY; }
  [StructLayout(LayoutKind.Sequential)] struct ST { public uint Packet; public GP Pad; }
  [DllImport("xinput1_4.dll", EntryPoint = "XInputGetState")] static extern uint Get14(uint i, out ST s);
  [DllImport("xinput1_3.dll", EntryPoint = "XInputGetState")] static extern uint Get13(uint i, out ST s);
  static bool use13, missing;
  static uint Get(uint i, out ST s) {
    s = new ST();
    if (!use13) { try { return Get14(i, out s); } catch (DllNotFoundException) { use13 = true; } }
    try { return Get13(i, out s); } catch (DllNotFoundException) { missing = true; return 1167; }
  }
  static volatile bool closed, susp, force;
  static bool su, sd, sl, sr;
  static bool Hys(bool on, int v) { return on ? v > 11469 : v > 16384; }
  public static void Run(int fastMs, int slowMs) {
    var t = new Thread(() => {
      try {
        string l;
        while ((l = Console.In.ReadLine()) != null) {
          if (l.StartsWith("S ")) { susp = l.Trim() == "S 1"; force = true; }
        }
      } catch {}
      closed = true;
    });
    t.IsBackground = true; t.Start();
    var sw = Stopwatch.StartNew();
    uint mask = 0, buttons = 0; int lastC = -1; long lastB = -1; long lastScan = -slowMs;
    bool reported = false;
    while (!closed) {
      bool fast = mask != 0 && !susp;
      long now = sw.ElapsedMilliseconds;
      ST s;
      if (!fast || now - lastScan >= slowMs) {
        uint nm = 0;
        for (uint i = 0; i < 4; i++) if (Get(i, out s) == 0) nm |= (1u << (int)i);
        mask = nm; lastScan = now;
        fast = mask != 0 && !susp;
      }
      if (missing && !reported) { reported = true; Console.Out.WriteLine("{\"err\":\"xinput\"}"); Console.Out.Flush(); }
      buttons = 0;
      if (fast) {
        for (uint i = 0; i < 4; i++) {
          if ((mask & (1u << (int)i)) == 0) continue;
          if (Get(i, out s) != 0) { mask &= ~(1u << (int)i); continue; }
          buttons |= s.Pad.Buttons;
          su = Hys(su, s.Pad.LY); sd = Hys(sd, -s.Pad.LY); sl = Hys(sl, -s.Pad.LX); sr = Hys(sr, s.Pad.LX);
          if (su) buttons |= 0x10000; if (sd) buttons |= 0x20000; if (sl) buttons |= 0x40000; if (sr) buttons |= 0x80000;
        }
      }
      if (force || (int)mask != lastC || (long)buttons != lastB) {
        force = false; lastC = (int)mask; lastB = buttons;
        try { Console.Out.WriteLine("{\"c\":" + mask + ",\"b\":" + buttons + "}"); Console.Out.Flush(); } catch { return; }
      }
      Thread.Sleep(fast ? fastMs : slowMs);
    }
  }
}
'@
[AiPad]::Run($FastMs, $SlowMs)
`;

// ---------------------------------------------------------------- Nguồn (tiến trình) và bộ điều khiển

export interface PadSourceHandle { send(cmd: string): void; stop(): void }
export type PadSource = (onLine: (line: string) => void, onExit: (err: Error) => void) => PadSourceHandle;

function spawnPadProcess(file: string, args: string[], onLine: (l: string) => void, onExit: (e: Error) => void, spawnFn: SpawnFn = spawn as unknown as SpawnFn): PadSourceHandle {
  let stopped = false;
  let p: ChildProcessWithoutNullStreams;
  try { p = spawnFn(file, args, { windowsHide: true }); }
  catch (e) { queueMicrotask(() => { if (!stopped) { stopped = true; onExit(e as Error); } }); return { send() { /* chưa có tiến trình */ }, stop() { stopped = true; } }; }
  let buf = "";
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (c: string) => {
    buf += c;
    if (buf.length > MAX_LINE_BUFFER) buf = "";
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (l) { try { onLine(l); } catch { /* người nghe hỏng không làm sập luồng đọc */ } }
    }
  });
  p.stderr.on("data", () => { /* im lặng */ });
  p.stdin.on("error", () => { /* EPIPE khi đã chết */ });
  p.on("error", (e) => { if (!stopped) { stopped = true; onExit(e); } });
  p.on("exit", (code) => { if (!stopped) { stopped = true; onExit(new Error(`probe tay cầm thoát (mã ${code ?? "?"})`)); } });
  return {
    send(cmd) { if (!stopped) { try { p.stdin.write(cmd + "\n"); } catch { /* đã chết */ } } },
    stop() {
      if (stopped) { try { p.kill(); } catch { /* đã chết */ } return; }
      stopped = true;
      try { p.stdin.end(); } catch { /* bỏ qua */ }
      const t = setTimeout(() => { try { p.kill(); } catch { /* đã chết */ } }, 1500);
      t.unref?.();
      p.once("exit", () => clearTimeout(t));
    },
  };
}

export interface GamepadOptions {
  onEvent(e: PadEvent): void;
  /** Mặc định: PowerShell probe XInput. Tiêm nguồn giả để test. */
  source?: PadSource;
  writeScript?: (name: string, body: string) => string;
  spawnFn?: SpawnFn;
  now?: () => number;
  fastMs?: number;
  slowMs?: number;
  nav?: PadNavOptions;
  /** Chu kỳ kiểm tra lặp phím khi đang giữ hướng (mặc định 30 ms). */
  repeatCheckMs?: number;
  backoff?: { initialMs: number; maxMs: number };
}
export interface Gamepad {
  /** Bắt đầu (chỉ chạy probe khi gọi). Idempotent. */
  start(): void;
  /** Dừng hẳn: không tiến trình, không timer. */
  stop(): void;
  /** true = có game ở foreground: thôi phát phím và thôi đọc nhanh, vẫn theo dõi kết nối. */
  setSuspended(s: boolean): void;
  running(): boolean;
  suspended(): boolean;
  connected(): boolean;
}

export function createGamepad(o: GamepadOptions): Gamepad {
  const now = o.now ?? Date.now;
  const nav = createPadNav(o.nav);
  const checkMs = o.repeatCheckMs ?? 30;
  let running = false, susp = false, conn = false, needBaseline = false;
  let handle: PadSourceHandle | undefined;
  let repeatTimer: ReturnType<typeof setInterval> | undefined;
  let sup: { start(): void; stop(): void } | undefined;

  const emit = (e: PadEvent) => { try { o.onEvent(e); } catch { /* người nghe hỏng không làm sập */ } };
  const stopRepeat = () => { if (repeatTimer) { clearInterval(repeatTimer); repeatTimer = undefined; } };
  const syncRepeat = () => {
    if (nav.holding() && !susp && running) {
      if (!repeatTimer) { repeatTimer = setInterval(() => { for (const a of nav.tick(now())) emit({ type: "nav", action: a }); if (!nav.holding()) stopRepeat(); }, checkMs); repeatTimer.unref?.(); }
    } else stopRepeat();
  };
  const setConnected = (c: boolean) => {
    if (c === conn) return;
    conn = c;
    if (!c) { nav.reset(); stopRepeat(); }
    emit({ type: "connected", connected: c });
  };

  const onLine = (line: string) => {
    const p = parsePadLine(line);
    if (!p) return;
    if (p.kind === "error") { setConnected(false); return; }
    setConnected(p.mask !== 0);
    if (!conn || susp) return;
    const t = now();
    if (needBaseline) { needBaseline = false; nav.baseline(t, p.buttons); syncRepeat(); return; }
    for (const a of nav.feed(t, p.buttons)) emit({ type: "nav", action: a });
    syncRepeat();
  };

  const factory: PadSource = o.source ?? ((ol, ox) => {
    const script = (o.writeScript ?? defaultWriteScript)("game-xinput.ps1", PAD_PROBE);
    const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-FastMs", String(o.fastMs ?? 20), "-SlowMs", String(o.slowMs ?? 3000)];
    return spawnPadProcess("powershell.exe", args, ol, ox, o.spawnFn);
  });

  return {
    start() {
      if (running) return;
      running = true;
      sup = superviseLineProcess({
        backoff: o.backoff,
        start: (ol, ox) => {
          const h = factory(ol, ox);
          handle = h;
          if (susp) h.send("S 1");
          return () => { if (handle === h) handle = undefined; h.stop(); };
        },
        onLine,
        onDead: () => { handle = undefined; setConnected(false); },
      });
      sup.start();
    },
    stop() {
      if (!running) return;
      running = false;
      stopRepeat();
      sup?.stop(); sup = undefined; handle = undefined;
      nav.reset(); needBaseline = false;
      if (conn) { conn = false; emit({ type: "connected", connected: false }); }
    },
    setSuspended(s) {
      if (s === susp) return;
      susp = s;
      nav.reset(); stopRepeat();
      needBaseline = !s;
      handle?.send(s ? "S 1" : "S 0");
    },
    running: () => running,
    suspended: () => susp,
    connected: () => conn,
  };
}

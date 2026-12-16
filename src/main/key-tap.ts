import { spawn as nodeSpawn } from "node:child_process";
import { writeScript } from "./modules/ps";

/**
 * Nhấn Ctrl hai lần (Ctrl, thả, Ctrl, thả thật nhanh) để bung/thu island.
 *
 * globalShortcut của Electron không bắt được Ctrl đứng một mình, nên trên Windows chạy một tiến trình PowerShell nền
 * có low-level keyboard hook (C# qua Add-Type, không thêm dependency native). Tiến trình đó KHÔNG gửi phím nào ra ngoài:
 * nó chỉ in "d <ms>" / "u <ms>" khi Ctrl xuống/lên và "x <ms>" khi có phím khác (không kèm mã phím), bỏ qua phím do
 * chương trình khác giả lập (cờ LLKHF_INJECTED). Việc nhận ra "hai lần" làm ở đây (DoubleTap) để kiểm thử được.
 *
 * Độ bền:
 *  - hook được gỡ rồi cài lại mỗi 5 phút (Windows có thể âm thầm gỡ hook nếu callback từng bị chậm);
 *  - tiến trình tự thoát khi stdin đóng (app thoát / bị kill) — không bao giờ mồ côi;
 *  - chết ngoài ý muốn → tự chạy lại với thời gian chờ tăng dần; chết dồn dập → dừng và ghi log.
 * Ý tưởng tham khảo (không chép code): key_tap.rs của Quiera Island (GPL-3.0).
 */

/** Giữ Ctrl lâu hơn mức này thì không phải "nhấn". */
export const TAP_MAX_MS = 400;
/** Lần nhấn thứ hai phải bắt đầu trong khoảng này sau khi thả lần đầu. */
export const GAP_MAX_MS = 400;

export type KeyKind = "d" | "u" | "x";

/** Thời gian của hook là GetTickCount (uint32, quay vòng ~49 ngày). */
const elapsed = (from: number, to: number) => (to - from) >>> 0;

/** Máy trạng thái nhận ra hai lần nhấn Ctrl "sạch" (không kèm phím khác, không giữ lâu). */
export class DoubleTap {
  private downAt: number | null = null;
  private dirty = false;
  private lastTapUp: number | null = null;

  /** Trả true đúng lúc thả Ctrl lần thứ hai. */
  step(kind: KeyKind, t: number): boolean {
    if (kind === "x") {
      if (this.downAt !== null) this.dirty = true;
      this.lastTapUp = null;
      return false;
    }
    if (kind === "d") {
      if (this.downAt !== null) return false; // tự lặp khi giữ phím
      if (this.lastTapUp !== null && elapsed(this.lastTapUp, t) > GAP_MAX_MS) this.lastTapUp = null;
      this.downAt = t;
      this.dirty = false;
      return false;
    }
    if (this.downAt === null) return false;
    const clean = !this.dirty && elapsed(this.downAt, t) <= TAP_MAX_MS;
    this.downAt = null;
    if (!clean) { this.lastTapUp = null; return false; }
    if (this.lastTapUp !== null) { this.lastTapUp = null; return true; }
    this.lastTapUp = t;
    return false;
  }

  reset() { this.downAt = null; this.dirty = false; this.lastTapUp = null; }
}

/** Một dòng từ tiến trình hook → sự kiện, hoặc null nếu không hợp lệ. */
export function parseKeyLine(line: string): { kind: KeyKind; t: number } | null {
  const m = /^([dux]) (\d{1,10})$/.exec(line.trim());
  return m ? { kind: m[1] as KeyKind, t: Number(m[2]) } : null;
}

const SCRIPT = String.raw`
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;
public static class AiCtrlTap {
  delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct KbInfo { public uint vk; public uint scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct Msg { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern int GetMessage(out Msg m, IntPtr hwnd, uint min, uint max);
  [DllImport("user32.dll")] static extern IntPtr SetTimer(IntPtr hwnd, IntPtr id, uint ms, IntPtr fn);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);
  static HookProc proc;
  static IntPtr hook = IntPtr.Zero;
  static char lastKind = ' ';
  static void Emit(char kind, uint time) {
    if (kind == lastKind) return;
    lastKind = kind;
    try { Console.Out.Write(kind + " " + time + "\n"); Console.Out.Flush(); } catch { Environment.Exit(0); }
  }
  static IntPtr OnKey(int code, IntPtr w, IntPtr l) {
    if (code >= 0) {
      KbInfo k = (KbInfo)Marshal.PtrToStructure(l, typeof(KbInfo));
      if ((k.flags & 0x10) == 0) {
        int m = w.ToInt32();
        bool down = m == 0x100 || m == 0x104, up = m == 0x101 || m == 0x105;
        bool ctrl = k.vk == 0xA2 || k.vk == 0xA3 || k.vk == 0x11;
        if (ctrl) { if (down) Emit('d', k.time); else if (up) Emit('u', k.time); }
        else if (down) Emit('x', k.time);
      }
    }
    return CallNextHookEx(hook, code, w, l);
  }
  static bool Install() {
    if (hook != IntPtr.Zero) UnhookWindowsHookEx(hook);
    hook = SetWindowsHookEx(13, proc, GetModuleHandle(null), 0);
    return hook != IntPtr.Zero;
  }
  public static void Run() {
    var watch = new Thread(() => { try { while (Console.In.ReadLine() != null) {} } catch {} Environment.Exit(0); });
    watch.IsBackground = true; watch.Start();
    proc = OnKey;
    if (!Install()) { Console.Out.WriteLine("E " + Marshal.GetLastWin32Error()); Console.Out.Flush(); Environment.Exit(2); }
    Console.Out.WriteLine("R"); Console.Out.Flush();
    SetTimer(IntPtr.Zero, IntPtr.Zero, 300000, IntPtr.Zero);
    Msg msg;
    while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) {
      if (msg.message == 0x113 && !Install()) Environment.Exit(3);
    }
  }
}
'@
[AiCtrlTap]::Run()
`;

/** Phần của ChildProcess mà watcher dùng (để test bằng đối tượng giả). */
export interface TapProcess {
  stdout: { setEncoding(e: "utf8"): unknown; on(ev: "data", fn: (c: string) => void): unknown };
  stderr: { on(ev: "data", fn: (c: unknown) => void): unknown };
  stdin: { on(ev: "error", fn: () => void): unknown };
  on(ev: "exit", fn: (code: number | null) => void): unknown;
  on(ev: "error", fn: (e: Error) => void): unknown;
  kill(): unknown;
}

export interface DoubleCtrlOptions {
  onDouble(): void;
  log?(m: string): void;
  /** Mặc định: powershell.exe chạy script ở trên (chỉ Windows). */
  spawn?: () => TapProcess;
  platform?: NodeJS.Platform;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

export interface DoubleCtrlWatch { start(): void; stop(): void; running(): boolean }

/** Tối đa 5 lần tự chạy lại trong 2 phút; chạy ổn ≥ 60 s thì đếm lại từ đầu. */
const MAX_RESTARTS = 5, RESTART_WINDOW_MS = 120_000, STABLE_MS = 60_000;

export function createDoubleCtrlWatch(o: DoubleCtrlOptions): DoubleCtrlWatch {
  const platform = o.platform ?? process.platform;
  const now = o.now ?? Date.now;
  const setTimer = o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const spawnProc = o.spawn ?? (() => nodeSpawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", writeScript("ctrl-tap.ps1", SCRIPT)], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }) as unknown as TapProcess);
  let proc: TapProcess | null = null;
  let wanted = false;
  let restartTimer: unknown = null;
  let crashes: number[] = [];
  let startedAt = 0;
  const tap = new DoubleTap();

  const launch = () => {
    restartTimer = null;
    if (!wanted) return;
    let p: TapProcess;
    try { p = spawnProc(); } catch (e) { o.log?.(`double-ctrl: không chạy được (${(e as Error).message})`); return onDied(); }
    proc = p;
    startedAt = now();
    tap.reset();
    let buf = "", dead = false;
    const died = (why: string) => { if (dead) return; dead = true; if (proc === p) proc = null; if (wanted) { o.log?.(`double-ctrl: ${why}`); onDied(); } };
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (c: string) => {
      buf += c;
      if (buf.length > 4096) buf = "";
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const ev = parseKeyLine(line);
        if (ev && tap.step(ev.kind, ev.t)) { try { o.onDouble(); } catch (e) { o.log?.(`double-ctrl: ${(e as Error).message}`); } }
      }
    });
    p.stderr.on("data", () => { /* im lặng */ });
    p.stdin.on("error", () => { /* tiến trình đã thoát */ });
    p.on("error", (e) => died(`lỗi tiến trình: ${e.message}`));
    p.on("exit", (code) => died(`tiến trình thoát (mã ${code ?? "?"})`));
  };

  const onDied = () => {
    if (!wanted || restartTimer) return;
    const t = now();
    if (startedAt && t - startedAt >= STABLE_MS) crashes = [];
    crashes = crashes.filter((x) => t - x < RESTART_WINDOW_MS);
    crashes.push(t);
    if (crashes.length > MAX_RESTARTS) { o.log?.("double-ctrl: lỗi liên tục, tạm dừng tới lần bật lại"); wanted = false; return; }
    restartTimer = setTimer(launch, 1000 * 2 ** (crashes.length - 1));
  };

  return {
    start() {
      if (platform !== "win32" || wanted) return;
      wanted = true;
      crashes = [];
      launch();
    },
    stop() {
      wanted = false;
      if (restartTimer) { clearTimer(restartTimer); restartTimer = null; }
      const p = proc; proc = null;
      if (p) { try { p.kill(); } catch { /* đã thoát */ } }
      tap.reset();
    },
    running: () => proc !== null,
  };
}

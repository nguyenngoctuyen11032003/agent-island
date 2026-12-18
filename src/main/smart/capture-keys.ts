import { spawn as nodeSpawn } from "node:child_process";
import { CAPTURE_TOOLS, procNameSet } from "../../core/smart-capture";
import { parseKeyLine, type CaptureKeyKind } from "../../core/smart-keys";
import { writeScript } from "../modules/ps";

/**
 * Nghe phím chụp/quay màn hình (Print Screen, Win+Shift+S, Win+Alt+PrtSc, Win+G, Win+Alt+R) bằng một tiến trình PowerShell nền
 * có low-level keyboard hook (cùng cơ chế như key-tap.ts của "Ctrl hai lần"; không thêm phụ thuộc native).
 * Tiến trình CHỈ in "<loại> <ms>" khi gặp đúng các tổ hợp trên; không in/ghi bất kỳ phím nào khác, không gửi phím ra ngoài.
 *
 * Vì sao có "ack": ảnh chụp Print Screen được lấy ngay khi phím tới hệ thống. Hook chạy TRƯỚC khi phím tới ứng dụng/shell,
 * nên hook in dòng rồi CHỜ (tối đa AckMs) cho tới khi main bật setContentProtection và trả "a\n"; chỉ sau đó mới cho phím đi tiếp.
 * Có ack thì chờ thêm SettleMs (12 ms) cho DWM áp bảo vệ; không có ack thì quá hạn AckMs vẫn cho đi (không bao giờ kẹt phím).
 * Chỉ các phím chụp bị trễ: thường ~14 ms, tối đa AckMs + SettleMs.
 * Độ bền: gỡ rồi cài lại hook mỗi 5 phút; tự thoát khi stdin đóng; chết ngoài ý muốn → chạy lại lùi dần, dồn dập → dừng.
 */
export const DEFAULT_ACK_MS = 60;
/** Chờ thêm sau ack để DWM áp bảo vệ trước khi phím được thả đi (đo thật, xem NOTES/ux-smart-core.md). */
export const DEFAULT_SETTLE_MS = 12;

export const KEYS_SCRIPT = String.raw`
param([int]$AckMs = 60, [int]$TestVk = 0, [int]$SettleMs = 12, [string]$Watch = '')
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
public static class AiCapKeys {
  delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct KbInfo { public uint vk; public uint scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct Msg { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern int GetMessage(out Msg m, IntPtr hwnd, uint min, uint max);
  [DllImport("user32.dll")] static extern IntPtr SetTimer(IntPtr hwnd, IntPtr id, uint ms, IntPtr fn);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);
  static HookProc proc;
  static IntPtr hook = IntPtr.Zero;
  static int ackMs = 60, testVk = 0, settleMs = 12;
  static uint lastVk = 0;
  static readonly AutoResetEvent ack = new AutoResetEvent(false);
  static readonly HashSet<string> watched = new HashSet<string>();
  // Tên (chữ thường, không .exe) của các công cụ quay đang chạy trong danh sách theo dõi. Một lần ~10-20 ms trong chính tiến trình này (rẻ hơn nhiều so với chạy tasklist).
  static string Procs() {
    var sb = new StringBuilder(); var seen = new HashSet<string>();
    try { foreach (var p in Process.GetProcesses()) { try { string n = p.ProcessName.ToLowerInvariant(); if (watched.Contains(n) && seen.Add(n)) { if (sb.Length > 0) sb.Append(','); sb.Append(n); } } catch {} finally { p.Dispose(); } } } catch {}
    return sb.ToString();
  }
  static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
  static void Emit(string kind, uint time) {
    ack.Reset();
    try { Console.Out.Write(kind + " " + time + "\n"); Console.Out.Flush(); } catch { Environment.Exit(0); }
    // Có ack: chờ thêm settleMs cho DWM áp bảo vệ lên khung hình kế tiếp (đo: island vắng khỏi ảnh sau ~5–8 ms kể từ lúc bảo vệ được đặt).
    if (ack.WaitOne(ackMs) && settleMs > 0) Thread.Sleep(settleMs);
  }
  static IntPtr OnKey(int code, IntPtr w, IntPtr l) {
    if (code >= 0) {
      KbInfo k = (KbInfo)Marshal.PtrToStructure(l, typeof(KbInfo));
      int m = w.ToInt32();
      bool down = m == 0x100 || m == 0x104, up = m == 0x101 || m == 0x105;
      if (up && k.vk == lastVk) lastVk = 0;
      if (down && k.vk != lastVk) {
        bool win = Down(0x5B) || Down(0x5C), shift = Down(0x10), alt = Down(0x12);
        string kind = null;
        if (k.vk == 0x2C || (testVk != 0 && k.vk == (uint)testVk)) kind = (win && alt) ? "gamebar" : "prtsc";
        else if (k.vk == 0x53 && win && shift) kind = "winshifts";
        else if (k.vk == 0x47 && win && !shift && !alt) kind = "gamebar";
        else if (k.vk == 0x52 && win && alt) kind = "gamerec";
        if (kind != null) { lastVk = k.vk; Emit(kind, k.time); }
      }
    }
    return CallNextHookEx(hook, code, w, l);
  }
  static bool Install() {
    if (hook != IntPtr.Zero) UnhookWindowsHookEx(hook);
    hook = SetWindowsHookEx(13, proc, GetModuleHandle(null), 0);
    return hook != IntPtr.Zero;
  }
  public static void Run(int ackMillis, int vk, int settle, string names) {
    foreach (var n in names.Split(',')) { var t = n.Trim().ToLowerInvariant(); if (t.Length > 0 && t.Length < 64) watched.Add(t); }
    ackMs = Math.Max(0, Math.Min(250, ackMillis)); testVk = vk; settleMs = Math.Max(0, Math.Min(100, settle));
    var watch = new Thread(() => {
      try { string line; while ((line = Console.In.ReadLine()) != null) { string c = line.Trim(); if (c == "a") ack.Set(); else if (c == "p") ThreadPool.QueueUserWorkItem(_ => { try { Console.Out.Write("P " + Procs() + "\n"); Console.Out.Flush(); } catch {} }); } } catch {}
      Environment.Exit(0);
    });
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
[AiCapKeys]::Run($AckMs, $TestVk, $SettleMs, $Watch)
`;

/** Phần của ChildProcess mà watcher dùng (để test bằng đối tượng giả). */
export interface KeysProcess {
  stdout: { setEncoding(e: "utf8"): unknown; on(ev: "data", fn: (c: string) => void): unknown };
  stderr: { on(ev: "data", fn: (c: unknown) => void): unknown };
  stdin: { on(ev: "error", fn: () => void): unknown; write(s: string): unknown; end(): unknown };
  on(ev: "exit", fn: (code: number | null) => void): unknown;
  on(ev: "error", fn: (e: Error) => void): unknown;
  kill(): unknown;
}

export interface CaptureKeysOptions {
  /**
   * Gọi ĐỒNG BỘ khi có phím chụp. Phải bật bảo vệ chụp trong chính lời gọi này: ngay khi hàm trả về, main gửi "ack" cho hook cho phím đi tiếp.
   */
  onKey(kind: CaptureKeyKind): void;
  log?(m: string): void;
  spawn?: () => KeysProcess;
  platform?: NodeJS.Platform;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  ackMs?: number;
  settleMs?: number;
  /** Chỉ dùng cho kiểm thử/đo: mã phím ảo phụ cũng được coi là "prtsc" (vd 0x87 = F24, không ứng dụng nào dùng). */
  testVk?: number;
}
export interface CaptureKeys {
  start(): void;
  stop(): void;
  running(): boolean;
  /** Hỏi tiến trình nghe phím xem công cụ quay nào đang chạy (rẻ: ~10–20 ms trong tiến trình đó). null = không hỏi được (chưa chạy/chết/quá hạn). */
  listProcesses(): Promise<Set<string> | null>;
}

/** Tên tiến trình công cụ quay cần theo dõi (chỉ loại "process"), truyền cho script. */
const WATCH_NAMES = CAPTURE_TOOLS.filter((t) => t.trigger === "process").flatMap((t) => t.exes).join(",");
const PROC_TIMEOUT_MS = 2500;

const MAX_RESTARTS = 5, RESTART_WINDOW_MS = 120_000, STABLE_MS = 60_000;

export function createCaptureKeys(o: CaptureKeysOptions): CaptureKeys {
  const platform = o.platform ?? process.platform;
  const now = o.now ?? Date.now;
  const setTimer = o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const ackMs = Math.max(0, Math.min(250, Math.trunc(o.ackMs ?? DEFAULT_ACK_MS)));
  const spawnProc = o.spawn ?? (() => nodeSpawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", writeScript("smart-capture-keys.ps1", KEYS_SCRIPT), "-AckMs", String(ackMs), "-TestVk", String(Math.trunc(o.testVk ?? 0)), "-SettleMs", String(Math.max(0, Math.min(100, Math.trunc(o.settleMs ?? DEFAULT_SETTLE_MS)))), "-Watch", WATCH_NAMES], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }) as unknown as KeysProcess);
  let proc: KeysProcess | null = null;
  let wanted = false;
  let restartTimer: unknown = null;
  let crashes: number[] = [];
  let startedAt = 0;
  let pending: { resolve(v: Set<string> | null): void; timer: unknown } | null = null;
  const settle = (v: Set<string> | null) => { const q = pending; pending = null; if (q) { clearTimer(q.timer); q.resolve(v); } };

  const launch = () => {
    restartTimer = null;
    if (!wanted) return;
    let p: KeysProcess;
    try { p = spawnProc(); } catch (e) { o.log?.(`capture-keys: không chạy được (${(e as Error).message})`); return onDied(); }
    proc = p;
    startedAt = now();
    let buf = "", dead = false;
    const died = (why: string) => { if (dead) return; dead = true; if (proc === p) proc = null; settle(null); if (wanted) { o.log?.(`capture-keys: ${why}`); onDied(); } };
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (c: string) => {
      buf += c;
      if (buf.length > 4096) buf = "";
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (line.startsWith("P") && /^P( .*)?\s*$/.test(line)) { settle(procNameSet(line.slice(1).trim().split(",").filter(Boolean))); continue; }
        const ev = parseKeyLine(line);
        if (!ev) continue;
        try { o.onKey(ev.kind); } catch (e) { o.log?.(`capture-keys: ${(e as Error).message}`); }
        try { p.stdin.write("a\n"); } catch { /* tiến trình đã thoát */ }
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
    if (crashes.length > MAX_RESTARTS) { o.log?.("capture-keys: lỗi liên tục, tạm dừng tới lần bật lại"); wanted = false; return; }
    restartTimer = setTimer(launch, 1000 * 2 ** (crashes.length - 1));
  };

  return {
    start() {
      if (platform !== "win32" || wanted) return;
      wanted = true;
      crashes = [];
      launch();
    },
    listProcesses() {
      const p = proc;
      if (!p || pending) return Promise.resolve(null);
      return new Promise<Set<string> | null>((resolve) => {
        pending = { resolve, timer: setTimer(() => settle(null), PROC_TIMEOUT_MS) };
        try { p.stdin.write("p\n"); } catch { settle(null); }
      });
    },
    stop() {
      wanted = false;
      settle(null);
      if (restartTimer) { clearTimer(restartTimer); restartTimer = null; }
      const p = proc; proc = null;
      if (p) { try { p.stdin.end(); } catch { /* bỏ qua */ } try { p.kill(); } catch { /* đã thoát */ } }
    },
    running: () => proc !== null,
  };
}

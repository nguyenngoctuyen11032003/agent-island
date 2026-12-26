import type { ForegroundFacts } from "../../core/profile-types";
import { writeScript as defaultWriteScript } from "../modules/ps";
import { join } from "node:path";
import { DATA_DIR } from "../paths";
import { spawnLineProcess, type SpawnFn } from "./line-process";
import { nativeProbeExe } from "./native-probe";

/**
 * Tín hiệu cửa sổ trước mặt cho bộ nhận diện hồ sơ (M4): một tiến trình PowerShell/C# thường trú, mỗi ~500 ms in MỘT dòng JSON
 * khi dữ liệu đổi. Đầy đủ hơn fullscreen-watch (không sửa file đó): thêm đường dẫn exe, tên lớp cửa sổ, qns (SHQueryUserNotificationState).
 * An toàn: chỉ GetForegroundWindow/GetWindowRect/GetClassName và QueryFullProcessImageName với PROCESS_QUERY_LIMITED_INFORMATION (0x1000);
 * không đọc bộ nhớ, không inject, không mở tiến trình game bằng quyền cao hơn (anti-cheat không bị chạm).
 * Không import electron; người tích hợp cắm islandMonitor() (khung màn hình island, pixel vật lý) nếu muốn lọc theo màn hình.
 */

export interface Rect { x: number; y: number; w: number; h: number }

export interface ForegroundSample {
  /** null = không có cửa sổ trước mặt. */
  facts: ForegroundFacts | null;
  /** SHQueryUserNotificationState (1..7); 0 = lỗi/không đọc được. */
  qns: number;
  /** Định danh cửa sổ (để biết phiên agent nào thuộc cửa sổ nào). */
  window?: { hwnd: number; pid: number };
  /** Khung màn hình chứa cửa sổ (pixel vật lý), nếu có. */
  monitor?: Rect;
}

const MAX_EXE = 64;
const MAX_PATH = 520;
const MAX_CLS = 128;

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const exeName = (s: string): string => s.trim().toLowerCase().replace(/\.exe$/, "");

/**
 * Một dòng JSON từ probe. undefined = dòng hỏng/không nhận ra (bỏ qua); facts null = không có cửa sổ trước mặt.
 * Trường thiếu lấy mặc định (chuỗi rỗng, false); chuỗi quá dài bị cắt; onIslandMonitor luôn true (watch tính lại theo monitor).
 */
export function parseForeground(line: string): ForegroundSample | undefined {
  let j: unknown;
  try { j = JSON.parse(line); } catch { return undefined; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return undefined;
  const r = j as Record<string, unknown>;
  const q = typeof r.qns === "number" && Number.isInteger(r.qns) && r.qns >= 1 && r.qns <= 7 ? r.qns : 0;
  if (r.none === true) return { facts: null, qns: q };
  // Phải có ít nhất một trường nhận diện, nếu không thì coi là dòng lạ.
  if (!("exe" in r || "path" in r || "cls" in r || "covers" in r)) return undefined;
  const b = (v: unknown) => v === true;
  const facts: ForegroundFacts = {
    exe: exeName(str(r.exe, MAX_EXE)), path: str(r.path, MAX_PATH), cls: str(r.cls, MAX_CLS),
    covers: b(r.covers), zoomed: b(r.zoomed), ignored: b(r.ignored), onIslandMonitor: true,
  };
  const s: ForegroundSample = { facts, qns: q };
  if (typeof r.hwnd === "number" && r.hwnd > 0 && typeof r.pid === "number" && r.pid > 0) s.window = { hwnd: r.hwnd, pid: r.pid };
  const m = r.mon;
  if (Array.isArray(m) && m.length === 4 && m.every((n) => typeof n === "number" && Number.isFinite(n))) {
    const [l, t, rr, bb] = m as number[];
    s.monitor = { x: l!, y: t!, w: rr! - l!, h: bb! - t! };
  }
  return s;
}

// ---------------------------------------------------------------- Probe

export interface ProbeStartOptions { intervalMs: number }
export interface ForegroundProbe {
  /** Bắt đầu đọc; trả hàm dừng. onLine: một dòng JSON; onExit: tiến trình dò chết ngoài ý muốn. */
  start(opts: ProbeStartOptions, onLine: (line: string) => void, onExit: (err: Error) => void): () => void;
}

/** Mã C# của probe (dùng cho cả bản PowerShell lẫn bản exe biên dịch sẵn bằng csc). */
export const FOREGROUND_PROBE_CS = String.raw`
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Collections.Generic;
public static class AiProfileFg {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int cb; public RECT mon; public RECT work; public uint flags; }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MI i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint flags, StringBuilder s, ref int size);
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int s);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern int RegOpenKeyEx(IntPtr root, string sub, int opt, int access, out IntPtr key);
  [DllImport("advapi32.dll")] static extern int RegNotifyChangeKeyValue(IntPtr key, bool subtree, int filter, IntPtr ev, bool async);
  static readonly object outLock = new object();
  static bool Say(string l) { lock (outLock) { try { Console.Out.WriteLine(l); Console.Out.Flush(); return true; } catch { return false; } } }
  // Theo dõi (chỉ quyền KEY_NOTIFY) khóa ghi việc dùng mic/camera/chụp màn hình; đổi thì báo một dòng. Không mở được thì im lặng: app hỏi theo nhịp cũ.
  static void WatchConsent() {
    IntPtr k;
    if (RegOpenKeyEx(new IntPtr(unchecked((int)0x80000001)), "Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore", 0, 0x10, out k) != 0) return;
    if (!Say("{\"consent\":0}")) return;
    while (!closed) { if (RegNotifyChangeKeyValue(k, true, 5, IntPtr.Zero, false) != 0) return; if (!Say("{\"consent\":1}")) return; Thread.Sleep(100); }
  }
  static readonly HashSet<string> Shell = new HashSet<string> { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow" };
  static volatile bool closed;
  static IntPtr cacheH = IntPtr.Zero; static uint cachePid = 0, cacheReal = 0; static string cachePath = "", cacheExe = "";
  static uint corePid; static uint hostPid;
  static bool Child(IntPtr h, IntPtr l) {
    var c = new StringBuilder(64); GetClassName(h, c, 64);
    if (c.ToString() == "Windows.UI.Core.CoreWindow") { uint p; GetWindowThreadProcessId(h, out p); if (p != hostPid) { corePid = p; return false; } }
    return true;
  }
  static string PathOf(uint pid) {
    IntPtr ph = OpenProcess(0x1000, false, pid);
    if (ph == IntPtr.Zero) return "";
    try { var sb = new StringBuilder(1024); int n = sb.Capacity; return QueryFullProcessImageName(ph, 0, sb, ref n) ? sb.ToString(0, n) : ""; }
    finally { CloseHandle(ph); }
  }
  static string J(string s) {
    var b = new StringBuilder();
    foreach (char c in s) {
      if (c == '"' || c == '\\') { b.Append('\\').Append(c); }
      else if (c < 32 || c > 126) { b.Append("\\u").Append(((int)c).ToString("x4")); }
      else b.Append(c);
    }
    return b.ToString();
  }
  static string B(bool v) { return v ? "true" : "false"; }
  public static void Main(string[] a) { int own = 0, iv = 500; if (a.Length > 0) int.TryParse(a[0], out own); if (a.Length > 1) int.TryParse(a[1], out iv); Run(own, Math.Max(100, iv)); }
  public static void Run(int own, int interval) {
    SetProcessDPIAware();
    var t = new Thread(() => { try { while (Console.In.ReadLine() != null) {} } catch {} closed = true; }); t.IsBackground = true; t.Start();
    var cw = new Thread(WatchConsent); cw.IsBackground = true; cw.Start();
    string last = "";
    while (!closed) {
      string line;
      int qns = 0; try { int s; if (SHQueryUserNotificationState(out s) == 0) qns = s; } catch {}
      IntPtr h = GetForegroundWindow();
      if (h == IntPtr.Zero) line = "{\"none\":true,\"qns\":" + qns + "}";
      else {
        uint pid; GetWindowThreadProcessId(h, out pid);
        var cls = new StringBuilder(256); GetClassName(h, cls, 256);
        string cn = cls.ToString();
        uint real = pid;
        if (cn == "ApplicationFrameWindow") { corePid = 0; hostPid = pid; EnumChildWindows(h, Child, IntPtr.Zero); if (corePid != 0) real = corePid; }
        if (h != cacheH || pid != cachePid || real != cacheReal) {
          cacheH = h; cachePid = pid; cacheReal = real;
          cachePath = PathOf(real);
          string n = "";
          if (cachePath.Length > 0) { n = System.IO.Path.GetFileNameWithoutExtension(cachePath); }
          else { try { n = System.Diagnostics.Process.GetProcessById((int)real).ProcessName; } catch { n = ""; } }
          cacheExe = n.ToLowerInvariant();
        }
        long ex = GetWindowLongPtr(h, -20).ToInt64();
        bool ignored = pid == (uint)own || Shell.Contains(cn) || (ex & 0x80) != 0;
        RECT r; GetWindowRect(h, out r);
        var mi = new MI(); mi.cb = Marshal.SizeOf(typeof(MI));
        IntPtr m = MonitorFromWindow(h, 2);
        bool hasMon = m != IntPtr.Zero && GetMonitorInfo(m, ref mi);
        bool covers = hasMon && r.L <= mi.mon.L && r.T <= mi.mon.T && r.R >= mi.mon.R && r.B >= mi.mon.B;
        line = "{\"exe\":\"" + J(cacheExe) + "\",\"path\":\"" + J(cachePath) + "\",\"cls\":\"" + J(cn) + "\",\"covers\":" + B(covers) + ",\"zoomed\":" + B(IsZoomed(h))
          + ",\"hwnd\":" + h.ToInt64() + ",\"pid\":" + pid + ",\"ignored\":" + B(ignored) + ",\"qns\":" + qns
          + (hasMon ? ",\"mon\":[" + mi.mon.L + "," + mi.mon.T + "," + mi.mon.R + "," + mi.mon.B + "]" : "") + "}";
      }
      if (line != last) { last = line; if (!Say(line)) return; }
      Thread.Sleep(interval);
    }
  }
}
`;

const PROBE = String.raw`
param([int]$OwnPid = 0, [int]$IntervalMs = 500)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
` + FOREGROUND_PROBE_CS + String.raw`
'@
[AiProfileFg]::Run($OwnPid, $IntervalMs)
`;

export const FOREGROUND_PROBE_SCRIPT = PROBE;

export interface PowershellForegroundProbeOptions {
  ownPid?: number;
  /** Ghi script ra đĩa, trả đường dẫn. Mặc định: ~/.agent-island/profile-foreground.ps1 (cùng cơ chế các module khác). */
  writeScript?: (name: string, body: string) => string;
  spawnFn?: SpawnFn;
  /** Đường dẫn exe biên dịch sẵn; chưa có thì trả undefined và gọi `onReady` khi biên dịch xong. Tiêm để test. */
  native?: (onReady: (exe: string) => void) => string | undefined;
}

/** Probe thật (Windows): một tiến trình PowerShell + C#, tham số dạng mảng (không qua shell). */
export function powershellForegroundProbe(o: PowershellForegroundProbeOptions = {}): ForegroundProbe {
  // Đường nhẹ: exe C# biên dịch sẵn (~15 MB, không conhost; PowerShell ~80 MB). Chỉ khi chạy thật (không tiêm writeScript/spawnFn như test).
  const native = o.native ?? (!o.writeScript && !o.spawnFn && process.platform === "win32" ? (cb: (exe: string) => void) => nativeProbeExe(join(DATA_DIR, "bin"), "profile-fg", FOREGROUND_PROBE_CS, undefined, [], cb) : () => undefined);
  /** Exe từng thoát mà chưa in dòng nào (phần mềm diệt virus chặn…): dùng PowerShell tới hết phiên app. */
  let nativeBad = false;
  return {
    start(opts, onLine, onExit) {
      const interval = Math.max(100, Math.min(5000, Math.trunc(opts.intervalMs)));
      const own = Math.trunc(o.ownPid ?? process.pid);
      const runExe = (exe: string, line: (l: string) => void, exit: (e: Error) => void) => {
        let spoke = false;
        return spawnLineProcess(exe, [String(own), String(interval)], (l) => { spoke = true; line(l); }, (e) => { if (!spoke) nativeBad = true; exit(e); }, o.spawnFn);
      };
      let stopped = false, stopNow: () => void = () => {}, stopNext: (() => void) | undefined;
      // Lần chạy đầu sau khi cài: PowerShell chạy ngay, exe biên dịch xong thì thay thế LIỀN (dòng đầu của exe tới rồi mới dừng PowerShell), khỏi giữ ~80 MB tới lần mở app sau.
      const swap = (exe: string) => {
        if (stopped || nativeBad) return;
        let on = false;
        const stopExe = (stopNext = runExe(exe,
          (l) => { if (stopped) return; if (!on) { on = true; stopNow(); stopNow = stopExe; stopNext = undefined; } onLine(l); },
          (e) => { if (on && !stopped) { stopped = true; onExit(e); } }));
      };
      const exe = nativeBad ? undefined : native(swap);
      if (exe) return runExe(exe, onLine, onExit);
      const write = o.writeScript ?? defaultWriteScript;
      const script = write("profile-foreground.ps1", PROBE);
      stopNow = spawnLineProcess("powershell.exe",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-OwnPid", String(own), "-IntervalMs", String(interval)],
        onLine, (e) => { if (!stopped) { stopped = true; stopNext?.(); onExit(e); } }, o.spawnFn);
      return () => { stopped = true; stopNow(); stopNext?.(); };
    },
  };
}

// ---------------------------------------------------------------- Watch

export interface ForegroundWatchOptions {
  /** Mặc định: powershellForegroundProbe() trên Windows; nền tảng khác không làm gì. */
  probe?: ForegroundProbe;
  /** Gọi khi dữ liệu đổi (facts null = không có cửa sổ, hoặc probe đang chết). */
  onChange(facts: ForegroundFacts | null, qns: number): void;
  intervalMs?: number;
  /** Khung màn hình của island (pixel vật lý). Không có/undefined → mọi màn hình đều tính là màn hình island. */
  islandMonitor?(): Rect | undefined;
  /** Lùi dần khi probe chết: bắt đầu 1 s, nhân đôi, tối đa 60 s. Tiêm để test. */
  backoff?: { initialMs: number; maxMs: number };
  log?(msg: string): void;
}
export interface ForegroundWatch {
  start(): void;
  /** Dừng êm (đóng stdin, kill nếu cần), hủy lịch khởi động lại. */
  stop(): void;
  /** Tính lại onIslandMonitor với mẫu cuối (khi màn hình/island đổi). */
  refresh(): void;
  /** Đổi nhịp poll (ms); null = tạm dừng hẳn (máy ngủ). Đổi nhịp khởi động lại probe một lần; giữ nguyên mẫu cuối để hồ sơ không nháy. */
  setPace(ms: number | null): void;
  current(): { facts: ForegroundFacts | null; qns: number };
}

/** Màn hình phóng 125%, 150%: đổi qua lại giữa điểm ảnh và đơn vị thường lệch 1–2 px, vẫn là cùng một màn hình. */
const sameRect = (a: Rect, b: Rect) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h)) <= 3;

export function createForegroundWatch(o: ForegroundWatchOptions): ForegroundWatch {
  let intervalMs = o.intervalMs ?? 500;
  let paused = false;
  const bo = o.backoff ?? { initialMs: 1000, maxMs: 60_000 };
  let running = false;
  let stopProbe: (() => void) | undefined;
  let restartTimer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let raw: ForegroundSample | undefined;
  let facts: ForegroundFacts | null = null;
  let qns = 0;
  let key = JSON.stringify([null, 0]);

  const compute = (): { facts: ForegroundFacts | null; qns: number } => {
    if (!raw || !raw.facts) return { facts: null, qns: raw?.qns ?? 0 };
    const isl = o.islandMonitor?.();
    const onIsland = !isl || !raw.monitor || sameRect(isl, raw.monitor);
    return { facts: { ...raw.facts, onIslandMonitor: onIsland }, qns: raw.qns };
  };
  const emit = () => {
    const c = compute();
    const k = JSON.stringify([c.facts, c.qns]);
    if (k === key) return;
    key = k; facts = c.facts; qns = c.qns;
    try { o.onChange(facts, qns); } catch (e) { o.log?.(`onChange lỗi: ${(e as Error).message}`); }
  };
  const launch = () => {
    restartTimer = undefined;
    if (!running || paused) return;
    const probe = o.probe ?? (process.platform === "win32" ? powershellForegroundProbe() : undefined);
    if (!probe) return;
    let dead = false;
    const stop = probe.start({ intervalMs },
      (line) => {
        if (dead) return;
        const s = parseForeground(line);
        if (!s) return;
        attempt = 0; // probe khỏe: đặt lại lùi dần
        raw = s; emit();
      },
      (err) => {
        if (dead) return;
        dead = true; stopProbe = undefined; raw = undefined;
        emit();
        if (!running) return;
        const wait = Math.min(bo.maxMs, bo.initialMs * 2 ** attempt);
        attempt++;
        o.log?.(`probe tiền cảnh dừng (${err.message}); khởi động lại sau ${wait} ms`);
        restartTimer = setTimeout(launch, wait);
      });
    if (!dead) stopProbe = () => { dead = true; stop(); };
  };
  return {
    start() { if (running) return; running = true; attempt = 0; launch(); },
    stop() {
      running = false;
      if (restartTimer) { clearTimeout(restartTimer); restartTimer = undefined; }
      const s = stopProbe; stopProbe = undefined;
      try { s?.(); } catch { /* đã chết */ }
      raw = undefined; emit();
    },
    refresh: emit,
    setPace(ms) {
      const wantPause = ms === null;
      const next = wantPause ? intervalMs : Math.max(100, Math.min(5000, Math.trunc(ms)));
      if (wantPause === paused && next === intervalMs) return;
      paused = wantPause; intervalMs = next;
      if (!running) return;
      // Dừng probe cũ (nếu có) và hủy lịch khởi động lại; mẫu cuối giữ nguyên.
      if (restartTimer) { clearTimeout(restartTimer); restartTimer = undefined; }
      const s = stopProbe; stopProbe = undefined;
      try { s?.(); } catch { /* đã chết */ }
      attempt = 0;
      if (!paused) launch();
    },
    current: () => ({ facts, qns }),
  };
}

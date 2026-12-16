import { spawn } from "node:child_process";
import { writeScript } from "./ps";

/**
 * Tránh toàn màn hình (Agent F): app đang toàn màn hình (game, video, F11, trình chiếu) trên màn hình của island
 * → island nhường chỗ. Quyết định là hàm thuần trên vài "sự kiện" Win32 (test được bằng adapter giả);
 * adapter thật là một tiến trình PowerShell/C# đọc cửa sổ trước mặt 2 lần/giây, chỉ in khi đổi.
 * Không import electron: người tích hợp nối vào window.ts/index.ts (xem NOTES/peeks-media.md).
 * Ý tưởng tham khảo: quiera-island src-tauri/src/platform/windows/fullscreen.rs (GPL-3.0), viết lại.
 */

export interface Rect { x: number; y: number; w: number; h: number }
export interface FgFacts {
  /** Khung cửa sổ phủ kín màn hình chứa nó. */
  covers: boolean;
  /** Đang phóng to (cửa sổ thường, kể cả khi taskbar tự ẩn). */
  zoomed: boolean;
  /** Desktop, taskbar, cửa sổ tool (Alt+Tab, flyout) hoặc chính Agent Island. */
  ignored: boolean;
  /** Windows báo app Direct3D độc quyền / chế độ trình chiếu (SHQueryUserNotificationState). */
  exclusive: boolean;
  /** Tên tiến trình (không .exe), để so danh sách ngoại lệ. */
  exe: string;
  /** Khung màn hình (pixel vật lý) chứa cửa sổ. */
  monitor?: Rect;
}
export interface FsConfig { enabled: boolean; exceptions: readonly string[] }

const exeName = (s: string) => s.trim().toLowerCase().replace(/\.exe$/, "");
const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** `island`: khung màn hình của island (pixel vật lý, cùng hệ tọa độ với monitor). Không có → mọi màn hình đều tính. */
export function decideFullscreen(f: FgFacts | undefined | null, cfg: FsConfig, island?: Rect): boolean {
  if (!cfg.enabled || !f) return false;
  if (f.exe && cfg.exceptions.some((e) => exeName(e) === exeName(f.exe))) return false;
  if (island && f.monitor && !sameRect(island, f.monitor)) return false;
  if (f.exclusive) return true;
  return f.covers && !f.zoomed && !f.ignored;
}

/** Một dòng JSON từ tiến trình dò. null = không có cửa sổ trước mặt; undefined = dòng hỏng. */
export function parseFacts(line: string): FgFacts | null | undefined {
  let j: unknown;
  try { j = JSON.parse(line); } catch { return undefined; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return undefined;
  const r = j as Record<string, unknown>;
  if (r.none === true) return null;
  const b = (v: unknown) => v === true;
  const f: FgFacts = { covers: b(r.covers), zoomed: b(r.zoomed), ignored: b(r.ignored), exclusive: b(r.exclusive), exe: typeof r.exe === "string" ? r.exe.slice(0, 64) : "" };
  const m = r.mon;
  if (Array.isArray(m) && m.length === 4 && m.every((n) => typeof n === "number" && Number.isFinite(n))) {
    const [l, t, rr, bb] = m as number[];
    f.monitor = { x: l!, y: t!, w: rr! - l!, h: bb! - t! };
  }
  return f;
}

export interface FullscreenProbe {
  /** Bắt đầu đọc; trả hàm dừng. onExit: tiến trình dò chết ngoài ý muốn. */
  start(onFacts: (f: FgFacts | null) => void, onExit: (err: Error) => void): () => void;
}

const PROBE = String.raw`
param([int]$OwnPid = 0)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Collections.Generic;
public static class AiFsProbe {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int cb; public RECT mon; public RECT work; public uint flags; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MI i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int s);
  static readonly HashSet<string> Shell = new HashSet<string> { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow" };
  static volatile bool closed;
  static Dictionary<uint, string> names = new Dictionary<uint, string>();
  static string Exe(uint pid) {
    string n; if (names.TryGetValue(pid, out n)) return n;
    try { n = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { n = ""; }
    if (names.Count > 200) names.Clear();
    names[pid] = n; return n;
  }
  static string Esc(string s) { var b = new StringBuilder(); foreach (char c in s) { if (char.IsLetterOrDigit(c) || c == '.' || c == '_' || c == '-' || c == ' ') b.Append(c); } return b.ToString(); }
  public static void Run(int own) {
    SetProcessDPIAware();
    var t = new Thread(() => { try { while (Console.In.ReadLine() != null) {} } catch {} closed = true; }); t.IsBackground = true; t.Start();
    string last = "";
    while (!closed) {
      string line;
      IntPtr h = GetForegroundWindow();
      if (h == IntPtr.Zero) line = "{\"none\":true}";
      else {
        uint pid; GetWindowThreadProcessId(h, out pid);
        var cls = new StringBuilder(256); GetClassName(h, cls, 256);
        long ex = GetWindowLongPtr(h, -20).ToInt64();
        bool ignored = pid == (uint)own || Shell.Contains(cls.ToString()) || (ex & 0x80) != 0;
        RECT r; GetWindowRect(h, out r);
        var mi = new MI(); mi.cb = Marshal.SizeOf(typeof(MI));
        IntPtr m = MonitorFromWindow(h, 2);
        bool hasMon = m != IntPtr.Zero && GetMonitorInfo(m, ref mi);
        bool covers = hasMon && r.L <= mi.mon.L && r.T <= mi.mon.T && r.R >= mi.mon.R && r.B >= mi.mon.B;
        int st = 0; SHQueryUserNotificationState(out st);
        bool excl = st == 3 || st == 4;
        line = "{\"covers\":" + (covers ? "true" : "false") + ",\"zoomed\":" + (IsZoomed(h) ? "true" : "false") + ",\"ignored\":" + (ignored ? "true" : "false")
          + ",\"exclusive\":" + (excl ? "true" : "false") + ",\"exe\":\"" + Esc(Exe(pid)) + "\""
          + (hasMon ? ",\"mon\":[" + mi.mon.L + "," + mi.mon.T + "," + mi.mon.R + "," + mi.mon.B + "]" : "") + "}";
      }
      if (line != last) { last = line; try { Console.Out.WriteLine(line); Console.Out.Flush(); } catch { return; } }
      Thread.Sleep(500);
    }
  }
}
'@
[AiFsProbe]::Run($OwnPid)
`;

/** Adapter thật (Windows): PowerShell + C#, tham số dạng mảng (không qua shell). */
export function powershellProbe(ownPid = process.pid): FullscreenProbe {
  return {
    start(onFacts, onExit) {
      const script = writeScript("fullscreen.ps1", PROBE);
      const p = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-OwnPid", String(Math.trunc(ownPid))], { windowsHide: true });
      let buf = "", stopped = false;
      p.stdout.setEncoding("utf8");
      p.stdout.on("data", (c: string) => {
        buf += c;
        if (buf.length > 64 * 1024) buf = "";
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          const f = l ? parseFacts(l) : undefined;
          if (f !== undefined) onFacts(f);
        }
      });
      p.stderr.on("data", () => { /* im lặng */ });
      p.stdin.on("error", () => { /* bỏ qua */ });
      p.on("error", (e) => { if (!stopped) { stopped = true; onExit(e); } });
      p.on("exit", (code) => { if (!stopped) { stopped = true; onExit(new Error(`fullscreen probe thoát (mã ${code ?? "?"})`)); } });
      return () => { stopped = true; p.kill(); };
    },
  };
}

export interface FullscreenWatchOptions {
  /** Mặc định: powershellProbe() trên Windows; nền tảng khác không làm gì. */
  probe?: FullscreenProbe;
  config(): FsConfig;
  /** Khung màn hình của island, pixel vật lý (Electron: screen.dipToScreenRect(null, display.bounds)). */
  islandMonitor?(): Rect | undefined;
  /** Gọi khi trạng thái đổi: true = island nên nhường chỗ (ẩn), false = hiện lại. */
  onChange(fullscreen: boolean, facts?: FgFacts | null): void;
  log?(msg: string): void;
}

export interface FullscreenWatch { start(): void; stop(): void; refresh(): void; isFullscreen(): boolean }

/** Theo dõi toàn màn hình. Gọi refresh() khi cài đặt / màn hình đổi để tính lại ngay với sự kiện cuối. */
export function createFullscreenWatch(o: FullscreenWatchOptions): FullscreenWatch {
  let facts: FgFacts | null | undefined;
  let fs = false;
  let stopProbe: (() => void) | undefined;
  const set = (v: boolean) => { if (v === fs) return; fs = v; try { o.onChange(v, facts); } catch (e) { o.log?.(`onChange lỗi: ${(e as Error).message}`); } };
  const evaluate = () => set(decideFullscreen(facts, o.config(), o.islandMonitor?.()));
  return {
    start() {
      if (stopProbe) return;
      const probe = o.probe ?? (process.platform === "win32" ? powershellProbe() : undefined);
      if (!probe) return;
      stopProbe = probe.start((f) => { facts = f; evaluate(); }, (err) => {
        stopProbe = undefined; facts = undefined;
        o.log?.(`tránh toàn màn hình tạm ngừng: ${err.message}`);
        set(false);
      });
    },
    stop() { const s = stopProbe; stopProbe = undefined; s?.(); facts = undefined; set(false); },
    refresh: evaluate,
    isFullscreen: () => fs,
  };
}

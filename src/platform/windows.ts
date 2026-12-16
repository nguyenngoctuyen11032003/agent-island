import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { FocusResult, FocusTarget } from "./index";

/**
 * Best-effort: đi ngược chuỗi tiến trình cha của PID Claude để tìm cửa sổ cấp cao nhất có tiêu đề
 * (Windows Terminal, conhost, Code.exe...). Với VS Code, nếu cùng một Code.exe có nhiều cửa sổ
 * thì chọn cửa sổ có tiêu đề chứa tên project.
 */
const SCRIPT = String.raw`
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class W {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  // Vượt foreground lock: nhấn/nhả Alt, rồi AttachThreadInput nếu vẫn bị chặn.
  public static bool Raise(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    if (SetForegroundWindow(h) && GetForegroundWindow() == h) return true;
    uint pid; uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    uint me = GetCurrentThreadId();
    bool att = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
    try { BringWindowToTop(h); ShowWindow(h, 5); SetForegroundWindow(h); }
    finally { if (att) AttachThreadInput(me, fg, false); }
    return GetForegroundWindow() == h;
  }
  // Chuỗi tiến trình cha bằng Toolhelp32 (vài ms), thay cho Get-CimInstance từng cấp (~100 ms mỗi cấp).
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct PE { public uint dwSize, cntUsage, th32ProcessID; public IntPtr th32DefaultHeapID; public uint th32ModuleID, cntThreads, th32ParentProcessID; public int pcPriClassBase; public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string szExeFile; }
  [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr CreateToolhelp32Snapshot(uint f, uint p);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool Process32FirstW(IntPtr s, ref PE e);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool Process32NextW(IntPtr s, ref PE e);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public static List<int> Chain(int pid) {
    var par = new Dictionary<int,int>();
    IntPtr s = CreateToolhelp32Snapshot(2, 0);
    var e = new PE(); e.dwSize = (uint)Marshal.SizeOf(typeof(PE));
    if (Process32FirstW(s, ref e)) { do { par[(int)e.th32ProcessID] = (int)e.th32ParentProcessID; } while (Process32NextW(s, ref e)); }
    CloseHandle(s);
    var r = new List<int>(); int cur = pid;
    for (int g = 0; cur > 0 && g < 12; g++) { r.Add(cur); int p; if (!par.TryGetValue(cur, out p) || p == cur) break; cur = p; }
    return r;
  }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  public static List<object[]> All() {
    var r = new List<object[]>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      int n = GetWindowTextLength(h); if (n == 0) return true;
      var sb = new StringBuilder(n + 1); GetWindowText(h, sb, sb.Capacity);
      uint pid; GetWindowThreadProcessId(h, out pid);
      r.Add(new object[] { h, (int)pid, sb.ToString() }); return true; }, IntPtr.Zero);
    return r;
  }
}
"@
function Focus([int]$ProcId, [string]$Project, [int]$Vscode) {
  $wins = [W]::All()
  if ($Vscode -eq 1) {
    $c = $wins | Where-Object { $_[2] -like "*$Project*" -and $_[2] -like "*Visual Studio Code*" } | Select-Object -First 1
    if ($c) { if ([W]::Raise($c[0])) { return "ok:vscode" } else { return "fail" } }
  }
  foreach ($id in [W]::Chain($ProcId)) {
    $c = $wins | Where-Object { $_[1] -eq $id } | Select-Object -First 1
    if ($c) { if ([W]::Raise($c[0])) { return "ok:" + $c[2] } else { return "fail" } }
  }
  if ($Vscode -eq 1) {
    $c = $wins | Where-Object { $_[2] -like "*Visual Studio Code*" } | Select-Object -First 1
    if ($c) { if ([W]::Raise($c[0])) { return "ok:vscode-any" } else { return "fail" } }
  }
  return "none"
}
# Tiến trình chạy sẵn: mỗi dòng vào là một yêu cầu "pid<TAB>vscode<TAB>project", trả một dòng kết quả.
[Console]::Out.WriteLine("ready")
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $a = $line.Split([char]9, 3)
  try { $r = Focus ([int]$a[0]) ($a[2]) ([int]$a[1]) } catch { $r = "fail" }
  [Console]::Out.WriteLine($r)
}
`;

let scriptPath: string | undefined;
function ensureScript(): string {
  if (scriptPath) return scriptPath;
  const dir = join(homedir(), ".agent-island");
  mkdirSync(dir, { recursive: true });
  scriptPath = join(dir, "focus.ps1");
  writeFileSync(scriptPath, "\ufeff" + SCRIPT); // BOM để PowerShell 5.1 đọc UTF-8
  return scriptPath;
}

// Một PowerShell sống lâu: kiểu C# chỉ biên dịch một lần (trước đây mỗi lần bấm mất ~2–3 s: khởi động + biên dịch + WMI).
let worker: ChildProcessWithoutNullStreams | null = null;
let buf = "";
let ready = false;
const queue: Array<(line: string | null) => void> = [];
function getWorker(): ChildProcessWithoutNullStreams {
  if (worker && worker.exitCode === null && !worker.stdin.destroyed) return worker;
  ready = false; buf = "";
  const w = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ensureScript()], { windowsHide: true });
  w.stdout.setEncoding("utf8");
  w.stdout.on("data", (d: string) => {
    buf += d;
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      if (!ready && line === "ready") { ready = true; continue; }
      queue.shift()?.(line);
    }
  });
  w.stderr.on("data", () => {});
  w.on("error", () => {}); w.stdin.on("error", () => {});
  w.on("close", () => { if (worker === w) worker = null; queue.splice(0).forEach((f) => f(null)); });
  worker = w;
  return w;
}

/** Khởi động sẵn tiến trình focus (gọi lúc app rảnh) để lần bấm đầu tiên cũng nhanh. */
export function prewarmFocus(): void {
  try { const w = getWorker(); queue.push(() => {}); w.stdin.write("0\t0\t\n"); } catch { /* bỏ qua */ }
}
export function stopFocusWorker(): void { worker?.kill(); worker = null; }

export function focusWindow(t: FocusTarget): Promise<FocusResult> {
  return new Promise((resolve) => {
    if (!t.pid && !t.vscode) return resolve({ ok: false, message: "Không biết tiến trình của phiên này" });
    let w: ChildProcessWithoutNullStreams;
    try { w = getWorker(); } catch { return resolve({ ok: false, message: "Không thể focus cửa sổ" }); }
    const timer = setTimeout(() => { const i = queue.indexOf(done); if (i >= 0) queue.splice(i, 1); stopFocusWorker(); resolve({ ok: false, message: "Không thể focus cửa sổ" }); }, 8000);
    function done(line: string | null) {
      clearTimeout(timer);
      // "fail": thấy cửa sổ nhưng Windows chặn đưa lên trước; "none": không thấy.
      resolve(line?.startsWith("ok:") ? { ok: true, message: "" }
        : line === "fail" ? { ok: false, message: "Windows chặn đưa cửa sổ lên trên; hãy bấm vào cửa sổ terminal" }
        : { ok: false, message: "Không tìm thấy cửa sổ của phiên này" });
    }
    queue.push(done);
    w.stdin.write(`${Math.trunc(t.pid ?? 0)}\t${t.vscode ? 1 : 0}\t${t.projectName.replace(/[\t\r\n]/g, " ")}\n`);
  });
}

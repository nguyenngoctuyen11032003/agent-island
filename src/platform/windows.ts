import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "../main/paths";
import { createIdleTimer } from "../main/app/idle-timer";
import type { FocusResult, FocusTarget } from "./index";
import { readIdeFolders } from "./ide-windows";
import { IDE_EXES, MESSAGES, parseTabDump, parseWindowDump, pickTab, pickWindow } from "./window-pick";

/**
 * Phần gọi Win32 (mỏng): tiến trình PowerShell sống lâu trả danh sách cửa sổ + chuỗi tiến trình cha (một dòng JSON thuần ASCII)
 * và đưa một cửa sổ lên trước (khôi phục nếu đang thu nhỏ). MỌI quyết định chọn cửa sổ nằm ở window-pick.ts (thuần, có test).
 * Giao thức một dòng vào/một dòng ra: "list<TAB>pid" → JSON; "raise<TAB>hwnd" → ok | fail | gone; "ping" → pong.
 */
const SCRIPT = String.raw`
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class W {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint f, StringBuilder s, ref uint n);
  // Vượt foreground lock: nhấn/nhả Alt, rồi AttachThreadInput nếu vẫn bị chặn. Cửa sổ thu nhỏ được khôi phục (SC_RESTORE) trước.
  // LƯU Ý (đo thật, G2): tiến trình này chạy với windowsHide nên STARTUPINFO là SW_HIDE, mà lần gọi ShowWindow ĐẦU TIÊN của một tiến trình bị Windows
  // thay nCmdShow bằng giá trị đó → ShowWindow(h, 5) lần đầu làm cửa sổ đích BIẾN MẤT (Windows Terminal biến khỏi màn hình khi SetForegroundWindow bị chặn).
  // Vì vậy không gọi ShowWindow cho cửa sổ đang hiện; khôi phục cửa sổ thu nhỏ bằng WM_SYSCOMMAND/SC_RESTORE.
  public static bool Raise(IntPtr h) {
    if (IsIconic(h)) SendMessage(h, 0x0112, new IntPtr(0xF120), IntPtr.Zero);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    if (SetForegroundWindow(h) && GetForegroundWindow() == h) return true;
    uint pid; uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    uint me = GetCurrentThreadId();
    bool att = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
    try { BringWindowToTop(h); if (!IsWindowVisible(h)) ShowWindow(h, 5); SetForegroundWindow(h); }
    finally { if (att) AttachThreadInput(me, fg, false); }
    return GetForegroundWindow() == h;
  }
  public static string RaiseH(long h) { var p = new IntPtr(h); if (!IsWindow(p)) return "gone"; return Raise(p) ? "ok" : "fail"; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct PE { public uint dwSize, cntUsage, th32ProcessID; public IntPtr th32DefaultHeapID; public uint th32ModuleID, cntThreads, th32ParentProcessID; public int pcPriClassBase; public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string szExeFile; }
  [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr CreateToolhelp32Snapshot(uint f, uint p);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool Process32FirstW(IntPtr s, ref PE e);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool Process32NextW(IntPtr s, ref PE e);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  // Chuỗi tiến trình cha bằng Toolhelp32 (vài ms). alive = PID còn trong bảng tiến trình.
  static List<int> Chain(int pid, out bool alive) {
    var par = new Dictionary<int,int>();
    IntPtr s = CreateToolhelp32Snapshot(2, 0);
    var e = new PE(); e.dwSize = (uint)Marshal.SizeOf(typeof(PE));
    if (Process32FirstW(s, ref e)) { do { par[(int)e.th32ProcessID] = (int)e.th32ParentProcessID; } while (Process32NextW(s, ref e)); }
    CloseHandle(s);
    alive = pid > 0 && par.ContainsKey(pid);
    var r = new List<int>(); int cur = pid;
    for (int g = 0; cur > 0 && g < 12; g++) { r.Add(cur); int p; if (!par.TryGetValue(cur, out p) || p == cur) break; cur = p; }
    return r;
  }
  [DllImport("kernel32.dll")] static extern bool FreeConsole();
  [DllImport("kernel32.dll")] static extern bool AttachConsole(uint pid);
  [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern uint GetConsoleTitleW(StringBuilder s, uint n);
  [DllImport("kernel32.dll")] static extern bool SetConsoleCtrlHandler(IntPtr h, bool add);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  // Console của phiên thuộc cửa sổ nào: gắn tạm vào console của agent (hoặc shell cha), đọc cửa sổ chủ + tiêu đề rồi thả ngay.
  // ConPTY: cửa sổ console giả có chủ là đúng cửa sổ Windows Terminal đang chứa tab. Tiến trình này chỉ dùng stdin/stdout dạng ống nên không cần console riêng.
  // Bỏ qua Ctrl+C trong lúc gắn, để Ctrl+C của người dùng ở terminal đó không giết tiến trình này.
  static string Con(List<int> chain) {
    SetConsoleCtrlHandler(IntPtr.Zero, true);
    FreeConsole();
    for (int i = 0; i < chain.Count && i < 3; i++) {
      if (!AttachConsole((uint)chain[i])) continue;
      IntPtr c = GetConsoleWindow(); var t = new StringBuilder(1024); GetConsoleTitleW(t, 1024);
      FreeConsole();
      if (c == IntPtr.Zero) return "null";
      IntPtr o = GetAncestor(c, 3); if (o == IntPtr.Zero) o = c;
      return "{\"h\":" + o.ToInt64() + ",\"t\":" + J(t.ToString()) + "}";
    }
    return "null";
  }
  public static string JS(string s) { return J(s); }
  static string J(string s) {
    var sb = new StringBuilder("\""); 
    foreach (char c in s) { if (c == '"' || c == '\\') sb.Append('\\').Append(c); else if (c < 32 || c > 126) sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c); }
    return sb.Append('"').ToString();
  }
  static string Exe(int pid, Dictionary<int,string> cache) {
    string v; if (cache.TryGetValue(pid, out v)) return v;
    v = "";
    IntPtr h = OpenProcess(0x1000, false, (uint)pid);
    if (h != IntPtr.Zero) {
      try { var sb = new StringBuilder(520); uint n = (uint)sb.Capacity; if (QueryFullProcessImageName(h, 0, sb, ref n)) { var p = sb.ToString(); int k = p.LastIndexOf('\\'); v = (k >= 0 ? p.Substring(k + 1) : p).ToLowerInvariant(); } }
      finally { CloseHandle(h); }
    }
    cache[pid] = v; return v;
  }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  // Một dòng JSON thuần ASCII: {"alive":bool,"chain":[...],"wins":[{h,p,t,e,m,z,d}]}. EnumWindows trả theo thứ tự z (trên cùng trước).
  public static string Dump(int pid) {
    bool alive; var chain = Chain(pid, out alive);
    var sb = new StringBuilder("{\"alive\":" + (alive ? "true" : "false") + ",\"chain\":[" + string.Join(",", chain) + "],\"wins\":[");
    var cache = new Dictionary<int,string>(); int z = 0; bool first = true;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      int n = GetWindowTextLength(h); if (n == 0) return true;
      var t = new StringBuilder(n + 1); GetWindowText(h, t, t.Capacity);
      uint wp; GetWindowThreadProcessId(h, out wp);
      if (!first) sb.Append(','); first = false;
      sb.Append("{\"h\":" + h.ToInt64() + ",\"p\":" + wp + ",\"t\":" + J(t.ToString()) + ",\"e\":" + J(Exe((int)wp, cache)) + ",\"m\":" + (IsIconic(h) ? 1 : 0) + ",\"z\":" + (z++) + ",\"d\":" + MonitorFromWindow(h, 2).ToInt64() + "}");
      return true; }, IntPtr.Zero);
    return sb.Append("],\"con\":" + (alive ? Con(chain) : "null") + "}").ToString();
  }
}
"@
# Tab của cửa sổ nhiều tab (Windows Terminal) qua UI Automation: nạp lười (lần đầu ~vài trăm ms), không ảnh hưởng đường list/raise.
$script:uia = $false
function Get-TabEls([long]$h) {
  if (-not $script:uia) { Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; $script:uia = $true }
  $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$h)
  $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
  $els = @(); foreach ($e in $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)) { $els += $e }
  return ,$els
}
function Get-TabsJson([long]$h) {
  $els = Get-TabEls $h
  $parts = @(); foreach ($e in $els) { $sel = 0; try { if ($e.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Current.IsSelected) { $sel = 1 } } catch {}; $parts += ('{"n":' + [W]::JS($e.Current.Name) + ',"s":' + $sel + '}') }
  return '[' + ($parts -join ',') + ']'
}
# Tiến trình chạy sẵn: mỗi dòng vào là một yêu cầu, trả đúng một dòng.
[Console]::Out.WriteLine("ready")
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $a = $line.Split([char]9, 2)
  try {
    switch ($a[0]) {
      "list" { $r = [W]::Dump([int]$a[1]) }
      "raise" { $r = [W]::RaiseH([long]$a[1]) }
      "tabs" { $r = Get-TabsJson ([long]$a[1]) }
      "seltab" {
        # "hwnd chỉ-số số-tab": chỉ chọn khi số tab hiện tại vẫn đúng như lúc liệt kê (không chọn nhầm khi tab vừa đổi).
        $x = $a[1].Split(' '); $els = Get-TabEls ([long]$x[0])
        if ($els.Count -ne [int]$x[2] -or [int]$x[1] -lt 0 -or [int]$x[1] -ge $els.Count) { $r = "fail" } else { $els[[int]$x[1]].GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select(); $r = "ok" }
      }
      "ping" { $r = "pong" }
      default { $r = "error" }
    }
  } catch { $r = "error" }
  [Console]::Out.WriteLine($r)
}
`;

let scriptPath: string | undefined;
function ensureScript(): string {
  if (scriptPath) return scriptPath;
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  scriptPath = join(dir, "focus.ps1");
  writeFileSync(scriptPath, "\ufeff" + SCRIPT); // BOM để PowerShell 5.1 đọc UTF-8
  return scriptPath;
}

// Một PowerShell sống lâu: kiểu C# chỉ biên dịch một lần (trước đây mỗi lần bấm mất ~2–3 s: khởi động + biên dịch + WMI).
let worker: ChildProcessWithoutNullStreams | null = null;
/** Không ai nhờ focus trong 2 phút thì tắt PowerShell thường trú (≈70 MB); lần sau dựng lại lười (hover island dựng sẵn). */
const idle = createIdleTimer(120_000, () => stopFocusWorker());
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
  try { if (worker && worker.exitCode === null) { idle.touch(); return; } const w = getWorker(); idle.touch(); queue.push(() => {}); w.stdin.write("ping\n"); } catch { /* bỏ qua */ }
}
export function stopFocusWorker(): void { idle.cancel(); worker?.kill(); worker = null; }

/** Gửi một yêu cầu một dòng, nhận một dòng; null = quá hạn / tiến trình chết (và tiến trình bị dừng để lần sau dựng lại). */
function ask(line: string, ms = 8000): Promise<string | null> {
  return new Promise((resolve) => {
    let w: ChildProcessWithoutNullStreams;
    try { w = getWorker(); } catch { return resolve(null); }
    idle.touch();
    const timer = setTimeout(() => { const i = queue.indexOf(done); if (i >= 0) queue.splice(i, 1); stopFocusWorker(); resolve(null); }, ms);
    function done(r: string | null) { clearTimeout(timer); resolve(r); }
    queue.push(done);
    w.stdin.write(line + "\n");
  });
}

/** true = đã ở/đã chuyển tới ĐÚNG tab của phiên (hoặc cửa sổ chỉ có một tab); false = không chắc (không đụng tab nào). */
async function selectTab(hwnd: number, t: FocusTarget, consoleTitle?: string): Promise<boolean> {
  const tabs = parseTabDump(await ask(`tabs\t${hwnd}`, 6000));
  if (!tabs || tabs.length === 0) return false; // UI Automation không dùng được: nói thật là không chắc
  if (tabs.length === 1) return true;
  const hit = pickTab(tabs, { ...(consoleTitle ? { consoleTitle } : {}), ...(t.title ? { sessionTitle: t.title } : {}), projectName: t.projectName });
  if (!hit) return false;
  if (tabs[hit.index]!.selected) return true;
  return (await ask(`seltab\t${hwnd} ${hit.index} ${tabs.length}`, 6000)) === "ok";
}

/** Lần chọn mơ hồ gần nhất: bấm lại cùng phiên trong thời gian ngắn thì thử cửa sổ kế tiếp thay vì đưa lại cửa sổ sai. */
const RETRY_MS = 15_000;
let guess: { key: string; tried: number[]; at: number } | null = null;

export async function focusWindow(t: FocusTarget): Promise<FocusResult> {
  const remote = !!t.envLabel;
  const pid = !remote && Number.isInteger(t.pid) && (t.pid as number) > 0 ? (t.pid as number) : 0;
  const dump = parseWindowDump(await ask(`list\t${pid}`));
  if (!dump) return { ok: false, message: "Không thể focus cửa sổ", reason: "error" };
  const key = t.id ?? `${pid}|${t.cwd}`;
  const tried = guess && guess.key === key && Date.now() - guess.at < RETRY_MS ? guess.tried : [];
  const ideFolders = remote ? [] : await readIdeFolders(new Set(dump.windows.map((w) => w.exe ?? "").filter((e) => IDE_EXES.has(e))));
  const pick = pickWindow({
    cwd: t.cwd, ideFolders, tried, ...(t.learned ? { learned: t.learned } : {}), ...(!remote && dump.console ? { console: dump.console } : {}),
    windows: dump.windows, chain: remote ? [] : dump.chain, alive: pid ? dump.alive : undefined, ...(pid ? { pid } : {}),
    projectName: t.projectName, vscode: t.vscode, ...(t.title ? { sessionTitle: t.title } : {}), ...(t.envLabel ? { envLabel: t.envLabel } : {}),
  });
  if (!pick.ok) return { ok: false, message: pick.message, reason: pick.reason };
  guess = pick.ambiguous ? { key, tried: [...(tried.length && !tried.includes(pick.win.hwnd) ? tried : []), pick.win.hwnd], at: Date.now() } : null;
  // Windows Terminal: một cửa sổ cho mọi tab. Chọn đúng tab TRƯỚC khi đưa cửa sổ lên (UI Automation không cần quyền foreground, nên tab vẫn đúng
  // cả khi Windows chặn đưa cửa sổ lên). Chắc chắn (đúng một tab khớp tên phiên/dự án) mới chọn; không chắc thì không đụng tab nào và nói thật.
  const tabOk = pick.win.exe === "windowsterminal.exe" && !pick.ambiguous ? await selectTab(pick.win.hwnd, t, dump.console?.title) : undefined;
  const r = await ask(`raise\t${pick.win.hwnd}`);
  // "gone": cửa sổ đóng giữa lúc liệt kê và lúc đưa lên; "fail": thấy cửa sổ nhưng Windows chặn đưa lên trước.
  if (r === "ok") {
    if (pick.ambiguous) return { ok: true, message: "", reason: "ambiguous" };
    return tabOk === false ? { ok: true, message: MESSAGES.tabUnknown, reason: "tab-unknown" } : { ok: true, message: "" };
  }
  if (r === "gone") return { ok: false, message: MESSAGES.closed, reason: "closed" };
  if (r === "fail") return { ok: false, message: MESSAGES.blocked, reason: "blocked" };
  return { ok: false, message: "Không thể focus cửa sổ", reason: "error" };
}
/** Chỉ cho test đo thật: đọc danh sách cửa sổ + console của một PID, không đưa cửa sổ nào lên. */
export const _probe = async (pid: number) => parseWindowDump(await ask(`list\t${pid}`));

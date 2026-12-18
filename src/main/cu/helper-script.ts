/**
 * Helper PowerShell THƯỜNG TRÚ cho "Điều khiển máy": giả lập chuột/bàn phím bằng SendInput, liệt kê/đưa cửa sổ lên trước, đọc ô đang focus (UI Automation),
 * phát hiện desktop bảo mật (UAC/khóa máy) và phát hiện NGƯỜI DÙNG tự chạm chuột/bàn phím (GetLastInputInfo + vị trí con trỏ so với lần giả lập cuối).
 * Chỉ được khởi chạy khi có phiên, thoát khi stdin đóng. Chạy qua `writeScript` + `-File` (không `-Command`).
 *
 * Giao thức một dòng vào / một dòng ra, THUẦN ASCII (không lệ thuộc bảng mã console): vào `id<TAB>lệnh<TAB>đối số…`, chuỗi chữ là base64(UTF-8);
 * ra `id<TAB>JSON` (mọi ký tự không phải ASCII được thoát \uXXXX). Số: toạ độ là pixel VẬT LÝ trên desktop ảo (tiến trình tự đặt DPI-aware per-monitor).
 * Lệnh: ping | init <selfPid> | mark | state | desktop | move x y | click x y btn n | drag x1 y1 x2 y2 btn | wheel x y dx dy | text b64 | keys vk,vk,… | focus | windows | raise hwnd
 */
export const CU_HELPER_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic; using System.Threading;
public static class CU {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct IU { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public IU u; }
  [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int l, t, r, b; }
  [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO i);
  [DllImport("kernel32.dll")] static extern uint GetTickCount();
  [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint f, StringBuilder s, ref uint n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);

  static uint selfPid = 0; static uint injTick = 0; static int injX = 0, injY = 0; static bool injValid = false;
  static int VX() { return GetSystemMetrics(76); } static int VY() { return GetSystemMetrics(77); }
  static int VW() { return GetSystemMetrics(78); } static int VH() { return GetSystemMetrics(79); }

  [DllImport("user32.dll")] static extern IntPtr GetThreadDpiAwarenessContext();
  [DllImport("user32.dll")] static extern int GetAwarenessFromDpiAwarenessContext(IntPtr c);
  static bool dpiDone = false;
  public static string Init(uint pid) {
    selfPid = pid;
    if (!dpiDone) {
      dpiDone = true;
      try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) throw new Exception("v2"); }
      catch { try { SetProcessDPIAware(); } catch { } }
    }
    int aw = 0; try { aw = GetAwarenessFromDpiAwarenessContext(GetThreadDpiAwarenessContext()); } catch { }
    string dpi = aw == 2 ? "per-monitor" : aw == 1 ? "system" : "none";
    Mark();
    return "{\"ok\":true,\"dpi\":\"" + dpi + "\",\"vx\":" + VX() + ",\"vy\":" + VY() + ",\"vw\":" + VW() + ",\"vh\":" + VH() + "}";
  }
  static uint LastInput() { var li = new LASTINPUTINFO(); li.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)); GetLastInputInfo(ref li); return li.dwTime; }
  // Ghi lại mốc "đầu vào cuối cùng là của chúng ta" (sau mỗi lần giả lập và khi bắt đầu/tiếp tục phiên).
  public static string Mark() { POINT p; GetCursorPos(out p); injX = p.x; injY = p.y; injTick = LastInput(); injValid = true; return "{\"ok\":true}"; }
  public static string State() {
    POINT p; GetCursorPos(out p);
    uint li = LastInput(); int dt = unchecked((int)(li - injTick));
    int dx = p.x - injX, dy = p.y - injY; double dist = Math.Sqrt((double)dx * dx + (double)dy * dy);
    bool user = injValid && (dt > 60 || dist > 6.0);
    return "{\"ok\":true,\"user\":" + (user ? "true" : "false") + ",\"dt\":" + dt + ",\"dist\":" + (int)dist + ",\"x\":" + p.x + ",\"y\":" + p.y + ",\"secure\":" + (Secure() ? "true" : "false") + "}";
  }
  public static bool Secure() { IntPtr d = OpenInputDesktop(0, false, 0x0001); if (d == IntPtr.Zero) return true; CloseDesktop(d); return false; }
  public static string Desktop() { return "{\"ok\":true,\"secure\":" + (Secure() ? "true" : "false") + "}"; }

  static void Send(INPUT[] a) { if (a.Length > 0) { if (SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))) != (uint)a.Length) throw new Exception("SendInput bi chan (cua so quyen cao hon?)"); } }
  static INPUT M(uint flags, int dx, int dy, uint data) { var i = new INPUT(); i.type = 0; i.u.mi.dx = dx; i.u.mi.dy = dy; i.u.mi.mouseData = data; i.u.mi.dwFlags = flags; return i; }
  static INPUT K(ushort vk, ushort scan, uint flags) { var i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = scan; i.u.ki.dwFlags = flags; return i; }

  static void MoveTo(int x, int y) {
    int vx = VX(), vy = VY(), vw = VW(), vh = VH();
    if (x < vx) x = vx; if (y < vy) y = vy; if (x > vx + vw - 1) x = vx + vw - 1; if (y > vy + vh - 1) y = vy + vh - 1;
    int nx = vw <= 1 ? 0 : (int)Math.Round((x - vx) * 65535.0 / (vw - 1)); int ny = vh <= 1 ? 0 : (int)Math.Round((y - vy) * 65535.0 / (vh - 1));
    Send(new INPUT[] { M(0x8001 | 0x4000, nx, ny, 0) });
    POINT p; GetCursorPos(out p);
    if (Math.Abs(p.x - x) > 1 || Math.Abs(p.y - y) > 1) { SetCursorPos(x, y); }
  }
  static uint Down(string b) { return b == "r" ? 0x8u : b == "m" ? 0x20u : 0x2u; }
  static uint Up(string b) { return b == "r" ? 0x10u : b == "m" ? 0x40u : 0x4u; }
  static string Pos() { POINT p; GetCursorPos(out p); return "{\"ok\":true,\"x\":" + p.x + ",\"y\":" + p.y + "}"; }

  public static string Move(int x, int y) { MoveTo(x, y); Thread.Sleep(20); Mark(); return Pos(); }
  public static string Click(int x, int y, string b, int n) {
    MoveTo(x, y); Thread.Sleep(40);
    for (int i = 0; i < n; i++) { Send(new INPUT[] { M(Down(b), 0, 0, 0) }); Thread.Sleep(30); Send(new INPUT[] { M(Up(b), 0, 0, 0) }); if (i + 1 < n) Thread.Sleep(60); }
    Thread.Sleep(20); Mark(); return Pos();
  }
  public static string Drag(int x1, int y1, int x2, int y2, string b) {
    MoveTo(x1, y1); Thread.Sleep(60);
    Send(new INPUT[] { M(Down(b), 0, 0, 0) }); Thread.Sleep(80);
    int steps = 12;
    for (int i = 1; i <= steps; i++) { MoveTo(x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps); Thread.Sleep(15); }
    Thread.Sleep(60); Send(new INPUT[] { M(Up(b), 0, 0, 0) });
    Thread.Sleep(20); Mark(); return Pos();
  }
  public static string Wheel(int x, int y, int dx, int dy) {
    if (x >= 0 && y >= 0) { MoveTo(x, y); Thread.Sleep(30); }
    if (dy != 0) Send(new INPUT[] { M(0x0800, 0, 0, unchecked((uint)(-120 * dy))) });
    if (dx != 0) { Thread.Sleep(20); Send(new INPUT[] { M(0x1000, 0, 0, unchecked((uint)(120 * dx))) }); }
    Thread.Sleep(20); Mark(); return Pos();
  }
  public static string Text(string s) {
    var list = new List<INPUT>(); int sent = 0;
    Action flush = () => { if (list.Count > 0) { Send(list.ToArray()); sent += list.Count; list.Clear(); Thread.Sleep(8); } };
    foreach (char c in s) {
      if (c == '\r') continue;
      if (c == '\n') { flush(); Send(new INPUT[] { K(0x0D, 0, 0), K(0x0D, 0, 2) }); Thread.Sleep(10); continue; }
      if (c == '\t') { flush(); Send(new INPUT[] { K(0x09, 0, 0), K(0x09, 0, 2) }); Thread.Sleep(10); continue; }
      list.Add(K(0, c, 4)); list.Add(K(0, c, 4 | 2));
      if (list.Count >= 32) flush();
    }
    flush(); Thread.Sleep(10); Mark(); return "{\"ok\":true}";
  }
  static bool Ext(int vk) { return vk == 0x5B || vk == 0x5C || (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x2C; }
  public static string Keys(int[] vks) {
    var down = new List<INPUT>();
    foreach (int v in vks) down.Add(K((ushort)v, 0, Ext(v) ? 1u : 0u));
    Send(down.ToArray()); Thread.Sleep(30);
    var up = new List<INPUT>();
    for (int i = vks.Length - 1; i >= 0; i--) up.Add(K((ushort)vks[i], 0, 2u | (Ext(vks[i]) ? 1u : 0u)));
    Send(up.ToArray()); Thread.Sleep(20); Mark(); return "{\"ok\":true}";
  }

  static string J(string s) {
    var sb = new StringBuilder("\"");
    foreach (char c in s) { if (c == '"' || c == '\\') sb.Append('\\').Append(c); else if (c < 32 || c > 126) sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c); }
    return sb.Append('"').ToString();
  }
  static string Exe(uint pid) {
    IntPtr h = OpenProcess(0x1000, false, pid); if (h == IntPtr.Zero) return "";
    try { var sb = new StringBuilder(520); uint n = (uint)sb.Capacity; if (QueryFullProcessImageName(h, 0, sb, ref n)) { var p = sb.ToString(); int k = p.LastIndexOf('\\'); return (k >= 0 ? p.Substring(k + 1) : p).ToLowerInvariant(); } }
    finally { CloseHandle(h); }
    return "";
  }
  static string Title(IntPtr h) { int n = GetWindowTextLength(h); if (n <= 0) return ""; var t = new StringBuilder(n + 1); GetWindowText(h, t, t.Capacity); return t.ToString(); }
  public static string Windows() {
    var sb = new StringBuilder("{\"ok\":true,\"fg\":" + GetForegroundWindow().ToInt64() + ",\"wins\":["); bool first = true; int z = 0; IntPtr fg = GetForegroundWindow();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      string t = Title(h); if (t.Length == 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid); if (pid == selfPid) return true;
      int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      int ex = GetWindowLong(h, -20); bool tool = (ex & 0x80) != 0; bool app = (ex & 0x40000) != 0;
      if (tool && !app) return true;
      if (GetWindow(h, 4) != IntPtr.Zero && !app) return true;
      RECT r; GetWindowRect(h, out r);
      if (!first) sb.Append(','); first = false;
      sb.Append("{\"h\":" + h.ToInt64() + ",\"t\":" + J(t) + ",\"e\":" + J(Exe(pid)) + ",\"m\":" + (IsIconic(h) ? 1 : 0) + ",\"z\":" + (z++) + ",\"l\":" + r.l + ",\"tp\":" + r.t + ",\"r\":" + r.r + ",\"b\":" + r.b + "}");
      return true; }, IntPtr.Zero);
    return sb.Append("]}").ToString();
  }
  public static string Raise(long hv) {
    var h = new IntPtr(hv); if (!IsWindow(h)) return "{\"ok\":false,\"why\":\"gone\"}";
    if (IsIconic(h)) ShowWindow(h, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    bool ok = SetForegroundWindow(h) && GetForegroundWindow() == h;
    if (!ok) {
      uint pid; uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out pid); uint me = GetCurrentThreadId();
      bool att = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
      try { BringWindowToTop(h); ShowWindow(h, 5); SetForegroundWindow(h); } finally { if (att) AttachThreadInput(me, fg, false); }
      ok = GetForegroundWindow() == h;
    }
    Thread.Sleep(30); Mark();
    return "{\"ok\":" + (ok ? "true" : "false") + "}";
  }
  public static string FgBasic() {
    IntPtr h = GetForegroundWindow(); uint pid = 0; if (h != IntPtr.Zero) GetWindowThreadProcessId(h, out pid);
    return "\"title\":" + J(h == IntPtr.Zero ? "" : Title(h)) + ",\"exe\":" + J(pid == 0 ? "" : Exe(pid)) + ",\"hwnd\":" + h.ToInt64();
  }
}
"@
$script:uia = $false
function Get-Focus {
  if (-not $script:uia) {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes -TypeDefinition @"
using System; using System.Text; using System.Threading.Tasks; using System.Windows.Automation;
public static class CUF {
  static string J(string s) { var sb = new StringBuilder("\""); foreach (char c in (s ?? "")) { if (c == '"' || c == '\\') sb.Append('\\').Append(c); else if (c < 32 || c > 126) sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c); } return sb.Append('"').ToString(); }
  public static string Probe() {
    string r = "\"pw\":false,\"name\":\"\",\"aid\":\"\",\"ctl\":\"\"";
    try {
      var t = Task.Run(() => {
        var e = AutomationElement.FocusedElement; if (e == null) return r;
        bool pw = (bool)e.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty);
        return "\"pw\":" + (pw ? "true" : "false") + ",\"name\":" + J(e.Current.Name) + ",\"aid\":" + J(e.Current.AutomationId) + ",\"ctl\":" + J(e.Current.ControlType.ProgrammaticName);
      });
      if (t.Wait(1200)) r = t.Result; else r = r + ",\"timeout\":true";
    } catch (Exception) { }
    return r;
  }
}
"@
    $script:uia = $true
  }
  return '{"ok":true,' + [CUF]::Probe() + ',' + [CU]::FgBasic() + ',"secure":' + ([CU]::Secure().ToString().ToLower()) + '}'
}
$ready = [CU]::Init([uint32]0)
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $a = $line.Split([char]9)
  $id = $a[0]
  try {
    switch ($a[1]) {
      'ping' { $r = '{"ok":true}' }
      'init' { $r = [CU]::Init([uint32]$a[2]) }
      'mark' { $r = [CU]::Mark() }
      'state' { $r = [CU]::State() }
      'desktop' { $r = [CU]::Desktop() }
      'move' { $r = [CU]::Move([int]$a[2], [int]$a[3]) }
      'click' { $r = [CU]::Click([int]$a[2], [int]$a[3], $a[4], [int]$a[5]) }
      'drag' { $r = [CU]::Drag([int]$a[2], [int]$a[3], [int]$a[4], [int]$a[5], $a[6]) }
      'wheel' { $r = [CU]::Wheel([int]$a[2], [int]$a[3], [int]$a[4], [int]$a[5]) }
      'text' { $r = [CU]::Text([System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[2]))) }
      'keys' { $r = [CU]::Keys([int[]]($a[2].Split(',') | ForEach-Object { [int]$_ })) }
      'focus' { $r = Get-Focus }
      'windows' { $r = [CU]::Windows() }
      'raise' { $r = [CU]::Raise([long]$a[2]) }
      default { $r = '{"ok":false,"why":"unknown"}' }
    }
  } catch {
    $m = ($_.Exception.Message -replace '[^\x20-\x7e]', '?') -replace '["\\]', ''
    $r = '{"ok":false,"why":"' + $m + '"}'
  }
  [Console]::Out.WriteLine($id + [char]9 + $r)
}
`;

/**
 * Helper PowerShell THƯỜNG TRÚ cho "Điều khiển máy": giả lập chuột/bàn phím bằng SendInput, liệt kê/đưa cửa sổ lên trước, đọc ô đang focus (UI Automation),
 * phát hiện desktop bảo mật (UAC/khóa máy) và phát hiện NGƯỜI DÙNG tự chạm chuột/bàn phím (GetLastInputInfo + vị trí con trỏ so với lần giả lập cuối).
 * Chỉ được khởi chạy khi có phiên, thoát khi stdin đóng (kể cả khi lệnh đang chạy bị treo). Dòng `!halt` đi NGOÀI hàng đợi: nhả hết phím/chuột và chặn mọi đầu vào về sau.
 * Helper tự gửi `!<TAB>escape` khi người dùng nhấn Esc hai lần liền (đã tự dừng trước khi báo). Chạy qua `writeScript` + `-File` (không `-Command`).
 *
 * Giao thức một dòng vào / một dòng ra, THUẦN ASCII (không lệ thuộc bảng mã console): vào `id<TAB>lệnh<TAB>đối số…`, chuỗi chữ là base64(UTF-8);
 * ra `id<TAB>JSON` (mọi ký tự không phải ASCII được thoát \uXXXX). Số: toạ độ là pixel VẬT LÝ trên desktop ảo (tiến trình tự đặt DPI-aware per-monitor).
 * Lệnh: ping | init <selfPid> | mark | state | desktop | pos | move x y | click x y btn n mods | mbtn x y btn down | drag x1 y1 x2 y2 btn mods | wheel x y dx dy mods | text b64 | keys vk,vk,… | hold vk,vk,… ms | kdown vk,… | kup vk,… | release | focus | fg | windows | raise hwnd | uia hwnd b64(query) max
 * (at x y = cửa sổ + điều khiển nằm dưới điểm sắp nhấp; focustext max = chữ trong ô đang nhận phím, không bao giờ là ô mật khẩu; fg = cửa sổ trước nhất, rẻ; uia = cây UI Automation tương tác của cửa sổ, hwnd 0 = trước nhất, chỉ đọc; uifind/uiact/uitext = tìm / kích hoạt hoặc đặt giá trị / đọc chữ của MỘT phần tử UIA.)
 * Chụp nhanh bằng GDI (BitBlt) NGAY TRONG helper (desktopCapturer có sàn ~450 ms, quá chậm): cap x y w h (chụp + băm) | enc ow oh q (thu nhỏ + JPEG ảnh vừa chụp) | zoom x y w h ow oh q | warm (biên dịch sẵn).
 * Bút vẽ (draw): pdown x y hwnd (nhấn nếu điểm thuộc cửa sổ trước nhất) | pmove x,y,dt;… (di theo nhịp, tự nhả nút nếu người dùng giành chuột) | pup. Node gửi từng đoạn ~100 ms để luôn dừng được ngay.
 * (x = -100000 = không di chuyển, dùng vị trí con trỏ hiện tại — toạ độ âm khác là hợp lệ, màn hình bên trái/trên; mods = "-" hoặc danh sách mã phím bổ trợ giữ trong lúc thao tác chuột.)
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
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr p, uint acc, out IntPtr t);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool GetTokenInformation(IntPtr t, int cls, out int v, int n, out int ret);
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
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint f, StringBuilder s, ref uint n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);

  const int CUR = -100000;
  // Người dùng "giành máy": con trỏ bị kéo xa hơn TAKE px, nhấn nút chuột, hoặc gõ/cuộn kéo dài ≥ KEYSPAN ms. Nhích chuột vài px hay một phím tắt lẻ (gọi trợ lý để nói) thì không.
  const double TAKE = 48.0; const int KEYSPAN = 600, KEYQUIET = 700;
  static uint seenTick = 0, keyFrom = 0, keyLast = 0; static int seenX = 0, seenY = 0; static bool keyed = false;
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
      try { timeBeginPeriod(1); } catch { } // Thread.Sleep mặc định làm tròn lên ~15,6 ms: kéo/gõ chậm gấp đôi và nét vẽ giật
    }
    int aw = 0; try { aw = GetAwarenessFromDpiAwarenessContext(GetThreadDpiAwarenessContext()); } catch { }
    string dpi = aw == 2 ? "per-monitor" : aw == 1 ? "system" : "none";
    Mark();
    return "{\"ok\":true,\"dpi\":\"" + dpi + "\",\"vx\":" + VX() + ",\"vy\":" + VY() + ",\"vw\":" + VW() + ",\"vh\":" + VH() + "}";
  }
  static uint LastInput() { var li = new LASTINPUTINFO(); li.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)); GetLastInputInfo(ref li); return li.dwTime; }
  // Ghi lại mốc "đầu vào cuối cùng là của chúng ta" (sau mỗi lần giả lập và khi bắt đầu/tiếp tục phiên).
  public static string Mark() { POINT p; GetCursorPos(out p); injX = seenX = p.x; injY = seenY = p.y; injTick = seenTick = LastInput(); injValid = true; keyed = false; UserButton(); return "{\"ok\":true}"; }
  // Nút chuột do NGƯỜI DÙNG nhấn (bỏ nút ta đang giữ); bit thấp = đã nhấn từ lần hỏi trước, nên không sót cú nhấp nhanh giữa hai lần dò.
  static bool UserButton() {
    int l = GetAsyncKeyState(1), r = GetAsyncKeyState(2), m = GetAsyncKeyState(4);
    return (!heldL && (l & 0x8001) != 0) || (!heldR && (r & 0x8001) != 0) || (!heldM && (m & 0x8001) != 0);
  }
  // idle = số ms từ đầu vào cuối; down = nút chuột người dùng đang giữ. Hai số này quyết định lúc nào hết nhường người dùng.
  static bool ButtonDown() { return (!heldL && (GetAsyncKeyState(1) & 0x8000) != 0) || (!heldR && (GetAsyncKeyState(2) & 0x8000) != 0) || (!heldM && (GetAsyncKeyState(4) & 0x8000) != 0); }
  public static string State() {
    POINT p; GetCursorPos(out p);
    uint li = LastInput(); int dt = unchecked((int)(li - injTick));
    int dx = p.x - injX, dy = p.y - injY; double dist = Math.Sqrt((double)dx * dx + (double)dy * dy);
    bool moved = p.x != seenX || p.y != seenY;
    if (li != seenTick && dt > 60 && !moved) { if (!keyed) { keyed = true; keyFrom = li; } keyLast = li; } // có đầu vào mà con trỏ đứng yên: phím hoặc cuộn
    seenTick = li; seenX = p.x; seenY = p.y;
    bool far = dist > TAKE, btn = UserButton();
    bool user = injValid && (far || btn || (keyed && unchecked((int)(keyLast - keyFrom)) >= KEYSPAN));
    bool maybe = !user && keyed && unchecked((int)(GetTickCount() - keyLast)) < KEYQUIET;
    if (!user && !maybe) keyed = false;
    return "{\"ok\":true,\"user\":" + (user ? "true" : "false") + ",\"maybe\":" + (maybe ? "true" : "false") + ",\"by\":\"" + (!user ? "" : btn ? "button" : far ? "move" : "keys") + "\",\"dt\":" + dt + ",\"dist\":" + (int)dist + ",\"x\":" + p.x + ",\"y\":" + p.y + ",\"idle\":" + unchecked((int)(GetTickCount() - li)) + ",\"down\":" + (ButtonDown() ? "true" : "false") + ",\"secure\":" + (Secure() ? "true" : "false") + "}";
  }
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern uint RegisterClipboardFormat(string n);
  [DllImport("user32.dll")] static extern bool IsClipboardFormatAvailable(uint f);
  // Bản copy mà nguồn đánh dấu riêng tư (trình quản lý mật khẩu): đọc thẳng Win32 vì Electron 45 không báo các định dạng tùy biến. Có CanIncludeInClipboardHistory cũng coi là riêng tư (an toàn hơn).
  public static bool ClipPrivate() {
    try {
      string[] names = new string[] { "ExcludeClipboardContentFromMonitorProcessing", "Clipboard Viewer Ignore", "CanIncludeInClipboardHistory" };
      foreach (string n in names) { uint f = RegisterClipboardFormat(n); if (f != 0 && IsClipboardFormatAvailable(f)) return true; }
      return false;
    } catch (Exception) { return true; }
  }
  public static bool Secure() { IntPtr d = OpenInputDesktop(0, false, 0x0001); if (d == IntPtr.Zero) return true; CloseDesktop(d); return false; }
  public static string Desktop() { return "{\"ok\":true,\"secure\":" + (Secure() ? "true" : "false") + "}"; }

  // Mọi cú gửi chuột/phím đi qua khóa này. Sau Halt() chỉ còn được NHẢ: không cú nhấn, di hay gõ nào lọt ra nữa.
  static readonly object io = new object(); static volatile bool halted = false;
  static void Raw(INPUT[] a) { if (a.Length > 0) { if (SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))) != (uint)a.Length) throw new Exception("SendInput bi chan (cua so quyen cao hon?)"); } }
  static void Live() { if (halted) throw new Exception("halted"); }
  static void Send(INPUT[] a) { lock (io) { Live(); Raw(a); } }
  static bool IsHeld(string b) { return b == "r" ? heldR : b == "m" ? heldM : heldL; }
  // Nút/phím được ghi là ĐANG GIỮ trước khi gửi, trong cùng khóa: dừng ở bất kỳ điểm nào giữa nhấn và nhả thì Halt/ReleaseAll vẫn biết phải nhả gì.
  static void Press(string b) { lock (io) { Live(); Held(b, true); Raw(new INPUT[] { M(Down(b), 0, 0, 0) }); } }
  static void Unpress(string b) { lock (io) { if (halted && !IsHeld(b)) return; Held(b, false); Raw(new INPUT[] { M(Up(b), 0, 0, 0) }); } }
  static void KeysDown(int[] v) { if (v.Length == 0) return; lock (io) { Live(); var l = new List<INPUT>(); foreach (int k in v) { if (k == 0x1B) escMine = true; heldK.Add(k); l.Add(K((ushort)k, 0, Ext(k) ? 1u : 0u)); } Raw(l.ToArray()); } }
  static void KeysUp(int[] v) {
    lock (io) {
      var l = new List<INPUT>();
      for (int i = v.Length - 1; i >= 0; i--) { bool was = heldK.Remove(v[i]); if (was || !halted) l.Add(K((ushort)v[i], 0, 2u | (Ext(v[i]) ? 1u : 0u))); }
      Raw(l.ToArray());
      foreach (int k in v) if (k == 0x1B) { escQuiet = clock.ElapsedMilliseconds + 60; escMine = false; }
    }
  }
  // ---- Đường vào và phím Esc chạy ở luồng riêng: lệnh dừng không phải xếp hàng sau một lệnh dài (gõ 4000 ký tự, quét UIA, cửa sổ treo).
  static readonly System.Diagnostics.Stopwatch clock = System.Diagnostics.Stopwatch.StartNew();
  static readonly Queue<string> inbox = new Queue<string>(); static bool closed = false;
  static volatile bool escMine = false; static long escQuiet = 0;
  const int ESC_GAP = 450;
  public static void Halt() { lock (io) { halted = true; ReleaseAll(); } }
  public static void Listen() {
    var rd = new Thread(() => {
      try {
        string l;
        while ((l = Console.In.ReadLine()) != null) { if (l == "!halt") { Halt(); continue; } lock (inbox) { inbox.Enqueue(l); Monitor.Pulse(inbox); } }
      } catch { }
      // Hết đường vào = Agent Island đã đóng hoặc chết: nhả hết ngay, bỏ lệnh còn xếp hàng, tự thoát kể cả khi lệnh đang chạy bị treo.
      Halt(); lock (inbox) { closed = true; inbox.Clear(); Monitor.Pulse(inbox); }
      Thread.Sleep(2000); Environment.Exit(0);
    });
    rd.IsBackground = true; rd.Start();
    var ew = new Thread(EscLoop); ew.IsBackground = true; ew.Start();
  }
  public static string Next() { lock (inbox) { while (inbox.Count == 0) { if (closed) return null; Monitor.Wait(inbox); } return inbox.Dequeue(); } }
  // Esc hai lần liền = dừng. Chỉ HỎI trạng thái phím Esc (không móc bàn phím, không chiếm phím): ứng dụng đang dùng vẫn nhận Esc như thường. Esc do trợ lý tự nhấn không tính.
  static void EscLoop() {
    bool was = false; long first = -1;
    while (!halted) {
      Thread.Sleep(20);
      int k = GetAsyncKeyState(0x1B); bool down = (k & 0x8000) != 0; long now = clock.ElapsedMilliseconds;
      if (escMine || now < Interlocked.Read(ref escQuiet)) { was = down; first = -1; continue; }
      if (!was && (down || (k & 1) != 0)) {
        if (first >= 0 && now - first <= ESC_GAP) { Halt(); Console.Out.WriteLine("!\tescape"); return; }
        first = now;
      }
      was = down;
    }
  }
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
  // Đi tới đích như tay người (nhanh dần rồi chậm dần, xa thì lâu hơn) để người dùng nhìn theo được; dừng khẩn cắt ngang ngay ở Send.
  static void Glide(int x, int y) {
    POINT p; GetCursorPos(out p);
    double dist = Math.Sqrt((double)(x - p.x) * (x - p.x) + (double)(y - p.y) * (y - p.y));
    if (dist > 6) {
      double ms = Math.Min(550.0, 160 + dist * 0.3), t; var w = System.Diagnostics.Stopwatch.StartNew();
      while ((t = w.Elapsed.TotalMilliseconds / ms) < 1) { double k = t * t * (3 - 2 * t); MoveTo(p.x + (int)Math.Round((x - p.x) * k), p.y + (int)Math.Round((y - p.y) * k)); Thread.Sleep(8); }
    }
    MoveTo(x, y);
  }
  // Đưa con trỏ tới điểm đích; "tại con trỏ" = chỗ trợ lý đã đặt lần cuối (người dùng có thể vừa nhích nhẹ). Trả false nếu không phải di chuyển.
  static bool Goto(int x, int y) {
    if (x != CUR && y != CUR) { Glide(x, y); return true; }
    if (!injValid) return false;
    POINT p; GetCursorPos(out p); if (p.x == injX && p.y == injY) return false;
    if (Math.Abs(p.x - injX) > TAKE || Math.Abs(p.y - injY) > TAKE) return false;
    MoveTo(injX, injY); return true;
  }
  static uint Down(string b) { return b == "r" ? 0x8u : b == "m" ? 0x20u : 0x2u; }
  static uint Up(string b) { return b == "r" ? 0x10u : b == "m" ? 0x40u : 0x4u; }
  static string Pos() { POINT p; GetCursorPos(out p); return "{\"ok\":true,\"x\":" + p.x + ",\"y\":" + p.y + "}"; }

  static int[] Mods(string m) { if (string.IsNullOrEmpty(m) || m == "-") return new int[0]; var p = m.Split(','); var r = new int[p.Length]; for (int i = 0; i < p.Length; i++) r[i] = int.Parse(p[i]); return r; }
  // Phím đang GIỮ (bổ trợ khi chuột, hold_key): ReleaseAll nhả hết kể cả khi phiên dừng giữa chừng — không bao giờ để Ctrl/Shift/Alt kẹt.
  static HashSet<int> heldK = new HashSet<int>();
  static void ModsDown(int[] v) { if (v.Length == 0) return; KeysDown(v); Thread.Sleep(15); }
  static void ModsUp(int[] v) { if (v.Length > 0) KeysUp(v); }
  static bool heldL = false, heldR = false, heldM = false;
  static void Held(string b, bool on) { if (b == "r") heldR = on; else if (b == "m") heldM = on; else heldL = on; }

  public static string Pos2() { return Pos(); }
  public static string Move(int x, int y) { Glide(x, y); Thread.Sleep(10); Mark(); return Pos(); }
  public static string Click(int x, int y, string b, int n, string mods) {
    int[] m = Mods(mods);
    if (Goto(x, y)) Thread.Sleep(25);
    ModsDown(m);
    try { for (int i = 0; i < n; i++) { Press(b); Thread.Sleep(15); Unpress(b); if (i + 1 < n) Thread.Sleep(35); } }
    finally { ModsUp(m); }
    Thread.Sleep(10); Mark(); return Pos();
  }
  public static string Button(int x, int y, string b, bool down) {
    if (Goto(x, y)) Thread.Sleep(25);
    if (down) Press(b); else Unpress(b);
    Thread.Sleep(10); Mark(); return Pos();
  }
  public static string Drag(int x1, int y1, int x2, int y2, string b, string mods) {
    int[] m = Mods(mods);
    if (x1 == CUR || y1 == CUR) { Goto(CUR, CUR); POINT p; GetCursorPos(out p); x1 = p.x; y1 = p.y; }
    Glide(x1, y1); Thread.Sleep(40);
    ModsDown(m);
    try {
      Press(b); Thread.Sleep(50);
      double dist = Math.Sqrt((double)(x2 - x1) * (x2 - x1) + (double)(y2 - y1) * (y2 - y1));
      int steps = (int)Math.Max(8, Math.Min(90, dist / 10.0));
      for (int i = 1; i <= steps; i++) { MoveTo(x1 + (int)Math.Round((x2 - x1) * (double)i / steps), y1 + (int)Math.Round((y2 - y1) * (double)i / steps)); Thread.Sleep(6); }
      Thread.Sleep(40);
    } finally { Unpress(b); ModsUp(m); }
    Thread.Sleep(10); Mark(); return Pos();
  }
  // ---- Bút vẽ: nhấn / di liên tục theo nhịp / nhả. Node gọi từng đoạn ngắn và kiểm phiên giữa các đoạn; ReleaseAll nhả nếu dừng giữa chừng.
  static int[] trailX = new int[4], trailY = new int[4]; static int trailN = 0; static double offX = 0, offY = 0;
  static void PenAt(int x, int y) {
    int vx = VX(), vy = VY(), vw = VW(), vh = VH();
    Send(new INPUT[] { M(0x8001 | 0x4000, (int)Math.Round((x - vx) * 65535.0 / Math.Max(1, vw - 1)), (int)Math.Round((y - vy) * 65535.0 / Math.Max(1, vh - 1)), 0) });
    trailX[trailN & 3] = x; trailY[trailN & 3] = y; trailN++;
  }
  // Con trỏ lệch khỏi mọi điểm ta vừa đặt = người dùng đang đẩy chuột. Cộng dồn (có quên dần) để rung nhẹ tự triệt tiêu; so với vài điểm gần nhất vì Windows có thể báo vị trí trễ một nhịp.
  static bool PenPushed() {
    POINT p; GetCursorPos(out p); int n = Math.Min(4, trailN); if (n == 0) return false;
    int ex = 0, ey = 0; long best = long.MaxValue;
    for (int i = 0; i < n; i++) { long dx = p.x - trailX[i], dy = p.y - trailY[i], d = dx * dx + dy * dy; if (d < best) { best = d; ex = (int)dx; ey = (int)dy; } }
    if (best <= 4) { ex = 0; ey = 0; }
    offX = offX * 0.95 + ex; offY = offY * 0.95 + ey;
    return offX * offX + offY * offY > TAKE * TAKE || (!heldR && (GetAsyncKeyState(2) & 0x8000) != 0);
  }
  public static string PenDown(int x, int y, long expect) {
    IntPtr fg = GetForegroundWindow();
    if (expect != 0 && fg.ToInt64() != expect) return "{\"ok\":false,\"why\":\"focus-changed\"," + FgBasic() + "}";
    var p = new POINT(); p.x = x; p.y = y; IntPtr at = WindowFromPoint(p);
    if (at == IntPtr.Zero || GetAncestor(at, 3) != GetAncestor(fg, 3)) { // 3 = GA_ROOTOWNER: bảng con/cửa sổ phụ của cùng ứng dụng vẫn tính là một
      IntPtr root = at == IntPtr.Zero ? at : GetAncestor(at, 2); uint pid = 0; if (root != IntPtr.Zero) GetWindowThreadProcessId(root, out pid);
      return "{\"ok\":false,\"why\":\"other-window\",\"title\":" + J(root == IntPtr.Zero ? "" : Title(root)) + ",\"exe\":" + J(pid == 0 ? "" : Exe(pid)) + "}";
    }
    trailN = 0; offX = offY = 0;
    Glide(x, y); PenAt(x, y); Thread.Sleep(12);
    Press("l"); Thread.Sleep(8);
    return "{\"ok\":true,\"hwnd\":" + fg.ToInt64() + "}";
  }
  public static string PenMove(string pts, bool yield) {
    if (!heldL) return "{\"ok\":false,\"why\":\"pen-up\"}";
    var clock = System.Diagnostics.Stopwatch.StartNew(); double due = 0; bool user = false;
    foreach (string q in pts.Split(';')) {
      string[] v = q.Split(','); due += int.Parse(v[2]);
      while (clock.Elapsed.TotalMilliseconds < due - 0.5) Thread.Sleep(1);
      if (yield && PenPushed()) { user = true; break; }
      PenAt(int.Parse(v[0]), int.Parse(v[1]));
    }
    if (user) Unpress("l"); else Mark();
    return "{\"ok\":true,\"user\":" + (user ? "true" : "false") + "}";
  }
  public static string PenUp() {
    if (heldL) { Thread.Sleep(8); Unpress("l"); Thread.Sleep(8); Mark(); }
    return "{\"ok\":true}";
  }
  public static string Wheel(int x, int y, int dx, int dy, string mods) {
    int[] m = Mods(mods);
    if (Goto(x, y)) Thread.Sleep(25);
    ModsDown(m);
    try {
      // Mỗi "nấc" = 120 đơn vị (WHEEL_DELTA); gửi từng nấc để ứng dụng cuộn mượt và đúng số dòng.
      int n = Math.Abs(dy); uint v = unchecked((uint)(dy > 0 ? -120 : 120));
      for (int i = 0; i < n; i++) { Send(new INPUT[] { M(0x0800, 0, 0, v) }); if ((i & 3) == 3) Thread.Sleep(4); }
      int h = Math.Abs(dx); uint hv = unchecked((uint)(dx > 0 ? 120 : -120));
      for (int i = 0; i < h; i++) { Send(new INPUT[] { M(0x1000, 0, 0, hv) }); if ((i & 3) == 3) Thread.Sleep(4); }
    } finally { ModsUp(m); }
    Thread.Sleep(10); Mark(); return Pos();
  }
  public static string Text(string s) {
    // Trước mỗi cụm: cửa sổ trước nhất phải còn là cửa sổ lúc bắt đầu gõ; đổi rồi thì DỪNG (đừng gõ phần còn lại vào cửa sổ lạ) và báo đã gõ bao nhiêu.
    var list = new List<INPUT>(); int sent = 0; IntPtr home = GetForegroundWindow(); bool lost = false;
    Func<INPUT[], int, bool> put = (keys, ms) => {
      if (keys.Length == 0) return true;
      if (GetForegroundWindow() != home) { Thread.Sleep(30); if (GetForegroundWindow() != home) { lost = true; return false; } } // 30 ms: bỏ qua lúc chuyển tiếp chớp nhoáng
      Send(keys); sent += keys.Length / 2; Thread.Sleep(ms); return true;
    };
    Func<bool> flush = () => { var a = list.ToArray(); list.Clear(); return put(a, 8); };
    foreach (char c in s) {
      if (c == '\r') continue;
      if (c == '\n' || c == '\t') { ushort vk = c == '\n' ? (ushort)0x0D : (ushort)0x09; if (!flush() || !put(new INPUT[] { K(vk, 0, 0), K(vk, 0, 2) }, 10)) break; continue; }
      list.Add(K(0, c, 4)); list.Add(K(0, c, 4 | 2));
      if (list.Count >= 32 && !flush()) break;
    }
    if (!lost) flush();
    Thread.Sleep(10); Mark();
    return lost ? "{\"ok\":false,\"why\":\"focus-changed\",\"sent\":" + sent + "," + FgBasic() + "}" : "{\"ok\":true}";
  }
  static bool Ext(int vk) { return vk == 0x5B || vk == 0x5C || (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x2C; }
  public static string Keys(int[] vks) {
    KeysDown(vks); try { Thread.Sleep(30); } finally { KeysUp(vks); }
    Thread.Sleep(20); Mark(); return "{\"ok\":true}";
  }

  public static string Hold(int[] vks, int ms) {
    ModsDown(vks);
    try { for (int left = ms; left > 0 && !halted; left -= 50) Thread.Sleep(Math.Min(50, left)); } finally { ModsUp(vks); }
    Thread.Sleep(10); Mark(); return "{\"ok\":true}";
  }
  // hold_key không chặn helper: nhấn xuống ở đây, node tự đợi (ngắt được khi phiên dừng) rồi gọi KUp; ReleaseAll nhả nếu quên.
  public static string KDown(int[] vks) { ModsDown(vks); Mark(); return "{\"ok\":true}"; }
  public static string KUp(int[] vks) { ModsUp(vks); Thread.Sleep(10); Mark(); return "{\"ok\":true}"; }
  // Nhả mọi nút chuột VÀ mọi phím còn đang giữ (kết thúc/dừng phiên giữa lúc left_mouse_down hoặc hold_key) — không bao giờ để chuột/Ctrl/Shift kẹt.
  public static string ReleaseAll() {
    lock (io) {
      var l = new List<INPUT>();
      if (heldL) l.Add(M(0x4, 0, 0, 0)); if (heldR) l.Add(M(0x10, 0, 0, 0)); if (heldM) l.Add(M(0x40, 0, 0, 0));
      foreach (int k in heldK) l.Add(K((ushort)k, 0, 2u | (Ext(k) ? 1u : 0u)));
      heldL = heldR = heldM = false; heldK.Clear();
      try { Raw(l.ToArray()); } catch { }
    }
    return "{\"ok\":true}";
  }

  // Helper TRƯỚC chết đột ngột khi đang giữ phím/chuột: nhả những thứ Windows còn coi là đang nhấn (nút chuột, phím bổ trợ, và các phím được nêu). Không nhấn gì.
  public static string Unstick(string keys) {
    var l = new List<INPUT>();
    if ((GetAsyncKeyState(1) & 0x8000) != 0) l.Add(M(0x4, 0, 0, 0)); if ((GetAsyncKeyState(2) & 0x8000) != 0) l.Add(M(0x10, 0, 0, 0)); if ((GetAsyncKeyState(4) & 0x8000) != 0) l.Add(M(0x40, 0, 0, 0));
    var ks = new HashSet<int>(Mods(keys)); foreach (int k in new int[] { 0x10, 0x11, 0x12, 0x5B, 0x5C }) ks.Add(k);
    foreach (int k in ks) if ((GetAsyncKeyState(k) & 0x8000) != 0) l.Add(K((ushort)k, 0, 2u | (Ext(k) ? 1u : 0u)));
    lock (io) { Raw(l.ToArray()); }
    return "{\"ok\":true,\"n\":" + l.Count + "}";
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
  // Tiến trình chạy quyền quản trị (khi ta thì không): Windows lặng lẽ bỏ mọi cú nhấp/phím gửi tới nó.
  static bool Elevated(uint pid) {
    IntPtr h = OpenProcess(0x1000, false, pid); if (h == IntPtr.Zero) return false;
    try {
      IntPtr t; if (!OpenProcessToken(h, 8, out t)) return Marshal.GetLastWin32Error() == 5;
      try { int v, n; return GetTokenInformation(t, 20, out v, 4, out n) && v != 0; } finally { CloseHandle(t); }
    } finally { CloseHandle(h); }
  }
  static readonly bool selfUp = Elevated((uint)System.Diagnostics.Process.GetCurrentProcess().Id);
  static string Win(IntPtr h) {
    uint pid = 0; if (h != IntPtr.Zero) GetWindowThreadProcessId(h, out pid);
    return "\"title\":" + J(h == IntPtr.Zero ? "" : Title(h)) + ",\"exe\":" + J(pid == 0 ? "" : Exe(pid)) + ",\"hwnd\":" + h.ToInt64() + ",\"up\":" + (!selfUp && pid != 0 && Elevated(pid) ? 1 : 0) + ",\"hung\":" + (h != IntPtr.Zero && IsHungAppWindow(h) ? 1 : 0) + ",\"own\":" + (pid != 0 && pid == selfPid ? 1 : 0);
  }
  // Cửa sổ nằm dưới điểm sắp nhấp (có thể khác cửa sổ đang ở trước).
  public static int[] Under(int x, int y) { if (x == CUR || y == CUR) { POINT p; GetCursorPos(out p); x = p.x; y = p.y; } return new int[] { x, y }; }
  public static string AtBasic(int x, int y) { var p = new POINT(); p.x = x; p.y = y; IntPtr at = WindowFromPoint(p); return Win(at == IntPtr.Zero ? at : GetAncestor(at, 2)); }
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
    Live();
    var h = new IntPtr(hv); if (!IsWindow(h)) return "{\"ok\":false,\"why\":\"gone\"}";
    if (GetForegroundWindow() == h && !IsIconic(h)) return "{\"ok\":true}"; // đã ở trước: đừng gửi Alt vào chính nó
    if (IsHungAppWindow(h)) return "{\"ok\":false,\"why\":\"not-responding\"}"; // cửa sổ treo: các lệnh đồng bộ dưới đây có thể treo theo
    if (IsIconic(h)) { ShowWindowAsync(h, 9); for (int i = 0; i < 20 && IsIconic(h); i++) Thread.Sleep(15); }
    // Alt giúp Windows cho phép đổi cửa sổ trước nhất; kèm phím trống 0xE8 để Alt đứng một mình không mở thanh menu (chữ gõ sau đó sẽ thành phím tắt menu).
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0xE8, 0, 0, UIntPtr.Zero); keybd_event(0xE8, 0, 2, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    bool ok = SetForegroundWindow(h) && GetForegroundWindow() == h;
    if (!ok) {
      uint pid; uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out pid); uint me = GetCurrentThreadId();
      bool att = fg != 0 && fg != me && !IsHungAppWindow(GetForegroundWindow()) && AttachThreadInput(me, fg, true);
      try { BringWindowToTop(h); ShowWindowAsync(h, 5); SetForegroundWindow(h); } finally { if (att) AttachThreadInput(me, fg, false); }
      ok = GetForegroundWindow() == h;
    }
    Thread.Sleep(30); Mark();
    return "{\"ok\":" + (ok ? "true" : "false") + "}";
  }
  public static long FgHwnd() { return GetForegroundWindow().ToInt64(); }
  public static string FgBasic() { return Win(GetForegroundWindow()); }
}
"@
$script:cap = $false
function Initialize-Cap {
  if ($script:cap) { return }
  Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System; using System.Drawing; using System.Drawing.Imaging; using System.Drawing.Drawing2D; using System.IO; using System.Runtime.InteropServices;
public static class CUCap {
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr d, int x, int y, int w, int h, IntPtr s, int sx, int sy, int rop);
  [DllImport("ntdll.dll")] static extern uint RtlComputeCrc32(uint seed, IntPtr p, int n);
  static Bitmap cur; static ImageCodecInfo jpg;
  // Dùng lại bộ đệm khi cùng kích thước: cấp phát 8 MB mỗi lần chụp tốn ~15 ms.
  static Bitmap Grab(int x, int y, int w, int h, Bitmap reuse) {
    if (w < 1 || h < 1 || w > 16384 || h > 16384) throw new Exception("kich thuoc chup khong hop le");
    bool same = reuse != null && reuse.Width == w && reuse.Height == h;
    var bmp = same ? reuse : new Bitmap(w, h, PixelFormat.Format32bppRgb);
    try {
      using (var g = Graphics.FromImage(bmp)) {
        IntPtr sd = GetDC(IntPtr.Zero); IntPtr dd = g.GetHdc();
        try { if (!BitBlt(dd, 0, 0, w, h, sd, x, y, 0x00CC0020 | 0x40000000)) throw new Exception("BitBlt that bai"); }
        finally { g.ReleaseHdc(dd); ReleaseDC(IntPtr.Zero, sd); }
      }
    } catch { if (!same) bmp.Dispose(); throw; }
    return bmp;
  }
  // Băm TOÀN BỘ điểm ảnh bằng CRC-32 của Windows (~2 ms; vòng lặp C# cũ ~17 ms).
  static uint Hash(Bitmap b) {
    var bd = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
    try { return RtlComputeCrc32(0, bd.Scan0, bd.Stride * b.Height); } finally { b.UnlockBits(bd); }
  }
  static string Jpeg(Bitmap src, int ow, int oh, int q) {
    Bitmap outb = src; bool own = false;
    if (ow != src.Width || oh != src.Height) {
      outb = new Bitmap(ow, oh, PixelFormat.Format32bppRgb); own = true;
      using (var g = Graphics.FromImage(outb)) {
        // Thu nhỏ nhẹ (Full HD → 1430×804): Bilinear đủ nét cho chữ, nhanh gấp ~2,7 lần bicubic. Thu nhỏ nhiều (2K/4K) cần lọc trước để không mất nét mảnh; phóng to (zoom) giữ bicubic.
        double k = (double)ow / src.Width;
        g.InterpolationMode = k >= 1 ? InterpolationMode.HighQualityBicubic : k >= 0.6 ? InterpolationMode.Bilinear : InterpolationMode.HighQualityBilinear;
        g.PixelOffsetMode = PixelOffsetMode.Half; g.CompositingMode = CompositingMode.SourceCopy;
        g.DrawImage(src, new Rectangle(0, 0, ow, oh), 0, 0, src.Width, src.Height, GraphicsUnit.Pixel);
      }
    }
    try {
      if (jpg == null) foreach (var c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") jpg = c;
      var ep = new EncoderParameters(1); ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)q);
      using (var ms = new MemoryStream()) { outb.Save(ms, jpg, ep); return Convert.ToBase64String(ms.ToArray()); }
    } finally { if (own) outb.Dispose(); }
  }
  public static string Cap(int x, int y, int w, int h) {
    var bmp = Grab(x, y, w, h, cur); if (cur != null && cur != bmp) cur.Dispose(); cur = bmp;
    uint hs = Hash(bmp);
    return "{\"ok\":true,\"hash\":" + hs + "}";
  }
  public static string Enc(int ow, int oh, int q) {
    if (cur == null) return "{\"ok\":false,\"why\":\"no capture\"}";
    return "{\"ok\":true,\"w\":" + ow + ",\"h\":" + oh + ",\"data\":\"" + Jpeg(cur, ow, oh, q) + "\"}";
  }
  public static string Zoom(int x, int y, int w, int h, int ow, int oh, int q) {
    using (var b = Grab(x, y, w, h, null)) return "{\"ok\":true,\"w\":" + ow + ",\"h\":" + oh + ",\"data\":\"" + Jpeg(b, ow, oh, q) + "\"}";
  }
}
"@
  $script:cap = $true
}
$script:uia = $false
function Initialize-Uia {
  if ($script:uia) { return }
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @"
using System; using System.Text; using System.Collections.Generic; using System.Threading.Tasks; using System.Windows.Automation;
public static class CUF {
  static string J(string s) { var sb = new StringBuilder("\""); foreach (char c in (s ?? "")) { if (c == '"' || c == '\\') sb.Append('\\').Append(c); else if (c < 32 || c > 126) sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c); } return sb.Append('"').ToString(); }
  // unk/timeout: KHÔNG BIẾT ô nào đang nhận phím (UIA lỗi, quá hạn, không có phần tử focus) — người gác coi là rủi ro cao (D-F5), không phải "an toàn".
  const string UNK = "\"pw\":false,\"name\":\"\",\"aid\":\"\",\"ctl\":\"\",\"unk\":true";
  public static string Probe() {
    string r = UNK;
    try {
      var t = Task.Run(() => {
        var e = AutomationElement.FocusedElement; if (e == null) return UNK;
        bool pw = (bool)e.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty);
        return "\"pw\":" + (pw ? "true" : "false") + ",\"name\":" + J(e.Current.Name) + ",\"aid\":" + J(e.Current.AutomationId) + ",\"ctl\":" + J(e.Current.ControlType.ProgrammaticName) + (Editable(e) ? ",\"ed\":1" : "");
      });
      if (t.Wait(1200)) r = t.Result; else r = UNK + ",\"timeout\":true";
    } catch (Exception) { }
    return r;
  }
  // Đang ở ô nhập chữ (không phải cả trang web, vốn là tài liệu chỉ đọc).
  static bool Editable(AutomationElement e) {
    ControlType ct = e.Current.ControlType; if (ct == ControlType.Edit) return true; if (ct != ControlType.Document) return false;
    object p; return !(e.TryGetCurrentPattern(ValuePattern.Pattern, out p) && ((ValuePattern)p).Current.IsReadOnly);
  }
  // Điều khiển nằm dưới điểm sắp nhấp: chữ/hình bên trong một nút thì lấy nút chứa nó (≤ 4 cấp). Quá hạn hoặc không rõ → tên rỗng.
  public static string At(int x, int y) {
    string r = "\"t\":\"\",\"n\":\"\",\"pw\":false";
    try {
      var t = Task.Run(() => {
        var e = AutomationElement.FromPoint(new System.Windows.Point(x, y)); if (e == null) return "";
        string kind = Kind(e.Current.ControlType), name = e.Current.Name ?? ""; bool pw = e.Current.IsPassword; var up = e;
        for (int i = 0; i < 4; i++) {
          ControlType ct = up.Current.ControlType;
          if (ct == ControlType.Button || ct == ControlType.MenuItem || ct == ControlType.Hyperlink || ct == ControlType.SplitButton || ct == ControlType.ListItem || ct == ControlType.TabItem || ct == ControlType.CheckBox || ct == ControlType.RadioButton || ct == ControlType.TreeItem) {
            string nm = up.Current.Name ?? ""; if (nm.Length > 0) { kind = Kind(ct); name = nm; } break;
          }
          if (ct == ControlType.Window || ct == ControlType.Document || ct == ControlType.Edit) break;
          up = TreeWalker.ControlViewWalker.GetParent(up); if (up == null) break;
        }
        string rc = ""; if (kind == "image") { var b = e.Current.BoundingRectangle; if (!b.IsEmpty && !double.IsInfinity(b.Width)) rc = ",\"rc\":[" + (int)b.Left + "," + (int)b.Top + "," + (int)b.Right + "," + (int)b.Bottom + "]"; }
        return "\"t\":" + J(kind) + ",\"n\":" + J(name.Length > 200 ? name.Substring(0, 200) : name) + ",\"pw\":" + (pw ? "true" : "false") + rc;
      });
      if (t.Wait(700)) { if (t.Result.Length > 0) r = t.Result; } else r += ",\"timeout\":true";
    } catch (Exception) { }
    return r;
  }
  // Nội dung ô đang nhận phím (để người dùng xem trước khi gửi). Không bao giờ đọc ô mật khẩu; chỉ ô nhập/văn bản.
  public static string FocusText(int max) {
    string res = "{\"ok\":false,\"why\":\"uia-failed\"}";
    try {
      var t = Task.Run(() => {
        var e = AutomationElement.FocusedElement; if (e == null) return "{\"ok\":true,\"text\":\"\"}";
        ControlType ct = e.Current.ControlType;
        if (e.Current.IsPassword || !(ct == ControlType.Edit || ct == ControlType.Document || ct == ControlType.Custom || ct == ControlType.Group)) return "{\"ok\":true,\"text\":\"\"}";
        object p; string s = "";
        // Tài liệu chỉ đọc = cả trang web đang nhận tiêu điểm, không phải ô soạn: đừng đưa chữ của trang ra như thể đó là nội dung sắp gửi.
        if (ct == ControlType.Document && e.TryGetCurrentPattern(ValuePattern.Pattern, out p) && ((ValuePattern)p).Current.IsReadOnly) return "{\"ok\":true,\"text\":\"\"}";
        if (e.TryGetCurrentPattern(TextPattern.Pattern, out p)) s = ((TextPattern)p).DocumentRange.GetText(max);
        if (string.IsNullOrEmpty(s) && e.TryGetCurrentPattern(ValuePattern.Pattern, out p)) s = ((ValuePattern)p).Current.Value ?? "";
        return "{\"ok\":true,\"text\":" + J(s.Length > max ? s.Substring(0, max) : s) + "}";
      });
      if (t.Wait(1200)) res = t.Result; else res = "{\"ok\":false,\"why\":\"uia-timeout\"}";
    } catch (Exception) { }
    return res;
  }
  static readonly ControlType[] KINDS = new ControlType[] { ControlType.Button, ControlType.CheckBox, ControlType.RadioButton, ControlType.ComboBox, ControlType.Edit, ControlType.Document, ControlType.Hyperlink, ControlType.ListItem, ControlType.MenuItem, ControlType.TabItem, ControlType.TreeItem, ControlType.Slider, ControlType.Spinner, ControlType.SplitButton, ControlType.DataItem, ControlType.Image, ControlType.Window };
  static string Kind(ControlType t) { string n = t.ProgrammaticName; int k = n.LastIndexOf('.'); return (k >= 0 ? n.Substring(k + 1) : n).ToLowerInvariant(); }
  static string Str(AutomationElement e, AutomationProperty p) { object v = e.GetCachedPropertyValue(p, true); return v is string ? (string)v : ""; }
  // Chỉ ĐỌC: tên/loại/khung/cờ của các phần tử tương tác trong cửa sổ hv (0 = cửa sổ trước nhất). Không đọc nội dung ô mật khẩu. Hạn chót 3,5 s (cửa sổ khổng lồ như trình duyệt: báo timeout).
  public static string Scan(long hv, string q, int max) {
    string r = "{\"ok\":false,\"why\":\"uia-failed\"}";
    try {
      var t = Task.Run(() => ScanCore(hv, q ?? "", max));
      if (t.Wait(3500)) r = t.Result; else r = "{\"ok\":false,\"why\":\"uia-timeout\"}";
    } catch (Exception) { }
    return r;
  }
  static string ScanCore(long hv, string q, int max) {
    if (hv == 0) return "{\"ok\":false,\"why\":\"no-window\"}";
    var root = AutomationElement.FromHandle(new IntPtr(hv));
    var conds = new List<Condition>();
    foreach (var k in KINDS) conds.Add(new PropertyCondition(AutomationElement.ControlTypeProperty, k));
    if (q.Length > 0) conds.Add(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text));
    Condition any = new OrCondition(conds.ToArray());
    Condition cond = new AndCondition(new PropertyCondition(AutomationElement.IsOffscreenProperty, false), any);
    var cr = new CacheRequest();
    cr.Add(AutomationElement.NameProperty); cr.Add(AutomationElement.ControlTypeProperty); cr.Add(AutomationElement.BoundingRectangleProperty);
    cr.Add(AutomationElement.IsEnabledProperty); cr.Add(AutomationElement.IsPasswordProperty); cr.Add(AutomationElement.AutomationIdProperty); cr.Add(AutomationElement.HasKeyboardFocusProperty);
    cr.Add(ValuePattern.ValueProperty); cr.Add(TogglePattern.ToggleStateProperty); cr.Add(SelectionItemPattern.IsSelectedProperty);
    cr.AutomationElementMode = AutomationElementMode.None;
    AutomationElementCollection col;
    using (cr.Activate()) { col = root.FindAll(TreeScope.Descendants, cond); }
    string ql = q.ToLowerInvariant();
    var sb = new StringBuilder("{\"ok\":true,\"win\":" + J(root.Current.Name) + ",\"hwnd\":" + hv + ",\"els\":["); int shown = 0, total = 0; bool first = true;
    foreach (AutomationElement e in col) {
      string name = e.Cached.Name ?? ""; ControlType ct = e.Cached.ControlType; string kind = Kind(ct);
      bool field = ct == ControlType.Edit || ct == ControlType.Document || ct == ControlType.ComboBox || ct == ControlType.Slider || ct == ControlType.Spinner;
      if (name.Length == 0 && !field) continue;
      var rc = e.Cached.BoundingRectangle; if (rc.IsEmpty || double.IsInfinity(rc.Width) || rc.Width < 1 || rc.Height < 1) continue;
      string aid = e.Cached.AutomationId ?? "";
      if (ql.Length > 0 && name.ToLowerInvariant().IndexOf(ql) < 0 && aid.ToLowerInvariant().IndexOf(ql) < 0 && kind.IndexOf(ql) < 0) continue;
      total++;
      if (shown >= max) continue;
      bool pw = e.Cached.IsPassword;
      string val = ""; if (field && !pw) { val = Str(e, ValuePattern.ValueProperty); if (val.Length > 120) val = val.Substring(0, 120); }
      string tg = ""; object tv = e.GetCachedPropertyValue(TogglePattern.ToggleStateProperty, true); if (tv is ToggleState) tg = ((ToggleState)tv) == ToggleState.On ? "on" : ((ToggleState)tv) == ToggleState.Off ? "off" : "mixed";
      bool sel = false; object sv = e.GetCachedPropertyValue(SelectionItemPattern.IsSelectedProperty, true); if (sv is bool) sel = (bool)sv;
      if (!first) sb.Append(','); first = false; shown++;
      sb.Append("{\"t\":" + J(kind) + ",\"n\":" + J(name.Length > 100 ? name.Substring(0, 100) : name) + ",\"id\":" + J(aid.Length > 60 ? aid.Substring(0, 60) : aid) + ",\"l\":" + (int)rc.Left + ",\"tp\":" + (int)rc.Top + ",\"r\":" + (int)rc.Right + ",\"b\":" + (int)rc.Bottom
        + ",\"en\":" + (e.Cached.IsEnabled ? 1 : 0) + ",\"fo\":" + (e.Cached.HasKeyboardFocus ? 1 : 0) + ",\"pw\":" + (pw ? 1 : 0) + ",\"sel\":" + (sel ? 1 : 0) + ",\"tg\":" + J(tg) + ",\"v\":" + J(val) + "}");
    }
    return sb.Append("],\"total\":" + total + "}").ToString();
  }
  // ---- Thao tác theo phần tử (D-T): tìm phần tử theo (tên, vai trò, id, hình chữ nhật) trong cửa sổ hv rồi liệt kê / kích hoạt / đặt giá trị / đọc chữ.
  // Mọi thứ chạy trong Task với hạn chót; KHÔNG đọc/ghi ô mật khẩu. C# 5: không dùng ?. / nội suy chuỗi.
  static Condition Interactive() {
    var conds = new List<Condition>();
    foreach (var k in KINDS) conds.Add(new PropertyCondition(AutomationElement.ControlTypeProperty, k));
    return new AndCondition(new PropertyCondition(AutomationElement.IsOffscreenProperty, false), new OrCondition(conds.ToArray()));
  }
  static bool Near(double a, int b) { return Math.Abs(a - b) <= 3; }
  // exact (rect hợp lệ): đúng tên + loại + khung (±3 px) → tối đa 1. Ngược lại: khớp tên chính xác (không phân biệt hoa thường), không có thì chứa tên.
  static List<AutomationElement> Find(long hv, string name, string role, string aid, int l, int tp, int r, int b) {
    var root = AutomationElement.FromHandle(new IntPtr(hv));
    var cr = new CacheRequest();
    cr.Add(AutomationElement.NameProperty); cr.Add(AutomationElement.ControlTypeProperty); cr.Add(AutomationElement.BoundingRectangleProperty);
    cr.Add(AutomationElement.AutomationIdProperty); cr.Add(AutomationElement.IsPasswordProperty); cr.Add(AutomationElement.IsEnabledProperty);
    var exact = new List<AutomationElement>(); var part = new List<AutomationElement>(); var byRect = new List<AutomationElement>();
    string nl = (name ?? "").ToLowerInvariant(); string rl = (role ?? "").ToLowerInvariant(); bool rectMode = r > l && b > tp;
    using (cr.Activate()) {
      AutomationElementCollection col = root.FindAll(TreeScope.Descendants, Interactive());
      foreach (AutomationElement e in col) {
        string kind = Kind(e.Cached.ControlType); if (rl.Length > 0 && kind != rl) continue;
        string en = e.Cached.Name ?? ""; string enl = en.ToLowerInvariant();
        if (rectMode) {
          var rc = e.Cached.BoundingRectangle; if (rc.IsEmpty) continue;
          string enc = enl.Length > 100 ? enl.Substring(0, 100) : enl; // ui_elements cắt tên ở 100 ký tự
          if (enc == nl && Near(rc.Left, l) && Near(rc.Top, tp) && Near(rc.Right, r) && Near(rc.Bottom, b)) byRect.Add(e);
          continue;
        }
        if (nl.Length == 0) continue;
        if (enl == nl) exact.Add(e); else if (enl.IndexOf(nl) >= 0) part.Add(e);
      }
    }
    if (rectMode) return byRect;
    return exact.Count > 0 ? exact : part;
  }
  static string Desc(AutomationElement e) {
    var rc = e.Cached.BoundingRectangle; string aid = e.Cached.AutomationId ?? ""; string nm = e.Cached.Name ?? "";
    return "{\"t\":" + J(Kind(e.Cached.ControlType)) + ",\"n\":" + J(nm.Length > 100 ? nm.Substring(0, 100) : nm) + ",\"id\":" + J(aid.Length > 60 ? aid.Substring(0, 60) : aid) + ",\"l\":" + (int)rc.Left + ",\"tp\":" + (int)rc.Top + ",\"r\":" + (int)rc.Right + ",\"b\":" + (int)rc.Bottom
      + ",\"en\":" + (e.Cached.IsEnabled ? 1 : 0) + ",\"pw\":" + (e.Cached.IsPassword ? 1 : 0) + "}";
  }
  public static string UiFind(long hv, string name, string role, string aid, int l, int tp, int r, int b) {
    string res = "{\"ok\":false,\"why\":\"uia-failed\"}";
    try {
      var t = Task.Run(() => {
        if (hv == 0) return "{\"ok\":false,\"why\":\"no-window\"}";
        var list = Find(hv, name, role, aid, l, tp, r, b);
        var sb = new StringBuilder("{\"ok\":true,\"count\":" + list.Count + ",\"els\":[");
        for (int i = 0; i < list.Count && i < 5; i++) { if (i > 0) sb.Append(','); sb.Append(Desc(list[i])); }
        return sb.Append("]}").ToString();
      });
      if (t.Wait(3500)) res = t.Result; else res = "{\"ok\":false,\"why\":\"uia-timeout\"}";
    } catch (Exception) { }
    return res;
  }
  class Stage { public string s = ""; }
  // op: invoke | setvalue. Chỉ chạy trên đúng MỘT phần tử khớp khung (người gọi đã kiểm bằng UiFind).
  public static string UiAct(long hv, string op, string name, string role, int l, int tp, int r, int b, string value) {
    var st = new Stage(); string res = "{\"ok\":false,\"why\":\"uia-failed\"}";
    try {
      var t = Task.Run(() => {
        if (hv == 0) return "{\"ok\":false,\"why\":\"no-window\"}";
        var list = Find(hv, name, role, "", l, tp, r, b);
        if (list.Count != 1) return "{\"ok\":false,\"why\":\"" + (list.Count == 0 ? "not-found" : "ambiguous") + "\"}";
        var e = list[0];
        if (e.Cached.IsPassword) return "{\"ok\":false,\"why\":\"password\"}";
        if (!e.Cached.IsEnabled) return "{\"ok\":false,\"why\":\"disabled\"}";
        object p;
        if (op == "setvalue") {
          if (!e.TryGetCurrentPattern(ValuePattern.Pattern, out p)) return "{\"ok\":false,\"why\":\"not-supported\"}";
          var vp = (ValuePattern)p; if (vp.Current.IsReadOnly) return "{\"ok\":false,\"why\":\"read-only\"}";
          st.s = "acting"; vp.SetValue(value); return "{\"ok\":true,\"how\":\"value\"}";
        }
        if (e.TryGetCurrentPattern(InvokePattern.Pattern, out p)) { st.s = "acting"; ((InvokePattern)p).Invoke(); return "{\"ok\":true,\"how\":\"invoke\"}"; }
        if (e.TryGetCurrentPattern(TogglePattern.Pattern, out p)) { st.s = "acting"; ((TogglePattern)p).Toggle(); return "{\"ok\":true,\"how\":\"toggle\"}"; }
        if (e.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) { st.s = "acting"; ((SelectionItemPattern)p).Select(); return "{\"ok\":true,\"how\":\"select\"}"; }
        if (e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p)) {
          var ec = (ExpandCollapsePattern)p; st.s = "acting";
          if (ec.Current.ExpandCollapseState == ExpandCollapseState.Collapsed) { ec.Expand(); return "{\"ok\":true,\"how\":\"expand\"}"; }
          ec.Collapse(); return "{\"ok\":true,\"how\":\"collapse\"}";
        }
        return "{\"ok\":false,\"why\":\"not-supported\"}";
      });
      // Invoke có thể không trả về khi nó mở hộp thoại modal: đã gọi mà quá hạn = coi là đã kích hoạt (người gọi chụp lại màn hình).
      if (t.Wait(6000)) res = t.Result; else res = st.s == "acting" ? "{\"ok\":true,\"how\":\"slow\"}" : "{\"ok\":false,\"why\":\"uia-timeout\"}";
    } catch (Exception) { }
    return res;
  }
  static string TextOf(AutomationElement e, int max) {
    object p; string s = "";
    try {
      if (e.TryGetCurrentPattern(TextPattern.Pattern, out p)) s = ((TextPattern)p).DocumentRange.GetText(max);
      else if (e.TryGetCurrentPattern(ValuePattern.Pattern, out p)) s = ((ValuePattern)p).Current.Value;
    } catch (Exception) { }
    if (string.IsNullOrEmpty(s)) { try { s = e.Current.Name; } catch (Exception) { s = ""; } }
    return s ?? "";
  }
  // Đọc chữ: phần tử đích (nếu có) hoặc cả cửa sổ. Chỉ Document/Edit/Text; BỎ ô mật khẩu; dừng khi đủ max ký tự hoặc quá 3 s.
  public static string UiText(long hv, string name, string role, int l, int tp, int r, int b, int max) {
    string res = "{\"ok\":false,\"why\":\"uia-failed\"}";
    try {
      var t = Task.Run(() => {
        if (hv == 0) return "{\"ok\":false,\"why\":\"no-window\"}";
        AutomationElement root;
        if ((name ?? "").Length > 0) {
          var list = Find(hv, name, role, "", l, tp, r, b);
          if (list.Count == 0) return "{\"ok\":false,\"why\":\"not-found\"}";
          if (list.Count > 1) return "{\"ok\":false,\"why\":\"ambiguous\",\"count\":" + list.Count + "}";
          if (list[0].Cached.IsPassword) return "{\"ok\":false,\"why\":\"password\"}";
          root = list[0];
        } else root = AutomationElement.FromHandle(new IntPtr(hv));
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var sb = new StringBuilder(); bool trunc = false; string last = "";
        var kinds = new Condition[] { new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document), new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit), new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text) };
        var col = root.FindAll(TreeScope.Descendants, new AndCondition(new PropertyCondition(AutomationElement.IsOffscreenProperty, false), new OrCondition(kinds)));
        var all = new List<AutomationElement>();
        if (!(bool)root.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty)) { ControlType rt = root.Current.ControlType; if (rt == ControlType.Document || rt == ControlType.Edit || rt == ControlType.Text) all.Add(root); }
        foreach (AutomationElement e in col) all.Add(e);
        int n = 0;
        foreach (AutomationElement e in all) {
          if (sw.ElapsedMilliseconds > 3000 || n >= 200) { trunc = true; break; }
          n++;
          bool pw = false; try { pw = (bool)e.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty); } catch (Exception) { }
          if (pw) continue;
          string s = TextOf(e, max); if (s.Length == 0 || s == last) continue;
          last = s; if (sb.Length > 0) sb.Append('\n'); sb.Append(s);
          if (sb.Length >= max) { trunc = true; break; }
        }
        string outp = sb.ToString(); if (outp.Length > max) { outp = outp.Substring(0, max); trunc = true; }
        return "{\"ok\":true,\"trunc\":" + (trunc ? "true" : "false") + ",\"text\":" + J(outp) + "}";
      });
      if (t.Wait(4500)) res = t.Result; else res = "{\"ok\":false,\"why\":\"uia-timeout\"}";
    } catch (Exception) { }
    return res;
  }
}
"@
  $script:uia = $true
}
function Get-Focus {
  Initialize-Uia
  return '{"ok":true,' + [CUF]::Probe() + ',' + [CU]::FgBasic() + ',"secure":' + ([CU]::Secure().ToString().ToLower()) + '}'
}
$ready = [CU]::Init([uint32]0)
[CU]::Listen()
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [CU]::Next())) {
  $a = $line.Split([char]9)
  $id = $a[0]
  try {
    switch ($a[1]) {
      'ping' { $r = '{"ok":true}' }
      'clippriv' { $r = '{"ok":true,"private":' + ([CU]::ClipPrivate().ToString().ToLower()) + '}' }
      'init' { $r = [CU]::Init([uint32]$a[2]) }
      'mark' { $r = [CU]::Mark() }
      'state' { $r = [CU]::State() }
      'desktop' { $r = [CU]::Desktop() }
      'warm' { Initialize-Cap; Initialize-Uia; $r = '{"ok":true}' }
      'cap' { Initialize-Cap; $r = [CUCap]::Cap([int]$a[2], [int]$a[3], [int]$a[4], [int]$a[5]) }
      'enc' { Initialize-Cap; $r = [CUCap]::Enc([int]$a[2], [int]$a[3], [int]$a[4]) }
      'zoom' { Initialize-Cap; $r = [CUCap]::Zoom([int]$a[2], [int]$a[3], [int]$a[4], [int]$a[5], [int]$a[6], [int]$a[7], [int]$a[8]) }
      'pos' { $r = [CU]::Pos2() }
      'move' { $r = [CU]::Move([int]$a[2], [int]$a[3]) }
      'click' { $r = [CU]::Click([int]$a[2], [int]$a[3], $a[4], [int]$a[5], $a[6]) }
      'mbtn' { $r = [CU]::Button([int]$a[2], [int]$a[3], $a[4], ($a[5] -eq '1')) }
      'drag' { $r = [CU]::Drag([int]$a[2], [int]$a[3], [int]$a[4], [int]$a[5], $a[6], $a[7]) }
      'pdown' { $r = [CU]::PenDown([int]$a[2], [int]$a[3], [long]$a[4]) }
      'pmove' { $r = [CU]::PenMove($a[2], ($a[3] -ne '0')) }
      'pup' { $r = [CU]::PenUp() }
      'wheel' { $r = [CU]::Wheel([int]$a[2], [int]$a[3], [int]$a[4], [int]$a[5], $a[6]) }
      'hold' { $r = [CU]::Hold([int[]]($a[2].Split(',') | ForEach-Object { [int]$_ }), [int]$a[3]) }
      'kdown' { $r = [CU]::KDown([int[]]($a[2].Split(',') | ForEach-Object { [int]$_ })) }
      'kup' { $r = [CU]::KUp([int[]]($a[2].Split(',') | ForEach-Object { [int]$_ })) }
      'release' { $r = [CU]::ReleaseAll() }
      'unstick' { $r = [CU]::Unstick($a[2]) }
      'text' { $r = [CU]::Text([System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[2]))) }
      'keys' { $r = [CU]::Keys([int[]]($a[2].Split(',') | ForEach-Object { [int]$_ })) }
      'focus' { $r = Get-Focus }
      'at' { Initialize-Uia; $q = [CU]::Under([int]$a[2], [int]$a[3]); $r = '{"ok":true,' + [CU]::AtBasic($q[0], $q[1]) + ',' + [CUF]::At($q[0], $q[1]) + '}' }
      'focustext' { Initialize-Uia; $r = [CUF]::FocusText([int]$a[2]) }
      'fg' { $r = '{"ok":true,' + [CU]::FgBasic() + '}' }
      'uia' { Initialize-Uia; $hw = [long]$a[2]; if ($hw -eq 0) { $hw = [CU]::FgHwnd() }; $r = [CUF]::Scan($hw, [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[3])), [int]$a[4]) }
      'uifind' { Initialize-Uia; $hw = [long]$a[2]; if ($hw -eq 0) { $hw = [CU]::FgHwnd() }; $r = [CUF]::UiFind($hw, [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[3])), $a[4], '', [int]$a[5], [int]$a[6], [int]$a[7], [int]$a[8]) }
      'uiact' { Initialize-Uia; $hw = [long]$a[2]; if ($hw -eq 0) { $hw = [CU]::FgHwnd() }; $r = [CUF]::UiAct($hw, $a[3], [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[4])), $a[5], [int]$a[6], [int]$a[7], [int]$a[8], [int]$a[9], [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[10]))) }
      'uitext' { Initialize-Uia; $hw = [long]$a[2]; if ($hw -eq 0) { $hw = [CU]::FgHwnd() }; $r = [CUF]::UiText($hw, [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[3])), $a[4], [int]$a[5], [int]$a[6], [int]$a[7], [int]$a[8], [int]$a[9]) }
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
[void][CU]::ReleaseAll()
`;

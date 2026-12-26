/**
 * Tiến trình PowerShell nền của thú cưng (C# qua Add-Type, cùng cách với key-tap.ts; không thêm phụ thuộc native).
 *  - Nút và con lăn chuột: Raw Input ở chế độ nền. KHÔNG dùng hook chuột, nên không bao giờ làm trễ hay kẹt con trỏ thật.
 *  - Hình con trỏ hiện tại (mũi tên / nhập chữ / đang chờ / đang ẩn) và âm lượng: hỏi thưa.
 *  - Giấu con trỏ: SetSystemCursor đổi mọi con trỏ thành một chấm mờ (Windows tự vẽ nên không trễ). Chấm hiện khi tay đang rê hoặc
 *    thú cưng còn ở xa, tan khi dừng tay và thú cưng đã đứng vào chỗ đó. Chỉ trong phiên đăng nhập này, không ghi registry.
 *    Tự trả con trỏ gốc khi thoát hoặc khi app chết (stdin đóng).
 *  - Menu Start, Tìm kiếm, bảng thông báo nằm ở lớp cao hơn mọi cửa sổ thường: báo khi con trỏ tới đó, rồi nhận từng khung hình
 *    thú cưng làm hình con trỏ (con trỏ luôn được vẽ trên tất cả).
 * Không đọc bàn phím, không đọc nội dung cửa sổ, không gửi thao tác nào ra ngoài.
 * In ra: "R" sẵn sàng; "L1/L0 R1/R0 M1/M0"; "W <nấc>"; "C a|t|w|h"; "V"; "K 1|0" (đã giấu con trỏ / đã trả lại); "A 1|0" (con trỏ ở gần cửa sổ lớp cao); "I" (đã nhận khung hình);
 * "E <mã>".
 */
export const INPUT_SCRIPT = String.raw`
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Threading;
public static class AiSymbi {
  delegate IntPtr WndProc(IntPtr h, uint m, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct WndClass { public uint style; public WndProc proc; public int a; public int b; public IntPtr inst; public IntPtr icon; public IntPtr cur; public IntPtr bg; public string menu; public string name; }
  [StructLayout(LayoutKind.Sequential)] struct Msg { public IntPtr hwnd; public uint message; public IntPtr w; public IntPtr l; public uint time; public int x; public int y; }
  [StructLayout(LayoutKind.Sequential)] struct RawDev { public ushort page; public ushort usage; public uint flags; public IntPtr target; }
  [StructLayout(LayoutKind.Sequential)] struct CurInfo { public int size; public int flags; public IntPtr cur; public int x; public int y; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern ushort RegisterClass(ref WndClass c);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateWindowEx(uint ex, string cls, string name, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr p);
  [DllImport("user32.dll")] static extern IntPtr DefWindowProc(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern int GetMessage(out Msg m, IntPtr h, uint a, uint b);
  [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref Msg m);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr SetTimer(IntPtr h, IntPtr id, uint ms, IntPtr fn);
  [DllImport("user32.dll")] static extern bool KillTimer(IntPtr h, IntPtr id);
  [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterRawInputDevices(RawDev[] d, uint n, uint size);
  [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr raw, uint cmd, byte[] data, ref uint size, uint header);
  [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CurInfo c);
  [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr inst, IntPtr id);
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr CreateIconFromResourceEx(byte[] bits, uint n, bool icon, uint ver, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern IntPtr CopyIcon(IntPtr h);
  [DllImport("user32.dll")] static extern bool DestroyCursor(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(long p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetWindowBand(IntPtr h, out uint band);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetSystemCursor(IntPtr cur, uint id);
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, IntPtr p, uint f);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);

  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DevEnum { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevEnum { int EnumAudioEndpoints(int f, int m, out IntPtr c); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDev d); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDev { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IVol {
    int RegisterControlChangeNotify(IntPtr p); int UnregisterControlChangeNotify(IntPtr p); int GetChannelCount(out int c);
    int SetMasterVolumeLevel(float v, ref Guid g); int SetMasterVolumeLevelScalar(float v, ref Guid g); int GetMasterVolumeLevel(out float v);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float v); int SetChannelVolumeLevel(uint c, float v, ref Guid g); int SetChannelVolumeLevelScalar(uint c, float v, ref Guid g);
    int GetChannelVolumeLevel(uint c, out float v); int GetChannelVolumeLevelScalar(uint c, out float v); int SetMute(bool m, ref Guid g); [PreserveSig] int GetMute(out bool m);
  }

  static readonly uint[] Ids = { 32512, 32649, 32513, 32514, 32650, 32515, 32646, 32645, 32644, 32642, 32643, 32648, 32651, 32516 };
  static readonly ConcurrentQueue<string> cmds = new ConcurrentQueue<string>();
  static readonly byte[] buf = new byte[256];
  static readonly bool[] down = new bool[3];
  static WndProc proc; static IntPtr win; static bool watching, cursorsOn, gone;
  static char shape = 'a'; static int tick; static IVol vol; static float lastVol = -1; static bool lastMute;
  static IntPtr hWait, hBusy, hText;
  // chấm mờ: năm mức đậm nhạt, 0 = tan hẳn
  static readonly IntPtr[] dots = new IntPtr[5]; static int level = -1, lastX, lastY, movedAt; static bool near, dotsOn;
  // thú cưng đang được vẽ bằng hình con trỏ
  static readonly uint[] Main = { 32512, 32649, 32513, 32650, 32514 }; static bool riding, above, noBand; static int away;

  static void Say(string s) { try { Console.Out.Write(s + "\n"); Console.Out.Flush(); } catch { Quit(); } }
  static void Restore() { if (cursorsOn) { cursorsOn = false; SystemParametersInfo(0x57, 0, IntPtr.Zero, 0); } }
  static void Quit() { if (gone) return; gone = true; Restore(); Environment.Exit(0); }

  static void Button(int i, bool d) { if (down[i] == d) return; down[i] = d; Say("LRM"[i] + (d ? "1" : "0")); }
  static void Raw(IntPtr l) {
    uint size = (uint)buf.Length, head = (uint)(8 + 2 * IntPtr.Size);
    uint got = GetRawInputData(l, 0x10000003, buf, ref size, head);
    if (got == uint.MaxValue || got < head + 8 || BitConverter.ToInt32(buf, 0) != 0) return;
    if (dotsOn && (BitConverter.ToInt32(buf, (int)head + 12) != 0 || BitConverter.ToInt32(buf, (int)head + 16) != 0)) Moved();
    int f = BitConverter.ToUInt16(buf, (int)head + 4);
    if (f == 0) return;
    bool swap = GetSystemMetrics(23) != 0; int a = swap ? 1 : 0, b = swap ? 0 : 1;
    if ((f & 1) != 0) Button(a, true); if ((f & 2) != 0) Button(a, false);
    if ((f & 4) != 0) Button(b, true); if ((f & 8) != 0) Button(b, false);
    if ((f & 16) != 0) Button(2, true); if ((f & 32) != 0) Button(2, false);
    if ((f & 0x400) != 0) Say("W " + BitConverter.ToInt16(buf, (int)head + 6));
  }
  static void Poll() {
    // bàn di chuột và phần mềm giả lập có thể không qua Raw Input: đối chiếu với trạng thái phím thật
    bool swap = GetSystemMetrics(23) != 0;
    Button(0, (GetAsyncKeyState(swap ? 2 : 1) & 0x8000) != 0); Button(1, (GetAsyncKeyState(swap ? 1 : 2) & 0x8000) != 0); Button(2, (GetAsyncKeyState(4) & 0x8000) != 0);
    var c = new CurInfo(); c.size = Marshal.SizeOf(typeof(CurInfo));
    if (GetCursorInfo(ref c)) {
      if (c.x != lastX || c.y != lastY) { lastX = c.x; lastY = c.y; Moved(); }
      char s = (c.flags & 1) == 0 ? 'h' : c.cur == hText ? 't' : (c.cur == hWait || c.cur == hBusy) ? 'w' : 'a';
      if (s != shape) { shape = s; Say("C " + s); }
    }
    Above(c.x, c.y);
    if (dotsOn && !riding) { if (!near) Level(4); else if (level > 0 && unchecked(Environment.TickCount - movedAt) > 450) Level(level - 1); }
    if (++tick % 6 == 0) Volume();
  }
  static void Volume() {
    try {
      if (vol == null || tick % 150 == 0) {
        if (vol != null) Marshal.ReleaseComObject(vol); vol = null;
        IDev d; object o; Guid iid = typeof(IVol).GUID; var en = (IDevEnum)(object)new DevEnum();
        if (en.GetDefaultAudioEndpoint(0, 0, out d) == 0 && d != null) { if (d.Activate(ref iid, 23, IntPtr.Zero, out o) == 0) vol = (IVol)o; Marshal.ReleaseComObject(d); }
        Marshal.ReleaseComObject(en); lastVol = -1;
      }
      float v; bool m;
      if (vol == null || vol.GetMasterVolumeLevelScalar(out v) != 0 || vol.GetMute(out m) != 0) { vol = null; return; }
      if (lastVol >= 0 && (Math.Abs(v - lastVol) > 0.004f || m != lastMute)) Say("V");
      lastVol = v; lastMute = m;
    } catch { vol = null; }
  }
  static void Watch(bool on) {
    if (on == watching) return;
    var d = new[] { new RawDev { page = 1, usage = 2, flags = on ? 0x100u : 1u, target = on ? win : IntPtr.Zero } };
    if (!RegisterRawInputDevices(d, 1, (uint)Marshal.SizeOf(typeof(RawDev))) && on) Say("E " + Marshal.GetLastWin32Error());
    watching = on; vol = null; lastVol = -1;
    if (on) SetTimer(win, (IntPtr)1, 33, IntPtr.Zero); else KillTimer(win, (IntPtr)1);
  }
  static bool High(int x, int y) {
    IntPtr h = WindowFromPoint(((long)y << 32) | (uint)x); uint band;
    if (h == IntPtr.Zero) return false;
    return GetWindowBand(GetAncestor(h, 2), out band) && band > 2;
  }
  /** dò cả bốn phía: thú cưng đứng cạnh con trỏ cũng bị che */
  static void Above(int x, int y) {
    if (noBand) return;
    bool on;
    try { on = High(x, y) || High(x - 80, y) || High(x + 80, y) || High(x, y - 80) || High(x, y + 40); } catch { noBand = true; return; }
    away = on ? 0 : away + 1;
    if (on != above && (on || away >= 3)) { above = on; Say(on ? "A 1" : "A 0"); }
  }
  /** một khung hình thú cưng: cạnh, điểm trỏ, điểm ảnh BGRA (base64), dòng dưới lên */
  static void Picture(string[] p) {
    int n, hx, hy;
    if (p.Length == 5 && int.TryParse(p[1], out n) && int.TryParse(p[2], out hx) && int.TryParse(p[3], out hy) && n >= 32 && n <= 256 && hx >= 0 && hy >= 0 && hx < n && hy < n) {
      byte[] px = Convert.FromBase64String(p[4]);
      if (px.Length == n * n * 4) {
        var b = Blank(n, hx, hy); Buffer.BlockCopy(px, 0, b, 44, px.Length);
        IntPtr h = CreateIconFromResourceEx(b, (uint)b.Length, false, 0x30000, n, n, 0);
        if (h != IntPtr.Zero) {
          if (!riding) { if (dotsOn) Level(4); riding = true; if (!cursorsOn) { cursorsOn = true; Say("K 1"); } }
          foreach (uint id in Main) { IntPtr k = CopyIcon(h); if (k != IntPtr.Zero && !SetSystemCursor(k, id)) DestroyCursor(k); }
          DestroyCursor(h);
        }
      }
    }
    Say("I");
  }
  static void Unride() {
    if (!riding) return;
    riding = false; level = -1;
    if (dotsOn) Moved(); else { Restore(); Say("K 0"); }
  }
  static void Moved() { movedAt = Environment.TickCount; if (dotsOn && !riding) Level(4); }
  /** SetSystemCursor giữ luôn ảnh được đưa vào nên mỗi lần đưa một bản sao */
  static int Level(int l) {
    if (l == level) return Ids.Length;
    level = l; int ok = 0;
    foreach (uint id in Ids) { IntPtr h = CopyIcon(dots[l]); if (h == IntPtr.Zero) continue; if (SetSystemCursor(h, id)) ok++; else DestroyCursor(h); }
    return ok;
  }
  /** khung rỗng của một con trỏ 32 bit: điểm trỏ, đầu ảnh, điểm ảnh, mặt nạ.
   *  Ảnh trong suốt hẳn thì Windows bỏ qua độ mờ mà dùng mặt nạ: để toàn 1 = không vẽ gì */
  static byte[] Blank(int n, int hx, int hy) {
    int mask = (n + 31) / 32 * 4 * n; var b = new byte[44 + n * n * 4 + mask];
    BitConverter.GetBytes((ushort)hx).CopyTo(b, 0); BitConverter.GetBytes((ushort)hy).CopyTo(b, 2);
    BitConverter.GetBytes(40).CopyTo(b, 4); BitConverter.GetBytes(n).CopyTo(b, 8); BitConverter.GetBytes(n * 2).CopyTo(b, 12); b[16] = 1; b[18] = 32;
    for (int i = b.Length - mask; i < b.Length; i++) b[i] = 255;
    return b;
  }
  /** chấm xám đường kính 16 (ô 32), mép mềm, quầng sáng mỏng để còn thấy trên nền tối */
  static IntPtr Dot(int n, double strength) {
    var b = Blank(n, n / 2, n / 2); double k = 32.0 / n;
    for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
      double dx = (x - n / 2) * k, dy = (n - 1 - y - n / 2) * k, d = Math.Sqrt(dx * dx + dy * dy);
      double core = Math.Max(0, Math.Min(1, (8.4 - d) / 2.8)) * 0.52, glow = Math.Max(0, 1 - Math.Abs(d - 8.2) / 2.2) * 0.4 * (1 - core), a = core + glow;
      if (a <= 0) continue;
      byte v = (byte)Math.Round((58 * core + 250 * glow) / a); int o = 44 + (y * n + x) * 4;
      b[o] = b[o + 1] = b[o + 2] = v; b[o + 3] = (byte)Math.Round(a * strength * 255);
    }
    return CreateIconFromResourceEx(b, (uint)b.Length, false, 0x30000, n, n, 0);
  }
  static void Cursors(int n) {
    for (int i = 0; i < 5; i++) { if (dots[i] != IntPtr.Zero) DestroyCursor(dots[i]); dots[i] = Dot(n, i / 4.0); }
    level = -1; movedAt = Environment.TickCount; dotsOn = true;
    if (riding) return;
    // nạp hỏng thì giữ nguyên cờ: lần đặt trước vẫn có thể còn trên máy
    if (Level(4) > 0) { cursorsOn = true; Say("K 1"); } else { dotsOn = false; Say("E 9"); }
  }
  static void Command(string c) {
    if (c == "watch 1") Watch(true);
    else if (c == "watch 0") Watch(false);
    else if (c == "cur 0") { dotsOn = false; if (!riding) { cursorsOn = true; Restore(); Say("K 0"); } }
    else if (c == "img 0") Unride();
    else if (c.StartsWith("img ")) Picture(c.Split(' '));
    else if (c == "near 1") near = true;
    else if (c == "near 0") near = false;
    else if (c.StartsWith("cur ")) { int n; if (int.TryParse(c.Substring(4), out n) && n >= 32 && n <= 128) Cursors(n); }
  }
  static IntPtr OnMsg(IntPtr h, uint m, IntPtr w, IntPtr l) {
    if (m == 0xFF) Raw(l);
    else if (m == 0x113) Poll();
    else if (m == 0x8001) { string c; while (cmds.TryDequeue(out c)) { try { Command(c); } catch { } } return IntPtr.Zero; }
    else if (m == 0x8002) { Quit(); return IntPtr.Zero; }
    return DefWindowProc(h, m, w, l);
  }
  public static void Run() {
    proc = OnMsg;
    var wc = new WndClass { proc = proc, inst = GetModuleHandle(null), name = "AiSymbiInput" };
    RegisterClass(ref wc);
    win = CreateWindowEx(0, "AiSymbiInput", "", 0, 0, 0, 0, 0, (IntPtr)(-3), IntPtr.Zero, wc.inst, IntPtr.Zero);
    if (win == IntPtr.Zero) { Say("E " + Marshal.GetLastWin32Error()); Environment.Exit(2); }
    hText = LoadCursor(IntPtr.Zero, (IntPtr)32513); hWait = LoadCursor(IntPtr.Zero, (IntPtr)32514); hBusy = LoadCursor(IntPtr.Zero, (IntPtr)32650);
    var t = new Thread(() => {
      try { string s; while ((s = Console.In.ReadLine()) != null) { cmds.Enqueue(s.Trim()); PostMessage(win, 0x8001, IntPtr.Zero, IntPtr.Zero); } } catch { }
      PostMessage(win, 0x8002, IntPtr.Zero, IntPtr.Zero); Thread.Sleep(1500); Quit();
    });
    t.IsBackground = true; t.Start();
    Say("R");
    Msg msg;
    try { while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) DispatchMessage(ref msg); } finally { Restore(); }
  }
}
'@
[AiSymbi]::Run()
`;

/** Trả bộ con trỏ gốc của Windows: dùng khi lần chạy trước chết giữa chừng. */
export const RESTORE_SCRIPT = String.raw`
Add-Type -Namespace AiSymbi -Name Cur -MemberDefinition '[DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint a, uint b, IntPtr p, uint f);'
[void][AiSymbi.Cur]::SystemParametersInfo(0x57, 0, [IntPtr]::Zero, 0)
`;

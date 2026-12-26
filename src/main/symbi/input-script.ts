/**
 * Tiến trình PowerShell nền của thú cưng (C# qua Add-Type, cùng cách với key-tap.ts; không thêm phụ thuộc native).
 *  - Nút và con lăn chuột: Raw Input ở chế độ nền. KHÔNG dùng hook chuột, nên không bao giờ làm trễ hay kẹt con trỏ thật.
 *  - Hình con trỏ hiện tại (mũi tên / nhập chữ / đang chờ / đang ẩn) và âm lượng: hỏi thưa.
 *  - Thu nhỏ con trỏ: lấy đúng bộ con trỏ người dùng đang chọn, thu hình còn một phần ba quanh điểm bấm rồi đặt bằng SetSystemCursor.
 *    Windows tự vẽ nên không trễ. Chỉ trong phiên đăng nhập này, không ghi registry. Tự trả con trỏ gốc khi thoát hoặc khi app chết (stdin đóng).
 *  - Menu Start, Tìm kiếm, bảng thông báo nằm ở lớp cao hơn mọi cửa sổ thường: lớp phủ không vẽ đè được nên báo khi con trỏ
 *    tới gần đó để thú cưng né đi.
 * Không đọc bàn phím, không đọc nội dung cửa sổ, không gửi thao tác nào ra ngoài.
 * In ra: "R" sẵn sàng; "L1/L0 R1/R0 M1/M0"; "W <nấc>"; "C a|t|w|h"; "V"; "K 1|0" (đã thu nhỏ con trỏ / đã trả lại); "A 1|0" (con trỏ ở gần cửa sổ lớp cao);
 * "E <mã>".
 */
export const INPUT_SCRIPT = String.raw`
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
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
  [StructLayout(LayoutKind.Sequential)] struct IconInfo { public int icon; public int hx; public int hy; public IntPtr mask; public IntPtr color; }
  [StructLayout(LayoutKind.Sequential)] struct Bmp { public int type; public int w; public int h; public int stride; public ushort planes; public ushort bpp; public IntPtr bits; }
  [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr h, out IconInfo i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadCursorFromFile(string path);
  [DllImport("user32.dll")] static extern IntPtr CopyImage(IntPtr h, uint type, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern bool DrawIconEx(IntPtr dc, int x, int y, IntPtr h, int cx, int cy, uint step, IntPtr brush, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleBitmap(IntPtr dc, int w, int h);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [DllImport("gdi32.dll")] static extern int GetObject(IntPtr o, int n, out Bmp b);
  [DllImport("gdi32.dll")] static extern int GetDIBits(IntPtr dc, IntPtr bmp, uint from, uint lines, byte[] bits, byte[] info, uint usage);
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
  static WndProc proc; static IntPtr win; static bool watching, cursorsOn; static volatile bool gone;
  static char shape = 'a'; static int tick; static IVol vol; static float lastVol = -1; static bool lastMute;
  static IntPtr hWait, hBusy, hText;
  // tên trong registry, cùng thứ tự với Ids
  static readonly string[] Names = { "Arrow", "Hand", "IBeam", "Wait", "AppStarting", "Crosshair", "SizeAll", "SizeNS", "SizeWE", "SizeNWSE", "SizeNESW", "No", "Help", "UpArrow" };
  static readonly string dir = Path.Combine(Path.GetTempPath(), "agent-island-cursors");
  /** dấu vân tay của mũi tên đã đặt: khác đi là Windows vừa tự nạp lại bộ gốc */
  static uint worn; static bool fresh;
  /** đã thay ít nhất một hình; khóa gate để lúc thoát không có hình nhỏ nào đặt sau khi đã trả */
  static bool touched; static readonly object gate = new object();
  // con trỏ đang ở gần cửa sổ lớp cao
  static bool above, noBand; static int away;

  static void Say(string s) { try { Console.Out.Write(s + "\n"); Console.Out.Flush(); } catch { Quit(); } }
  static void Restore() { lock (gate) { if (!touched) return; touched = cursorsOn = false; SystemParametersInfo(0x57, 0, IntPtr.Zero, 0); try { Directory.Delete(dir, true); } catch { } } }
  static void Quit() { if (gone) return; gone = true; Restore(); Environment.Exit(0); }

  static void Button(int i, bool d) { if (down[i] == d) return; down[i] = d; Say("LRM"[i] + (d ? "1" : "0")); }
  static void Raw(IntPtr l) {
    uint size = (uint)buf.Length, head = (uint)(8 + 2 * IntPtr.Size);
    uint got = GetRawInputData(l, 0x10000003, buf, ref size, head);
    if (got == uint.MaxValue || got < head + 8 || BitConverter.ToInt32(buf, 0) != 0) return;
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
      char s = (c.flags & 1) == 0 ? 'h' : c.cur == hText ? 't' : (c.cur == hWait || c.cur == hBusy) ? 'w' : 'a';
      if (s != shape) { shape = s; Say("C " + s); }
    }
    Above(c.x, c.y);
    // âm lượng hỏi dày hơn thì tiếng kêu đáp lại mới kịp; đổi giao diện Windows, đổi cỡ con trỏ thì bộ gốc hiện lại: đặt lại
    if (++tick % 2 == 0) Volume();
    if (cursorsOn && tick % 30 == 0 && Print() != worn) Small();
  }
  static void Volume() {
    try {
      if (vol == null || tick % 150 < 2) {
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
  static int pad = 80;
  static bool High(int x, int y) {
    IntPtr h = WindowFromPoint(((long)y << 32) | (uint)x); uint band;
    if (h == IntPtr.Zero) return false;
    return GetWindowBand(GetAncestor(h, 2), out band) && band > 2;
  }
  /** dò cả bốn phía, xa theo cỡ thân: thú cưng đứng cạnh con trỏ cũng bị che */
  static void Above(int x, int y) {
    if (noBand) return;
    bool on;
    try { on = High(x, y) || High(x - pad, y) || High(x + pad, y) || High(x, y - pad) || High(x, y + pad / 2); } catch { noBand = true; return; }
    away = on ? 0 : away + 1;
    if (on != above && (on || away >= 3)) { above = on; Say(on ? "A 1" : "A 0"); }
  }
  static int Int(byte[] b, int o) { return BitConverter.ToInt32(b, o); }
  static int Word(byte[] b, int o) { return BitConverter.ToUInt16(b, o); }
  static void Put(byte[] b, int o, int v) { BitConverter.GetBytes(v).CopyTo(b, o); }
  /** vẽ mũi tên hiện hành ra ô 32 rồi băm: chỉ để biết nó có đổi không */
  static uint Print() {
    IntPtr screen = GetDC(IntPtr.Zero), dc = CreateCompatibleDC(screen), bmp = CreateCompatibleBitmap(screen, 32, 32), old = SelectObject(dc, bmp);
    DrawIconEx(dc, 0, 0, LoadCursor(IntPtr.Zero, (IntPtr)32512), 32, 32, 0, IntPtr.Zero, 3); SelectObject(dc, old);
    byte[] px = Bits(dc, bmp, 32, 32); DeleteObject(bmp); DeleteDC(dc); ReleaseDC(IntPtr.Zero, screen);
    uint n = 17; foreach (byte b in px) n = unchecked(n * 31 + b); return n;
  }
  /** điểm ảnh BGRA, hàng trên trước */
  static byte[] Bits(IntPtr dc, IntPtr bmp, int w, int h) {
    var head = new byte[40 + 1024]; Put(head, 0, 40); Put(head, 4, w); Put(head, 8, -h); head[12] = 1; head[14] = 32;
    var px = new byte[w * h * 4]; GetDIBits(dc, bmp, 0, (uint)h, px, head, 0); return px;
  }
  /** Một ảnh con trỏ thu còn một phần ba quanh điểm bấm, khung giữ nguyên cỡ: Windows phóng nó y như ảnh gốc, điểm bấm không lệch.
   *  Trả về ảnh 32 bit theo kiểu của tệp .cur; w là cạnh khung. */
  static byte[] Third(IntPtr cur, int hx, int hy, out int w, out int h) {
    IconInfo info; if (!GetIconInfo(cur, out info)) throw new Exception("icon");
    IntPtr dc = GetDC(IntPtr.Zero); byte[] mask, color = null; Bmp b;
    try {
      GetObject(info.mask, Marshal.SizeOf(typeof(Bmp)), out b); w = b.w; h = info.color == IntPtr.Zero ? b.h / 2 : b.h;
      mask = Bits(dc, info.mask, b.w, b.h); if (info.color != IntPtr.Zero) color = Bits(dc, info.color, w, h);
    } finally { ReleaseDC(IntPtr.Zero, dc); DeleteObject(info.mask); if (info.color != IntPtr.Zero) DeleteObject(info.color); }
    bool soft = false; if (color != null) for (int i = 3; i < color.Length; i += 4) if (color[i] != 0) { soft = true; break; }
    int n = w * h, row = (w + 31) / 32 * 4; var outp = new byte[40 + n * 4 + row * h]; var flip = new bool[n]; bool flips = false;
    Put(outp, 0, 40); Put(outp, 4, w); Put(outp, 8, h * 2); outp[12] = 1; outp[14] = 32;
    var a = new double[n]; var rgb = new double[n * 3];
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
      int at = y * w + x, inverse = 0;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        int sx = hx + (x - hx) * 3 + i, sy = hy + (y - hy) * 3 + j; if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
        int o = (sy * w + sx) * 4; double k; byte[] from = color; int p = o;
        if (soft) k = color[o + 3] / 255.0;
        else {
          bool clear = mask[o] != 0; if (color == null) { from = mask; p = o + n * 4; }
          if (clear) { if (from[p] + from[p + 1] + from[p + 2] > 0) inverse++; continue; }
          k = 1;
        }
        a[at] += k / 9; for (int c = 0; c < 3; c++) rgb[at * 3 + c] += from[p + c] * k / 9;
      }
      // nét dày một điểm chỉ phủ một phần ba ô: vẫn phải giữ
      if (inverse >= 3) flip[at] = flips = true;
    }
    // Con trỏ đảo màu nền (vạch nhập chữ cổ điển) không đi cùng độ mờ được: cả ảnh dùng mặt nạ
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
      int at = y * w + x, o = 40 + ((h - 1 - y) * w + x) * 4, m = 40 + n * 4 + (h - 1 - y) * row + x / 8; bool solid = flips ? a[at] >= 0.5 : a[at] > 0.002;
      if (!solid || flip[at]) outp[m] |= (byte)(128 >> (x % 8));
      if (flip[at]) { outp[o] = outp[o + 1] = outp[o + 2] = 255; continue; }
      if (!solid) continue;
      for (int c = 0; c < 3; c++) outp[o + c] = (byte)Math.Min(255, Math.Round(rgb[at * 3 + c] / a[at]));
      if (!flips) outp[o + 3] = (byte)Math.Round(a[at] * 255);
    }
    return outp;
  }
  /** ghép các ảnh thành một tệp .cur; hot: điểm bấm x, y của từng ảnh */
  static byte[] Pack(List<byte[]> images, List<int> hot) {
    int n = images.Count, at = 6 + 16 * n; var m = new MemoryStream(); var o = new BinaryWriter(m);
    o.Write((ushort)0); o.Write((ushort)2); o.Write((ushort)n);
    for (int i = 0; i < n; i++) {
      byte side = (byte)Int(images[i], 4), tall = (byte)(Int(images[i], 8) / 2);
      o.Write(side); o.Write(tall); o.Write((ushort)0); o.Write((ushort)hot[i * 2]); o.Write((ushort)hot[i * 2 + 1]); o.Write(images[i].Length); o.Write(at); at += images[i].Length;
    }
    foreach (var d in images) o.Write(d);
    return m.ToArray();
  }
  static int frames;
  static int Big(byte[] b, int o) { return b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]; }
  /** thu nhỏ một tệp .cur (mọi cỡ ảnh bên trong) hoặc .ani (mọi khung hình, giữ nguyên nhịp) */
  static byte[] Shrink(byte[] f, int from, int size) {
    if (size > 12 && Int(f, from) == 0x46464952) {
      var m = new MemoryStream(); var o = new BinaryWriter(m); o.Write(0x46464952); o.Write(0); o.Write(Int(f, from + 8));
      // độ dài ghi trong tệp có khi sai mà Windows vẫn nạp được: khi đó đọc tới hết tệp
      int len = Int(f, from + 4), end = len <= 4 || len > size - 8 ? from + size : from + 8 + len; frames = 0; Chunks(f, from + 12, end, o); if (frames == 0) throw new Exception("ani");
      o.Flush(); byte[] all = m.ToArray(); Put(all, 4, all.Length - 8); return all;
    }
    bool dot = from == 0 || Word(f, from + 2) == 2; int n = Word(f, from + 4); if (n < 1 || n > 64) throw new Exception("cur");
    var images = new List<byte[]>(); var hot = new List<int>();
    for (int i = 0; i < n; i++) {
      int e = from + 6 + 16 * i, len = Int(f, e + 8), at = from + Int(f, e + 12);
      // cỡ ghi ở bảng đầu tệp có khi sai: tin cỡ của chính ảnh
      bool png = Int(f, at) == 0x474E5089; int w = png ? Big(f, at + 16) : Int(f, at + 4), h = png ? Big(f, at + 20) : Math.Abs(Int(f, at + 8)) / 2; if (w < 1 || h < 1 || w > 256 || h > 256) throw new Exception("size");
      int hx = dot ? Word(f, e + 4) : w / 2, hy = dot ? Word(f, e + 6) : h / 2;
      var res = new byte[len + 4]; res[0] = (byte)hx; res[1] = (byte)(hx >> 8); res[2] = (byte)hy; res[3] = (byte)(hy >> 8); Array.Copy(f, at, res, 4, len);
      IntPtr c = CreateIconFromResourceEx(res, (uint)res.Length, false, 0x30000, w, h, 0); if (c == IntPtr.Zero) throw new Exception("image");
      try { images.Add(Third(c, hx, hy, out w, out h)); hot.Add(hx); hot.Add(hy); } finally { DestroyCursor(c); }
    }
    return Pack(images, hot);
  }
  static void Chunks(byte[] f, int at, int end, BinaryWriter o) {
    while (at + 8 <= end) {
      int id = Int(f, at), len = Int(f, at + 4), body = at + 8; if (len < 0 || body + len > end) throw new Exception("ani"); byte[] d;
      if (id == 0x5453494C && len >= 4 && Int(f, body) == 0x6D617266) { var m = new MemoryStream(); var q = new BinaryWriter(m); q.Write(0x6D617266); Chunks(f, body + 4, body + len, q); q.Flush(); d = m.ToArray(); }
      else if (id == 0x6E6F6369) { d = Shrink(f, body, len); frames++; }
      else { d = new byte[len]; Array.Copy(f, body, d, 0, len); }
      o.Write(id); o.Write(d.Length); o.Write(d); if ((d.Length & 1) != 0) o.Write((byte)0);
      at = body + len + (len & 1);
    }
  }
  /** con trỏ có sẵn trong Windows (registry để trống): lấy ở vài cỡ thường gặp, từ bộ đang dùng nên phải nạp lại bộ gốc trước */
  static byte[] Builtin(uint id) {
    if (!fresh) { fresh = true; SystemParametersInfo(0x57, 0, IntPtr.Zero, 0); }
    var images = new List<byte[]>(); var hot = new List<int>();
    foreach (int n in new[] { 32, 48, 64, 96, 128 }) {
      IntPtr c = CopyImage(LoadCursor(IntPtr.Zero, (IntPtr)id), 2, n, n, 0x4000); if (c == IntPtr.Zero) continue;
      try { IconInfo i; if (!GetIconInfo(c, out i)) continue; DeleteObject(i.mask); if (i.color != IntPtr.Zero) DeleteObject(i.color); int w, h; images.Add(Third(c, i.hx, i.hy, out w, out h)); hot.Add(i.hx); hot.Add(i.hy); } finally { DestroyCursor(c); }
    }
    if (images.Count == 0) throw new Exception("builtin"); return Pack(images, hot);
  }
  static readonly Dictionary<string, byte[]> kept = new Dictionary<string, byte[]>();
  static byte[] Make(int i) {
    try { var path = Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Control Panel\Cursors", Names[i], "") as string; if (!string.IsNullOrEmpty(path) && File.Exists(path)) {
      // đặt lại sau khi mở khóa, đổi màn hình: tệp không đổi thì khỏi tính lại
      string key = path + File.GetLastWriteTimeUtc(path).Ticks; byte[] f; if (kept.TryGetValue(key, out f)) return f;
      f = File.ReadAllBytes(path); return kept[key] = Shrink(f, 0, f.Length);
    } } catch { }
    try { return Builtin(Ids[i]); } catch { return null; }
  }
  static bool Wear(int i, byte[] made) {
    if (made == null) return false;
    lock (gate) try {
      if (gone) return false;
      string to = Path.Combine(dir, Names[i] + (Int(made, 0) == 0x46464952 ? ".ani" : ".cur")); File.WriteAllBytes(to, made);
      IntPtr h = LoadCursorFromFile(to); if (h == IntPtr.Zero) return false;
      if (SetSystemCursor(h, Ids[i])) return true; DestroyCursor(h);
    } catch { }
    return false;
  }
  static void Small() {
    if (cursorsOn && Print() == worn) { Say("K 1"); return; }
    // hỏng một hai hình thì các hình khác vẫn đổi; hỏng hết thì thôi, đợi lần đặt lại sau chứ không thử mỗi giây
    // con trỏ nhỏ có thể còn sót từ lần chạy trước: từ đây mà thoát thì luôn trả
    lock (gate) { if (gone) return; touched = true; }
    int ok = 0; fresh = false; try { Directory.CreateDirectory(dir); } catch { }
    var made = new byte[Ids.Length][]; for (int i = 0; i < Ids.Length; i++) made[i] = Make(i);
    // lấy dấu ngay sau mũi tên: Windows nạp lại bộ gốc trong lúc đang đặt nốt thì vẫn nhận ra mà đặt lại
    for (int i = 0; i < Ids.Length; i++) { if (Wear(i, made[i])) ok++; if (i == 0) worn = Print(); }
    if (gone) return;
    if (ok > 0) { cursorsOn = true; Say("K 1"); } else { cursorsOn = false; Say("E 9"); }
  }
  static void Command(string c) {
    if (c == "watch 1") Watch(true);
    else if (c == "watch 0") Watch(false);
    else if (c == "cur 0") { touched = true; Restore(); Say("K 0"); }
    else if (c.StartsWith("pad ")) { int n; if (int.TryParse(c.Substring(4), out n)) pad = Math.Max(80, Math.Min(200, n)); }
    else if (c == "cur 1") Small();
  }
  static IntPtr OnMsg(IntPtr h, uint m, IntPtr w, IntPtr l) {
    if (m == 0xFF) Raw(l);
    else if (m == 0x113) Poll();
    else if (m == 0x8001) {
      // nhiều lệnh con trỏ dồn lại thì chỉ làm lệnh cuối: mỗi lần đặt mất vài trăm ms, lúc đó không nghe được cú bấm
      string c, cur = null; while (cmds.TryDequeue(out c)) { if (c.StartsWith("cur ")) { cur = c; continue; } try { Command(c); } catch { } }
      if (cur != null) try { Command(cur); } catch { }
      return IntPtr.Zero;
    }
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

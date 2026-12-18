/**
 * Script PowerShell của worker Điều khiển nhanh (Agent E). Chạy thường trú qua spawnPs (modules/ps.ts), nhận một
 * yêu cầu JSON mỗi dòng (xem worker.ts). Phần C# (Add-Type, biên dịch một lần khi khởi động):
 *  - Core Audio COM: IMMDeviceEnumerator, IAudioEndpointVolume (âm lượng tổng/tắt tiếng), IAudioSessionManager2 →
 *    ISimpleAudioVolume (nếu phiên hỗ trợ) hoặc IChannelAudioVolume (dự phòng, không có tắt tiếng), IPolicyConfig
 *    (giao diện không công khai mà Windows dùng để đổi thiết bị mặc định).
 *  - wlanapi.dll: WlanEnumInterfaces / WlanGetAvailableNetworkList / WlanScan / WlanConnect (chỉ hồ sơ đã lưu) / WlanDisconnect.
 *    Đọc cấu trúc bằng offset (WLAN_AVAILABLE_NETWORK = 628 byte, WLAN_INTERFACE_INFO = 532 byte; wlanapi.h).
 * Phần PowerShell: WinRT Windows.Devices.Radios.Radio (đọc/bật/tắt Wi-Fi + Bluetooth) và DeviceInformation
 * (thiết bị Bluetooth đã ghép + pin DEVPKEY_Bluetooth_Battery). Không ghi log tên thiết bị/SSID.
 * UX-B (ux-ctl) thêm: Mobile Hotspot (WinRT NetworkOperatorTetheringManager), Chế độ máy bay (mọi Radio WinRT), độ sáng
 * màn hình laptop (WMI root/wmi), tắt tiếng micro (Core Audio, thiết bị ghi) và Chụp/Quay màn hình bằng Snipping Tool
 * (mở lớp phủ qua giao thức ms-screenclip:, chuyển chế độ quay bằng UI Automation, phát hiện phiên bằng lớp cửa sổ).
 *
 * Tham khảo cách tiếp cận (không chép mã): quiera-island src-tauri/src/platform/windows/{controls,bluetooth}.rs (GPL-3.0).
 * File này được sinh từ nguyên mẫu đã chạy thật trên Windows 11; KHÔNG dùng dấu backtick trong nội dung (template literal).
 */
export const CONTROLS_PS = String.raw`$cs = @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Diagnostics;
namespace AgentIsland {
[StructLayout(LayoutKind.Sequential)] public struct PKEY { public Guid fmtid; public int pid; public PKEY(Guid g, int p) { fmtid = g; pid = p; } }
[StructLayout(LayoutKind.Sequential)] public struct PROPVAR { public ushort vt; public ushort r1, r2, r3; public IntPtr p; public IntPtr p2; }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection c); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice d); }
[Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IMMDevice d); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore s); [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id); [PreserveSig] int GetState(out int st); }
[Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetAt(int i, out PKEY k); [PreserveSig] int GetValue(ref PKEY k, out PROPVAR v); }
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  [PreserveSig] int RegisterControlChangeNotify(IntPtr n); [PreserveSig] int UnregisterControlChangeNotify(IntPtr n); [PreserveSig] int GetChannelCount(out int n);
  [PreserveSig] int SetMasterVolumeLevel(float db, ref Guid ctx); [PreserveSig] int SetMasterVolumeLevelScalar(float v, ref Guid ctx);
  [PreserveSig] int GetMasterVolumeLevel(out float db); [PreserveSig] int GetMasterVolumeLevelScalar(out float v);
  [PreserveSig] int SetChannelVolumeLevel(int ch, float db, ref Guid ctx); [PreserveSig] int SetChannelVolumeLevelScalar(int ch, float v, ref Guid ctx);
  [PreserveSig] int GetChannelVolumeLevel(int ch, out float db); [PreserveSig] int GetChannelVolumeLevelScalar(int ch, out float v);
  [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx); [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 { [PreserveSig] int GetAudioSessionControl(IntPtr g, int f, out IntPtr c); [PreserveSig] int GetSimpleAudioVolume(IntPtr g, int f, out IntPtr v); [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e); }
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, out IAudioSessionControl2 s); }
[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
  [PreserveSig] int GetState(out int st); [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string n); [PreserveSig] int SetDisplayName(string n, ref Guid ctx);
  [PreserveSig] int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string p); [PreserveSig] int SetIconPath(string p, ref Guid ctx);
  [PreserveSig] int GetGroupingParam(out Guid g); [PreserveSig] int SetGroupingParam(ref Guid g, ref Guid ctx);
  [PreserveSig] int RegisterAudioSessionNotification(IntPtr n); [PreserveSig] int UnregisterAudioSessionNotification(IntPtr n);
  [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s); [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
  [PreserveSig] int GetProcessId(out int pid); [PreserveSig] int IsSystemSoundsSession(); }
[Guid("87CE5498-68D6-44E5-9215-6F0B9C2B2C4C"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume { [PreserveSig] int SetMasterVolume(float v, ref Guid ctx); [PreserveSig] int GetMasterVolume(out float v); [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx); [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }
[Guid("1C158861-B533-4B30-B1CF-E853E51C59B8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IChannelAudioVolume { [PreserveSig] int GetChannelCount(out int n); [PreserveSig] int SetChannelVolume(int i, float v, ref Guid ctx); [PreserveSig] int GetChannelVolume(int i, out float v); }
[Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPolicyConfig {
  [PreserveSig] int GetMixFormat(string d, IntPtr f); [PreserveSig] int GetDeviceFormat(string d, int b, IntPtr f); [PreserveSig] int ResetDeviceFormat(string d);
  [PreserveSig] int SetDeviceFormat(string d, IntPtr a, IntPtr b); [PreserveSig] int GetProcessingPeriod(string d, int b, IntPtr a, IntPtr c); [PreserveSig] int SetProcessingPeriod(string d, IntPtr p);
  [PreserveSig] int GetShareMode(string d, IntPtr m); [PreserveSig] int SetShareMode(string d, IntPtr m); [PreserveSig] int GetPropertyValue(string d, int s, IntPtr k, IntPtr v);
  [PreserveSig] int SetPropertyValue(string d, int s, IntPtr k, IntPtr v); [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string d, int role); [PreserveSig] int SetEndpointVisibility(string d, int v); }

public class OutputInfo { public string id; public string name; public string desc; public bool isDefault; }
public class AppInfo { public string key; public string name; public int pid; public int level; public bool muted; public bool canMute; public bool active; }
public class MasterInfo { public int level; public bool muted; }
public class NetInfo { public string ssid; public string profile; public int signal; public bool secured; public bool connected; public bool saved; }
public class WlanIfInfo { public string id; public string desc; public int state; }

public static class Audio {
  static Guid CTX = Guid.Empty;
  static readonly Guid IID_EPV = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
  static readonly Guid IID_ASM2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
  static readonly PKEY FRIENDLY = new PKEY(new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), 14);
  static readonly PKEY DESC = new PKEY(new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), 2);
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PROPVAR v);
  static IMMDeviceEnumerator Enum() { return (IMMDeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"))); }
  static void Ck(int hr) { if (hr != 0) Marshal.ThrowExceptionForHR(hr); }
  static string Prop(IPropertyStore s, PKEY k) { PROPVAR v; if (s.GetValue(ref k, out v) != 0) return ""; try { return v.vt == 31 ? Marshal.PtrToStringUni(v.p) : ""; } finally { PropVariantClear(ref v); } }
  static IMMDevice Default() { IMMDevice d; return Enum().GetDefaultAudioEndpoint(0, 1, out d) == 0 ? d : null; }
  static IAudioEndpointVolume Epv(IMMDevice d) { object o; Guid g = IID_EPV; Ck(d.Activate(ref g, 23, IntPtr.Zero, out o)); return (IAudioEndpointVolume)o; }
  public static List<OutputInfo> Outputs() {
    var r = new List<OutputInfo>(); var e = Enum(); IMMDeviceCollection c; Ck(e.EnumAudioEndpoints(0, 1, out c));
    string def = null; var dd = Default(); if (dd != null) dd.GetId(out def);
    int n; c.GetCount(out n);
    for (int i = 0; i < n; i++) { IMMDevice d; if (c.Item(i, out d) != 0) continue; string id; d.GetId(out id); IPropertyStore s; if (d.OpenPropertyStore(0, out s) != 0) continue;
      r.Add(new OutputInfo { id = id, name = Prop(s, FRIENDLY), desc = Prop(s, DESC), isDefault = id == def }); }
    return r;
  }
  public static MasterInfo Master() { var d = Default(); if (d == null) return null; var v = Epv(d); float f; bool m; Ck(v.GetMasterVolumeLevelScalar(out f)); Ck(v.GetMute(out m)); return new MasterInfo { level = (int)Math.Round(f * 100), muted = m }; }
  public static void SetVolume(int level) { var d = Default(); if (d == null) throw new Exception("no-output"); Ck(Epv(d).SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, level)) / 100f, ref CTX)); }
  public static void SetMute(bool m) { var d = Default(); if (d == null) throw new Exception("no-output"); Ck(Epv(d).SetMute(m, ref CTX)); }
  public static void SetOutput(string id) { var t = Type.GetTypeFromCLSID(new Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")); var p = (IPolicyConfig)Activator.CreateInstance(t); for (int role = 0; role < 3; role++) Ck(p.SetDefaultEndpoint(id, role)); }
  // Tên tiến trình theo PID, lưu đệm (đọc FileDescription của exe mỗi giây là thừa). Xoá khi quá lớn.
  static readonly Dictionary<int, string[]> names = new Dictionary<int, string[]>();
  static string[] Name(int pid) {
    string[] v; if (names.TryGetValue(pid, out v)) return v;
    try { using (var p = Process.GetProcessById(pid)) { string key = p.ProcessName.ToLowerInvariant(), name = "";
      try { name = p.MainModule.FileVersionInfo.FileDescription; } catch { }
      if (string.IsNullOrEmpty(name)) name = p.ProcessName;
      if (names.Count > 256) names.Clear(); v = new[] { key, name }; names[pid] = v; return v; } }
    catch { return null; }
  }
  static List<KeyValuePair<AppInfo, object>> Sessions() {
    var r = new List<KeyValuePair<AppInfo, object>>(); var d = Default(); if (d == null) return r;
    object o; Guid g = IID_ASM2; Ck(d.Activate(ref g, 23, IntPtr.Zero, out o)); var m = (IAudioSessionManager2)o;
    IAudioSessionEnumerator e; Ck(m.GetSessionEnumerator(out e)); int n; e.GetCount(out n);
    for (int i = 0; i < n; i++) { IAudioSessionControl2 s; if (e.GetSession(i, out s) != 0) continue;
      int st; s.GetState(out st); if (st == 2) continue; // expired
      int pid; s.GetProcessId(out pid); bool sys = s.IsSystemSoundsSession() == 0;
      string key, name;
      if (sys) { key = "system"; name = ""; }
      else { string[] kn = Name(pid); if (kn == null) continue; key = kn[0]; name = kn[1]; }
      var info = new AppInfo { key = key, name = name, pid = pid, active = st == 1 };
      var sv = s as ISimpleAudioVolume;
      if (sv != null) { float f; bool mu; sv.GetMasterVolume(out f); sv.GetMute(out mu); info.level = (int)Math.Round(f * 100); info.muted = mu; info.canMute = true; r.Add(new KeyValuePair<AppInfo, object>(info, sv)); continue; }
      var ch = s as IChannelAudioVolume; if (ch == null) continue;
      int cn; if (ch.GetChannelCount(out cn) != 0 || cn <= 0) continue; float mx = 0; for (int k = 0; k < cn; k++) { float cv; if (ch.GetChannelVolume(k, out cv) == 0 && cv > mx) mx = cv; }
      info.level = (int)Math.Round(mx * 100); r.Add(new KeyValuePair<AppInfo, object>(info, ch)); }
    return r;
  }
  public static List<AppInfo> Apps() { var r = new List<AppInfo>(); foreach (var kv in Sessions()) r.Add(kv.Key); return r; }
  public static int SetApp(string key, int level, int mute) { int n = 0; float lv = Math.Max(0, Math.Min(100, level)) / 100f;
    foreach (var kv in Sessions()) { if (kv.Key.key != key) continue; var sv = kv.Value as ISimpleAudioVolume;
      if (sv != null) { if (level >= 0) Ck(sv.SetMasterVolume(lv, ref CTX)); if (mute >= 0) Ck(sv.SetMute(mute == 1, ref CTX)); n++; continue; }
      if (mute >= 0) throw new Exception("mute-unsupported");
      var ch = (IChannelAudioVolume)kv.Value; int cn; Ck(ch.GetChannelCount(out cn)); for (int k = 0; k < cn; k++) Ck(ch.SetChannelVolume(k, lv, ref CTX)); n++; }
    return n; }
}

public static class Mic {
  static IMMDevice DefaultCapture() { IMMDevice d; return Enum2().GetDefaultAudioEndpoint(1, 1, out d) == 0 ? d : null; }
  static IMMDeviceEnumerator Enum2() { return (IMMDeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"))); }
  static IAudioEndpointVolume Epv(IMMDevice d) { object o; Guid g = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A"); int hr = d.Activate(ref g, 23, IntPtr.Zero, out o); if (hr != 0) Marshal.ThrowExceptionForHR(hr); return (IAudioEndpointVolume)o; }
  /** -1: không có micro; 0: đang bật; 1: đang tắt tiếng. */
  public static int State() { var d = DefaultCapture(); if (d == null) return -1; bool m; int hr = Epv(d).GetMute(out m); if (hr != 0) return -1; return m ? 1 : 0; }
  public static void SetMute(bool m) { var d = DefaultCapture(); if (d == null) throw new Exception("no-mic"); Guid ctx = Guid.Empty; int hr = Epv(d).SetMute(m, ref ctx); if (hr != 0) Marshal.ThrowExceptionForHR(hr); }
}

public static class Snip {
  public delegate bool EnumCb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumCb cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  /** Cửa sổ đang hiện có lớp cls (và thuộc tiến trình pid nếu pid > 0); trả handle hoặc 0. */
  public static long Find(string cls, int pid) {
    long found = 0;
    EnumWindows((h, l) => { if (!IsWindowVisible(h)) return true; var sb = new System.Text.StringBuilder(128); GetClassName(h, sb, 128); if (sb.ToString() != cls) return true;
      int p; GetWindowThreadProcessId(h, out p); if (pid > 0 && p != pid) return true; found = h.ToInt64(); return false; }, IntPtr.Zero);
    return found;
  }
  public static int PidOf(long h) { int p; GetWindowThreadProcessId(new IntPtr(h), out p); return p; }
  /** Lớp phủ chụp (SnipOverlayRootWindow) hoặc thanh đang quay (RecordingAreaIndicatorWindow) của Snipping Tool đang hiện. */
  public static bool Active() { return Find("SnipOverlayRootWindow", 0) != 0 || Find("RecordingAreaIndicatorWindow", 0) != 0; }
  public static void Close(long h) { PostMessage(new IntPtr(h), 0x10, IntPtr.Zero, IntPtr.Zero); }
  /** Chuỗi UTF-16 có nằm trong tệp không (dò khả năng quay của SnippingTool.exe mà không cần biết số phiên bản). */
  public static bool FileHas(string path, string text) {
    byte[] h = System.IO.File.ReadAllBytes(path); byte[] n = System.Text.Encoding.Unicode.GetBytes(text);
    for (int i = 0; i + n.Length <= h.Length; i++) { if (h[i] != n[0]) continue; int j = 1; while (j < n.Length && h[i + j] == n[j]) j++; if (j == n.Length) return true; }
    return false;
  }
}

public static class Wlan {
  [DllImport("wlanapi.dll")] static extern int WlanOpenHandle(int ver, IntPtr r, out int neg, out IntPtr h);
  [DllImport("wlanapi.dll")] static extern int WlanCloseHandle(IntPtr h, IntPtr r);
  [DllImport("wlanapi.dll")] static extern int WlanEnumInterfaces(IntPtr h, IntPtr r, out IntPtr list);
  [DllImport("wlanapi.dll")] static extern int WlanGetAvailableNetworkList(IntPtr h, ref Guid g, int flags, IntPtr r, out IntPtr list);
  [DllImport("wlanapi.dll")] static extern int WlanScan(IntPtr h, ref Guid g, IntPtr ssid, IntPtr ie, IntPtr r);
  [DllImport("wlanapi.dll")] static extern int WlanDisconnect(IntPtr h, ref Guid g, IntPtr r);
  [DllImport("wlanapi.dll")] static extern int WlanConnect(IntPtr h, ref Guid g, ref ConnParams p, IntPtr r);
  [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr p);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct ConnParams { public int mode; [MarshalAs(UnmanagedType.LPWStr)] public string profile; public IntPtr ssid; public IntPtr bssids; public int bssType; public int flags; }
  static IntPtr Open() { int neg; IntPtr h; int e = WlanOpenHandle(2, IntPtr.Zero, out neg, out h); if (e != 0) throw new System.ComponentModel.Win32Exception(e); return h; }
  public static List<WlanIfInfo> Interfaces() {
    var r = new List<WlanIfInfo>(); IntPtr h = Open();
    try { IntPtr l; int e = WlanEnumInterfaces(h, IntPtr.Zero, out l); if (e != 0) throw new System.ComponentModel.Win32Exception(e);
      try { int n = Marshal.ReadInt32(l); for (int i = 0; i < n; i++) { IntPtr it = new IntPtr(l.ToInt64() + 8 + i * 532);
        byte[] gb = new byte[16]; Marshal.Copy(it, gb, 0, 16);
        r.Add(new WlanIfInfo { id = new Guid(gb).ToString(), desc = Marshal.PtrToStringUni(new IntPtr(it.ToInt64() + 16)), state = Marshal.ReadInt32(it, 528) }); } }
      finally { WlanFreeMemory(l); } }
    finally { WlanCloseHandle(h, IntPtr.Zero); }
    return r;
  }
  public static List<NetInfo> Networks(string ifId, bool scan) {
    var r = new List<NetInfo>(); IntPtr h = Open(); Guid g = new Guid(ifId);
    try { if (scan) WlanScan(h, ref g, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
      IntPtr l; int e = WlanGetAvailableNetworkList(h, ref g, 0, IntPtr.Zero, out l); if (e != 0) throw new System.ComponentModel.Win32Exception(e);
      try { int n = Marshal.ReadInt32(l); for (int i = 0; i < n; i++) { long b = l.ToInt64() + 8 + (long)i * 628; IntPtr it = new IntPtr(b);
        int len = Math.Min(32, Marshal.ReadInt32(it, 512)); byte[] s = new byte[len]; Marshal.Copy(new IntPtr(b + 516), s, 0, len);
        int flags = Marshal.ReadInt32(it, 620);
        r.Add(new NetInfo { ssid = System.Text.Encoding.UTF8.GetString(s), profile = Marshal.PtrToStringUni(it), signal = Marshal.ReadInt32(it, 604), secured = Marshal.ReadInt32(it, 608) != 0, connected = (flags & 1) != 0, saved = (flags & 2) != 0 }); } }
      finally { WlanFreeMemory(l); } }
    finally { WlanCloseHandle(h, IntPtr.Zero); }
    return r;
  }
  public static void Connect(string ifId, string profile) { IntPtr h = Open(); Guid g = new Guid(ifId); try { var p = new ConnParams { mode = 0, profile = profile, bssType = 1 }; int e = WlanConnect(h, ref g, ref p, IntPtr.Zero); if (e != 0) throw new System.ComponentModel.Win32Exception(e); } finally { WlanCloseHandle(h, IntPtr.Zero); } }
  public static void Disconnect(string ifId) { IntPtr h = Open(); Guid g = new Guid(ifId); try { int e = WlanDisconnect(h, ref g, IntPtr.Zero); if (e != 0) throw new System.ComponentModel.Win32Exception(e); } finally { WlanCloseHandle(h, IntPtr.Zero); } }
}
}
'@
Add-Type -TypeDefinition $cs
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $utf8
[Console]::InputEncoding = $utf8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskOp = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*' -and $_.GetParameters()[0].ParameterType.Name -notlike '*Progress*' } | Select-Object -First 1
function Await($op, [Type]$type, [int]$ms = 6000) {
  $task = $asTaskOp.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait($ms)) { throw 'timeout' }
  return $task.Result
}
[void][Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
[void][Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
[void][Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
[void][Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]
[void][Windows.Management.Deployment.PackageManager, Windows.Management.Deployment, ContentType = WindowsRuntime]
$RadioList = [System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]
$DevList = [Windows.Devices.Enumeration.DeviceInformationCollection]
$BT_PROTOCOL = '{e0cbf06c-cd8b-4647-bb8a-263b43f0f974}'
$K_BATTERY = '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2'
$K_CONNECTED = '{83DA6326-97A6-4088-9453-A1923F573B29} 15'

function Get-Radio([string]$kind) {
  $all = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) $RadioList
  foreach ($r in $all) { if ($r.Kind.ToString() -eq $kind) { return $r } }
  return $null
}
function Read-Props($dev) { $h = @{}; foreach ($p in $dev.Properties) { $h[$p.Key] = $p.Value }; return $h }
function Find-Devices([string]$aqs, [string[]]$keys, $kind) {
  $list = New-Object 'System.Collections.Generic.List[string]'
  foreach ($k in $keys) { $list.Add($k) }
  return Await ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($aqs, $list, $kind)) $DevList
}

function Op-Audio {
  $out = @{ master = $null; outputs = @(); apps = @(); appsError = $null; mic = $null }
  $out.master = [AgentIsland.Audio]::Master()
  try { $ms = [AgentIsland.Mic]::State(); if ($ms -ge 0) { $out.mic = @{ muted = ($ms -eq 1) } } } catch { }
  $out.outputs = @([AgentIsland.Audio]::Outputs())
  try { $out.apps = @([AgentIsland.Audio]::Apps()) } catch { $out.appsError = $_.Exception.Message }
  return $out
}
function Op-Wifi($scan) {
  $out = @{ radio = $null; interfaces = @(); networks = @(); networksError = $null }
  try { $r = Get-Radio 'WiFi'; if ($r) { $out.radio = $r.State.ToString() } } catch { }
  $ifs = @([AgentIsland.Wlan]::Interfaces())
  $out.interfaces = $ifs
  if ($ifs.Count -gt 0) {
    try { $out.networks = @([AgentIsland.Wlan]::Networks($ifs[0].id, [bool]$scan)) }
    catch { $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }; $out.networksError = if ($e -is [System.ComponentModel.Win32Exception]) { 'win32:' + $e.NativeErrorCode } else { $e.Message } }
  }
  return $out
}
function Op-Bluetooth {
  $out = @{ radio = $null; devices = @(); batteries = @() }
  $r = Get-Radio 'Bluetooth'
  if (-not $r) { return $out }
  $out.radio = $r.State.ToString()
  # Bộ lọc y hệt BluetoothDevice.GetDeviceSelectorFromPairingState(true). AQS tự viết thiếu DevObjectType làm FindAllAsync treo trên Windows 11 build 26300.
  $aqs = 'System.Devices.DevObjectType:=5 AND System.Devices.Aep.ProtocolId:="{E0CBF06C-CD8B-4647-BB8A-263B43F0F974}" AND (System.Devices.Aep.IsPaired:=System.StructuredQueryType.Boolean#True OR System.Devices.Aep.Bluetooth.IssueInquiry:=System.StructuredQueryType.Boolean#False)'
  $devs = Find-Devices $aqs @('System.Devices.Aep.IsConnected', 'System.Devices.Aep.ContainerId', 'System.Devices.Aep.Category') ([Windows.Devices.Enumeration.DeviceInformationKind]::AssociationEndpoint)
  $out.devices = @(foreach ($d in $devs) { $p = Read-Props $d; @{ name = $d.Name; connected = $p['System.Devices.Aep.IsConnected']; container = [string]$p['System.Devices.Aep.ContainerId']; category = [string]$p['System.Devices.Aep.Category'] } })
  try {
    $nodes = Find-Devices ('System.Devices.ClassGuid:="' + $BT_PROTOCOL + '"') @($K_BATTERY, $K_CONNECTED, 'System.Devices.ContainerId') ([Windows.Devices.Enumeration.DeviceInformationKind]::Device)
    $out.batteries = @(foreach ($n in $nodes) { $p = Read-Props $n; if ($null -ne $p[$K_BATTERY]) { @{ container = [string]$p['System.Devices.ContainerId']; battery = $p[$K_BATTERY]; connected = $p[$K_CONNECTED] } } })
  } catch { }
  return $out
}
function Op-SetRadio([string]$kind, [bool]$on) {
  $access = Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
  if ($access.ToString() -ne 'Allowed') { throw ('access:' + $access) }
  $r = Get-Radio $kind
  if (-not $r) { throw 'no-radio' }
  $target = if ($on) { [Windows.Devices.Radios.RadioState]::On } else { [Windows.Devices.Radios.RadioState]::Off }
  $res = Await ($r.SetStateAsync($target)) ([Windows.Devices.Radios.RadioAccessStatus]) 10000
  if ($res.ToString() -ne 'Allowed') { throw ('access:' + $res) }
  return $r.State.ToString()
}

# ---- Mobile Hotspot (WinRT NetworkOperatorTetheringManager, không cần quyền quản trị) ----
function Get-Tether {
  $p = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
  if (-not $p) { return $null }
  return @{ profile = $p; mgr = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($p) }
}
function Op-Hotspot {
  $t = Get-Tether
  if (-not $t) { return @{ noProfile = $true } }
  $cap = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::GetTetheringCapabilityFromConnectionProfile($t.profile).ToString()
  $m = $t.mgr
  return @{ capability = $cap; state = $m.TetheringOperationalState.ToString(); clients = [int]$m.ClientCount; max = [int]$m.MaxClientCount }
}
function Op-SetHotspot([bool]$on) {
  $t = Get-Tether
  if (-not $t) { throw 'hotspot:NoInternet' }
  $cap = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::GetTetheringCapabilityFromConnectionProfile($t.profile).ToString()
  if ($cap -ne 'Enabled') { throw ('hotspot:' + $cap) }
  $m = $t.mgr
  $state = $m.TetheringOperationalState.ToString()
  if ($state -eq 'InTransition') { throw 'hotspot:OperationInProgress' }
  if (($on -and $state -eq 'On') -or ((-not $on) -and $state -eq 'Off')) { return $state }
  $op = if ($on) { $m.StartTetheringAsync() } else { $m.StopTetheringAsync() }
  $res = Await $op ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]) 25000
  if ($res.Status.ToString() -ne 'Success') { throw ('hotspot:' + $res.Status) }
  return $m.TetheringOperationalState.ToString()
}

# ---- Chế độ máy bay: tắt/bật mọi Radio WinRT (Wi-Fi, Bluetooth, di động…). Nhớ bộ phát nào đang bật để trả lại đúng ----
$script:apWasOn = @()
function Op-Airplane {
  $all = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) $RadioList
  return @{ radios = @(foreach ($r in $all) { @{ kind = $r.Kind.ToString(); state = $r.State.ToString() } }) }
}
function Op-SetAirplane([bool]$on, $only) {
  $access = Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
  if ($access.ToString() -ne 'Allowed') { throw ('access:' + $access) }
  $all = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) $RadioList
  $fail = $null
  if ($on) { $script:apWasOn = @(foreach ($r in $all) { if ($r.State.ToString() -eq 'On' -and (-not $only -or (@($only) -contains $r.Kind.ToString()))) { $r.Kind.ToString() } }) }
  foreach ($r in $all) {
    $k = $r.Kind.ToString(); $st = $r.State.ToString()
    if ($only -and (@($only) -notcontains $k)) { continue } # chỉ để kiểm thử an toàn trên một loại bộ phát; app không gửi kinds
    if ($on) { if ($st -ne 'On') { continue }; $target = [Windows.Devices.Radios.RadioState]::Off }
    else {
      if ($st -ne 'Off') { continue }
      # Không biết bộ phát nào bật trước đó (ứng dụng khởi động lại giữa chừng): chỉ trả lại Wi-Fi, Bluetooth và di động.
      $want = if ($script:apWasOn.Count -gt 0) { $script:apWasOn -contains $k } else { @('WiFi', 'Bluetooth', 'MobileBroadband') -contains $k }
      if (-not $want) { continue }
      $target = [Windows.Devices.Radios.RadioState]::On
    }
    try {
      $res = Await ($r.SetStateAsync($target)) ([Windows.Devices.Radios.RadioAccessStatus]) 10000
      if ($res.ToString() -ne 'Allowed' -and -not $fail) { $fail = 'access:' + $res }
    } catch { if (-not $fail) { $fail = [string]$_.Exception.Message } }
  }
  if (-not $on) { $script:apWasOn = @() }
  if ($fail) { throw $fail }
  return $true
}

# ---- Độ sáng màn hình trong (WMI root/wmi; chỉ laptop) ----
function Get-BrightnessInst($cls) { return @(Get-CimInstance -Namespace root/wmi -ClassName $cls -ErrorAction Stop) | Where-Object { $_.Active } | Select-Object -First 1 }
function Op-Display {
  try { $b = Get-BrightnessInst 'WmiMonitorBrightness' } catch { return @{ supported = $false } }
  if (-not $b) { return @{ supported = $false } }
  return @{ supported = $true; current = [int]$b.CurrentBrightness; levels = @($b.Level | Sort-Object -Unique | ForEach-Object { [int]$_ }) }
}
function Op-SetBrightness([int]$level) {
  $m = Get-BrightnessInst 'WmiMonitorBrightnessMethods'
  if (-not $m) { throw 'no-display' }
  $lv = [Math]::Max(0, [Math]::Min(100, $level))
  [void](Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte]$lv } -ErrorAction Stop)
  return $true
}

# ---- Chụp / quay màn hình bằng Snipping Tool ----
function Op-CaptureCaps {
  $shot = Test-Path 'Registry::HKEY_CLASSES_ROOT\ms-screenclip'
  $record = $false
  try {
    $pm = New-Object Windows.Management.Deployment.PackageManager
    $pkg = $pm.FindPackagesForUser('', 'Microsoft.ScreenSketch_8wekyb3d8bbwe') | Select-Object -First 1
    if ($pkg) {
      $exe = Join-Path $pkg.InstalledLocation.Path 'SnippingTool\SnippingTool.exe'
      if (Test-Path $exe) { $record = [AgentIsland.Snip]::FileHas($exe, 'RecordingAreaIndicatorWindow') }
    }
  } catch { }
  return @{ shot = $shot; record = $record }
}
function Op-CaptureActive { return [AgentIsland.Snip]::Active() }
function Op-Capture([bool]$record) {
  $ov = [AgentIsland.Snip]::Find('SnipOverlayRootWindow', 0)
  if (-not $ov) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo 'ms-screenclip:'
    $psi.UseShellExecute = $true
    [void][System.Diagnostics.Process]::Start($psi)
    $sw = [Diagnostics.Stopwatch]::StartNew()
    while (-not $ov -and $sw.ElapsedMilliseconds -lt 8000) { Start-Sleep -Milliseconds 80; $ov = [AgentIsland.Snip]::Find('SnipOverlayRootWindow', 0) }
    if (-not $ov) { throw 'capture-timeout' }
  }
  $pid2 = [AgentIsland.Snip]::PidOf($ov)
  # Snipping Tool nhớ chế độ lần dùng trước: luôn đặt lại đúng chế độ cần (công tắc CaptureModeToggleSwitch: bật = quay phim).
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $toggle = $null
  $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, 'CaptureModeToggleSwitch')
  while (-not $toggle -and $sw.ElapsedMilliseconds -lt 4000) {
    $xw = [AgentIsland.Snip]::Find('XamlWindow', $pid2)
    if ($xw) { $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$xw); $toggle = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond) }
    if (-not $toggle) { Start-Sleep -Milliseconds 100 }
  }
  if (-not $toggle) {
    if (-not $record) { return @{ mode = 'shot'; toggle = $false } } # bản Snipping Tool cũ chỉ chụp ảnh: không có công tắc, đúng chế độ rồi
    [AgentIsland.Snip]::Close($ov)
    throw 'capture-unsupported'
  }
  $tp = $toggle.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
  $isRec = ($tp.Current.ToggleState.ToString() -eq 'On')
  if ($isRec -ne $record) { $tp.Toggle(); Start-Sleep -Milliseconds 150 }
  return @{ mode = $(if ($record) { 'record' } else { 'shot' }); toggle = $true }
}
function First-Interface { $ifs = @([AgentIsland.Wlan]::Interfaces()); if ($ifs.Count -eq 0) { throw 'no-interface' }; return $ifs[0].id }

function Invoke-Op($req) {
  switch ([string]$req.op) {
    'ping' { return 'pong' }
    'audio' { return Op-Audio }
    'wifi' { return Op-Wifi $req.scan }
    'bluetooth' { return Op-Bluetooth }
    'set-radio' { return Op-SetRadio ([string]$req.kind) ([bool]$req.on) }
    'hotspot' { return Op-Hotspot }
    'set-hotspot' { return Op-SetHotspot ([bool]$req.on) }
    'airplane' { return Op-Airplane }
    'set-airplane' { return Op-SetAirplane ([bool]$req.on) $req.kinds }
    'display' { return Op-Display }
    'set-brightness' { return Op-SetBrightness ([int]$req.level) }
    'set-mic-mute' { [AgentIsland.Mic]::SetMute([bool]$req.muted); return $true }
    'capture-caps' { return Op-CaptureCaps }
    'capture-active' { return Op-CaptureActive }
    'capture' { return Op-Capture ([bool]$req.record) }
    'wifi-connect' { [AgentIsland.Wlan]::Connect((First-Interface), [string]$req.profile); return $true }
    'wifi-disconnect' { [AgentIsland.Wlan]::Disconnect((First-Interface)); return $true }
    'set-volume' { [AgentIsland.Audio]::SetVolume([int]$req.level); return $true }
    'set-mute' { [AgentIsland.Audio]::SetMute([bool]$req.muted); return $true }
    'set-output' { [AgentIsland.Audio]::SetOutput([string]$req.id); return $true }
    'set-app' { return [AgentIsland.Audio]::SetApp([string]$req.key, [int]$req.level, [int]$req.mute) }
    default { throw ('unknown-op:' + $req.op) }
  }
}
function Write-Reply($obj) { [Console]::Out.WriteLine((ConvertTo-Json -InputObject $obj -Compress -Depth 6)); [Console]::Out.Flush() }

Write-Reply @{ ready = $true }
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $id = 0
  try {
    $req = ConvertFrom-Json -InputObject $line
    $id = [int]$req.id
    $data = Invoke-Op $req
    Write-Reply @{ id = $id; ok = $true; data = $data }
  } catch {
    $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
    $msg = if ($e -is [System.ComponentModel.Win32Exception]) { 'win32:' + $e.NativeErrorCode } else { [string]$e.Message }
    Write-Reply @{ id = $id; ok = $false; error = $msg }
  }
}
`;

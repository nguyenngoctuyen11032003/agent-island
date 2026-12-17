import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "../paths";

/**
 * Helper âm thanh Windows: MỘT tiến trình PowerShell thường trú, biên dịch C# (Add-Type) gọi Core Audio qua COM interop.
 * File này không import "electron". Chỉ chạy khi service gọi `start()`; stdin đóng là tự thoát.
 *
 * Giao thức (mỗi dòng một lệnh/một JSON):
 *   vào : list | vol:<id>:<0..1> | mute:<id>:<0|1> | meter:<1|0> | device:<id>      ("master" = thiết bị mặc định)
 *   ra  : {"t":"ready"} | {"t":"list",master,apps,devices} | {"t":"peak",master,apps:{id:peak}}
 *         | {"t":"ack",cmd,ok,error?} | {"t":"err",cmd?,msg}
 *
 * Giới hạn đã biết:
 *  - `device:<id>` dùng COM IPolicyConfig (CLSID 870af99c…): API KHÔNG CHÍNH THỨC, không có trong tài liệu của Microsoft
 *    và có thể đổi/biến mất ở bản Windows sau. Chỉ chạy khi helper được tạo với allowSwitch=true; ngược lại bị từ chối.
 *  - Pin Bluetooth đọc bằng SetupAPI từ thuộc tính PnP DEVPKEY_Bluetooth_Battery {104EA319-6EE2-4701-BD47-8DDBF425BBE5},2
 *    của nút BTHENUM/BTHLE cùng ContainerId với thiết bị âm thanh. Không có thuộc tính thì để trống (không bịa số).
 *  - Không mở micro (chỉ liệt kê thiết bị phát/render), không phát âm thanh; chỉ đọc/đặt âm lượng và mute.
 *  - Mã C# phải theo C# 5 (trình biên dịch của .NET Framework trong Add-Type của PowerShell 5.1).
 */
const CSHARP = String.raw`
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace AgentIslandAudio
{
    [StructLayout(LayoutKind.Sequential)] struct PropKey { public Guid fmtid; public uint pid; }
    [StructLayout(LayoutKind.Explicit, Size = 24)] struct PropVariant { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }
    [StructLayout(LayoutKind.Sequential)] struct DevPropKey { public Guid fmtid; public uint pid; }
    [StructLayout(LayoutKind.Sequential)] struct SpDevinfoData { public uint cbSize; public Guid ClassGuid; public uint DevInst; public IntPtr Reserved; }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCom { }
    [ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")] class PolicyConfigClient { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        void EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
        void GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
        void GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
        void RegisterEndpointNotificationCallback(IntPtr client);
        void UnregisterEndpointNotificationCallback(IntPtr client);
    }
    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection { void GetCount(out uint n); void Item(uint i, out IMMDevice d); }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        void Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        void OpenPropertyStore(int access, out IPropertyStore props);
        void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        void GetState(out int state);
    }
    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        void GetCount(out uint c);
        void GetAt(uint i, out PropKey k);
        void GetValue(ref PropKey key, out PropVariant v);
        void SetValue(ref PropKey key, ref PropVariant v);
        void Commit();
    }
    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2
    {
        void GetAudioSessionControl(IntPtr guid, uint flags, out IAudioSessionControl s);
        void GetSimpleAudioVolume(IntPtr guid, uint flags, out ISimpleAudioVolume v);
        void GetSessionEnumerator(out IAudioSessionEnumerator e);
    }
    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator { void GetCount(out int n); void GetSession(int i, out IAudioSessionControl s); }
    [ComImport, Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl
    {
        void GetState(out int state);
        void GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string n);
        void SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string n, ref Guid ctx);
        void GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string p);
        void SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string p, ref Guid ctx);
        void GetGroupingParam(out Guid g);
        void SetGroupingParam(ref Guid g, ref Guid ctx);
        void RegisterAudioSessionNotification(IntPtr n);
        void UnregisterAudioSessionNotification(IntPtr n);
    }
    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2
    {
        void GetState(out int state);
        void GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string n);
        void SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string n, ref Guid ctx);
        void GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string p);
        void SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string p, ref Guid ctx);
        void GetGroupingParam(out Guid g);
        void SetGroupingParam(ref Guid g, ref Guid ctx);
        void RegisterAudioSessionNotification(IntPtr n);
        void UnregisterAudioSessionNotification(IntPtr n);
        void GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        void GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        void GetProcessId(out uint pid);
        [PreserveSig] int IsSystemSoundsSession();
        void SetDuckingPreference([MarshalAs(UnmanagedType.Bool)] bool optOut);
    }
    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISimpleAudioVolume
    {
        void SetMasterVolume(float level, ref Guid ctx);
        void GetMasterVolume(out float level);
        void SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        void GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }
    [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioMeterInformation { void GetPeakValue(out float peak); }
    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume
    {
        void RegisterControlChangeNotify(IntPtr n);
        void UnregisterControlChangeNotify(IntPtr n);
        void GetChannelCount(out uint c);
        void SetMasterVolumeLevel(float db, ref Guid ctx);
        void SetMasterVolumeLevelScalar(float level, ref Guid ctx);
        void GetMasterVolumeLevel(out float db);
        void GetMasterVolumeLevelScalar(out float level);
        void SetChannelVolumeLevel(uint ch, float db, ref Guid ctx);
        void SetChannelVolumeLevelScalar(uint ch, float level, ref Guid ctx);
        void GetChannelVolumeLevel(uint ch, out float db);
        void GetChannelVolumeLevelScalar(uint ch, out float level);
        void SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        void GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }
    // KHÔNG CHÍNH THỨC: IPolicyConfig (Windows 7+), không có trong SDK công khai. Chỉ dùng cho lệnh device: khi allowSwitch=true.
    [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicyConfig
    {
        [PreserveSig] int GetMixFormat([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr fmt);
        [PreserveSig] int GetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string id, int def, IntPtr fmt);
        [PreserveSig] int ResetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string id);
        [PreserveSig] int SetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr a, IntPtr b);
        [PreserveSig] int GetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string id, int def, IntPtr a, IntPtr b);
        [PreserveSig] int SetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr a);
        [PreserveSig] int GetShareMode([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr m);
        [PreserveSig] int SetShareMode([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr m);
        [PreserveSig] int GetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr key, IntPtr v);
        [PreserveSig] int SetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr key, IntPtr v);
        [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
        [PreserveSig] int SetEndpointVisibility([MarshalAs(UnmanagedType.LPWStr)] string id, int visible);
    }

    class Sess { public string id, exe, name; public uint pid; public float volume; public bool muted, active; public object ctl; public ISimpleAudioVolume vol; public IAudioMeterInformation meter; }
    class Dev { public string id, name, enumerator; public bool isDefault, bluetooth; public Guid container; public int battery = -1; }
    class Snap
    {
        public bool hasMaster; public float mVol; public bool mMute;
        public IAudioEndpointVolume epVol; public IAudioMeterInformation mMeter;
        public List<Sess> apps = new List<Sess>(); public List<Dev> devs = new List<Dev>();
    }

    public static class Helper
    {
        const int CLSCTX_ALL = 23;
        static readonly Guid IidMgr2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
        static readonly Guid IidMeter = new Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064");
        static readonly Guid IidEpVol = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
        static readonly Guid FmtDevice = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0");
        static readonly Guid FmtContainer = new Guid("8C7ED206-3F8A-4827-B3AB-AE9E1FAEFC6C");
        static readonly Guid FmtBtBattery = new Guid("104EA319-6EE2-4701-BD47-8DDBF425BBE5");

        [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant pv);
        [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr SetupDiGetClassDevsW(IntPtr classGuid, string enumerator, IntPtr hwnd, uint flags);
        [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiEnumDeviceInfo(IntPtr set, uint index, ref SpDevinfoData d);
        [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiGetDevicePropertyW(IntPtr set, ref SpDevinfoData d, ref DevPropKey key, out uint type, byte[] buf, uint size, out uint req, uint flags);
        [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);

        static bool allowSwitch;
        static TextWriter outw;
        static readonly BlockingCollection<string> q = new BlockingCollection<string>();
        static bool meterOn;
        static IMMDeviceEnumerator en;
        static Snap cur;
        static string lastKey = "";
        static string lastPeak = "";
        static Dictionary<uint, string[]> procCache = new Dictionary<uint, string[]>();
        static long procCacheAt;
        static Dictionary<Guid, int> batCache = new Dictionary<Guid, int>();
        static long batAt = -1000000;
        static Stopwatch sw = Stopwatch.StartNew();

        // ---------- tiện ích
        static string J(string s)
        {
            var sb = new StringBuilder("\"");
            foreach (char c in s)
            {
                if (c == '"') sb.Append("\\\"");
                else if (c == '\\') sb.Append("\\\\");
                else if (c == '\n') sb.Append("\\n");
                else if (c == '\r') sb.Append("\\r");
                else if (c == '\t') sb.Append("\\t");
                else if (c < 32) sb.Append("\\u").Append(((int)c).ToString("x4"));
                else sb.Append(c);
            }
            return sb.Append('"').ToString();
        }
        static string N(float v) { if (float.IsNaN(v) || v < 0) v = 0; if (v > 1) v = 1; return v.ToString("0.###", CultureInfo.InvariantCulture); }
        static string B(bool b) { return b ? "true" : "false"; }
        static void Emit(string json) { outw.WriteLine(json); }
        static void Rel(object o) { try { if (o != null && Marshal.IsComObject(o)) Marshal.FinalReleaseComObject(o); } catch { } }

        static string Clean(string s)
        {
            var sb = new StringBuilder();
            foreach (char c in s) sb.Append(char.IsLetterOrDigit(c) || c == '.' || c == '_' || c == '-' || c == ' ' || c == '(' || c == ')' || c == '+' || c == '@' || c == '#' ? c : '_');
            return sb.ToString();
        }
        static string Fnv(string s)
        {
            uint h = 2166136261;
            foreach (char c in s) { h ^= c; h *= 16777619; }
            return h.ToString("x8");
        }

        static string PropStr(IPropertyStore ps, Guid fmt, uint pid)
        {
            var k = new PropKey(); k.fmtid = fmt; k.pid = pid;
            PropVariant v; ps.GetValue(ref k, out v);
            try { return v.vt == 31 && v.p != IntPtr.Zero ? Marshal.PtrToStringUni(v.p) : null; } finally { PropVariantClear(ref v); }
        }
        static Guid PropGuid(IPropertyStore ps, Guid fmt, uint pid)
        {
            var k = new PropKey(); k.fmtid = fmt; k.pid = pid;
            PropVariant v; ps.GetValue(ref k, out v);
            try { return v.vt == 72 && v.p != IntPtr.Zero ? (Guid)Marshal.PtrToStructure(v.p, typeof(Guid)) : Guid.Empty; } finally { PropVariantClear(ref v); }
        }

        static string[] ProcInfo(uint pid)
        {
            long now = sw.ElapsedMilliseconds;
            if (now - procCacheAt > 60000) { procCache.Clear(); procCacheAt = now; }
            string[] r;
            if (procCache.TryGetValue(pid, out r)) return r;
            string exe = "", name = "";
            try
            {
                using (var p = Process.GetProcessById((int)pid))
                {
                    exe = p.ProcessName.ToLowerInvariant();
                    // FileDescription chỉ đọc được khi có quyền; không đọc được thì bỏ qua (dùng tên exe).
                    try { var d = p.MainModule.FileVersionInfo.FileDescription; if (!string.IsNullOrWhiteSpace(d)) name = d.Trim(); } catch { }
                }
            }
            catch { }
            r = new string[] { exe, name };
            procCache[pid] = r;
            return r;
        }

        // Pin Bluetooth từ SetupAPI; trả map ContainerId -> % (chỉ những nút có thuộc tính).
        static Dictionary<Guid, int> Batteries()
        {
            long now = sw.ElapsedMilliseconds;
            if (now - batAt < 60000) return batCache;
            batAt = now;
            var map = new Dictionary<Guid, int>();
            foreach (var enumerator in new string[] { "BTHENUM", "BTHLE" })
            {
                IntPtr set = SetupDiGetClassDevsW(IntPtr.Zero, enumerator, IntPtr.Zero, 0x6); // ALLCLASSES | PRESENT
                if (set == IntPtr.Zero || set == new IntPtr(-1)) continue;
                try
                {
                    var d = new SpDevinfoData(); d.cbSize = (uint)Marshal.SizeOf(typeof(SpDevinfoData));
                    for (uint i = 0; SetupDiEnumDeviceInfo(set, i, ref d); i++)
                    {
                        var kb = new DevPropKey(); kb.fmtid = FmtBtBattery; kb.pid = 2;
                        var buf = new byte[16]; uint type, req;
                        if (!SetupDiGetDevicePropertyW(set, ref d, ref kb, out type, buf, 16, out req, 0)) continue;
                        int pct = buf[0]; // DEVPROP_TYPE_BYTE
                        if (type != 3 || pct > 100) continue;
                        var kc = new DevPropKey(); kc.fmtid = FmtContainer; kc.pid = 2;
                        var gb = new byte[16];
                        if (!SetupDiGetDevicePropertyW(set, ref d, ref kc, out type, gb, 16, out req, 0) || type != 0x0D) continue;
                        map[new Guid(gb)] = pct;
                    }
                }
                finally { SetupDiDestroyDeviceInfoList(set); }
            }
            batCache = map;
            return map;
        }

        static IMMDeviceEnumerator En() { if (en == null) en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom(); return en; }

        static Snap Take()
        {
            var s = new Snap();
            IMMDevice def = null; string defId = null;
            try { En().GetDefaultAudioEndpoint(0, 1, out def); def.GetId(out defId); } catch { def = null; }
            if (def != null)
            {
                object o; Guid g;
                try { g = IidEpVol; def.Activate(ref g, CLSCTX_ALL, IntPtr.Zero, out o); s.epVol = (IAudioEndpointVolume)o; float v; bool m; s.epVol.GetMasterVolumeLevelScalar(out v); s.epVol.GetMute(out m); s.mVol = v; s.mMute = m; s.hasMaster = true; } catch { }
                try { g = IidMeter; def.Activate(ref g, CLSCTX_ALL, IntPtr.Zero, out o); s.mMeter = (IAudioMeterInformation)o; } catch { }
                try
                {
                    g = IidMgr2; def.Activate(ref g, CLSCTX_ALL, IntPtr.Zero, out o);
                    var mgr = (IAudioSessionManager2)o; IAudioSessionEnumerator se; mgr.GetSessionEnumerator(out se); int n; se.GetCount(out n);
                    for (int i = 0; i < n && i < 128; i++)
                    {
                        object ctl = null;
                        try
                        {
                            IAudioSessionControl c; se.GetSession(i, out c); ctl = c;
                            int st; c.GetState(out st);
                            if (st == 2) { Rel(ctl); continue; } // hết hạn
                            var c2 = (IAudioSessionControl2)c; uint pid; c2.GetProcessId(out pid);
                            string inst; c2.GetSessionInstanceIdentifier(out inst);
                            bool sys = c2.IsSystemSoundsSession() == 0;
                            var a = new Sess(); a.ctl = ctl; a.pid = pid; a.active = st == 1;
                            if (sys) { a.exe = "system-sounds"; a.name = "Âm thanh hệ thống"; }
                            else { var pi = ProcInfo(pid); a.exe = Clean(pi[0]); a.name = pi[1]; if (a.exe == "") a.exe = "pid" + pid; if (string.IsNullOrEmpty(a.name)) a.name = a.exe; }
                            a.id = a.exe + "|" + Fnv(inst == null ? "" : inst);
                            a.vol = (ISimpleAudioVolume)c; float vv; bool mm; a.vol.GetMasterVolume(out vv); a.vol.GetMute(out mm); a.volume = vv; a.muted = mm;
                            try { a.meter = (IAudioMeterInformation)c; } catch { }
                            s.apps.Add(a);
                        }
                        catch { Rel(ctl); }
                    }
                }
                catch { }
            }
            try
            {
                IMMDeviceCollection col; En().EnumAudioEndpoints(0, 1, out col); uint cnt; col.GetCount(out cnt);
                for (uint i = 0; i < cnt && i < 32; i++)
                {
                    try
                    {
                        IMMDevice d; col.Item(i, out d);
                        var dv = new Dev(); d.GetId(out dv.id);
                        IPropertyStore ps; d.OpenPropertyStore(0, out ps);
                        dv.name = PropStr(ps, FmtDevice, 14) ?? dv.id;
                        dv.enumerator = PropStr(ps, FmtDevice, 24) ?? "";
                        dv.container = PropGuid(ps, FmtContainer, 2);
                        dv.bluetooth = dv.enumerator.StartsWith("BTH", StringComparison.OrdinalIgnoreCase);
                        dv.isDefault = defId != null && string.Equals(dv.id, defId, StringComparison.OrdinalIgnoreCase);
                        s.devs.Add(dv);
                    }
                    catch { }
                }
            }
            catch { }
            bool anyBt = false; foreach (var d in s.devs) if (d.bluetooth) anyBt = true;
            if (anyBt)
            {
                try { var bm = Batteries(); foreach (var d in s.devs) { int pct; if (d.bluetooth && d.container != Guid.Empty && bm.TryGetValue(d.container, out pct)) d.battery = pct; } } catch { }
            }
            return s;
        }
        static void Free(Snap s) { if (s == null) return; foreach (var a in s.apps) Rel(a.ctl); }

        static float Peak(IAudioMeterInformation m) { if (m == null) return 0; try { float p; m.GetPeakValue(out p); return p; } catch { return 0; } }

        static string ListJson(Snap s, bool withPeak)
        {
            var sb = new StringBuilder("{\"t\":\"list\",\"master\":{\"volume\":");
            sb.Append(N(s.mVol)).Append(",\"muted\":").Append(B(s.mMute)).Append(",\"peak\":").Append(withPeak ? N(Peak(s.mMeter)) : "0").Append("},\"apps\":[");
            for (int i = 0; i < s.apps.Count; i++)
            {
                var a = s.apps[i]; if (i > 0) sb.Append(',');
                sb.Append("{\"id\":").Append(J(a.id)).Append(",\"exe\":").Append(J(a.exe)).Append(",\"name\":").Append(J(a.name))
                  .Append(",\"pid\":").Append(a.pid).Append(",\"volume\":").Append(N(a.volume)).Append(",\"muted\":").Append(B(a.muted))
                  .Append(",\"peak\":").Append(withPeak ? N(Peak(a.meter)) : "0").Append(",\"active\":").Append(B(a.active)).Append('}');
            }
            sb.Append("],\"devices\":[");
            for (int i = 0; i < s.devs.Count; i++)
            {
                var d = s.devs[i]; if (i > 0) sb.Append(',');
                sb.Append("{\"id\":").Append(J(d.id)).Append(",\"name\":").Append(J(d.name)).Append(",\"isDefault\":").Append(B(d.isDefault)).Append(",\"bluetooth\":").Append(B(d.bluetooth));
                if (d.battery >= 0) sb.Append(",\"battery\":").Append(d.battery);
                sb.Append('}');
            }
            return sb.Append("]}").ToString();
        }

        // Phát list; force=false thì chỉ phát khi dữ liệu (không tính mức đỉnh) đổi.
        static void EmitList(bool force)
        {
            string key = ListJson(cur, false);
            if (!force && key == lastKey) return;
            lastKey = key;
            Emit(meterOn ? ListJson(cur, true) : key);
        }
        static void Refresh() { var old = cur; cur = Take(); Free(old); }

        static void Ack(string cmd, bool ok, string err) { Emit("{\"t\":\"ack\",\"cmd\":" + J(cmd) + ",\"ok\":" + B(ok) + (err != null ? ",\"error\":" + J(err) : "") + "}"); }
        static void Err(string cmd, string msg) { Emit("{\"t\":\"err\",\"cmd\":" + J(cmd) + ",\"msg\":" + J(msg) + "}"); }

        static bool SetVol(string id, float v, bool isMute, bool mute)
        {
            Guid ctx = Guid.Empty;
            if (id == "master")
            {
                if (cur == null || cur.epVol == null) Refresh();
                if (cur.epVol == null) return false;
                if (isMute) cur.epVol.SetMute(mute, ref ctx); else cur.epVol.SetMasterVolumeLevelScalar(v, ref ctx);
                return true;
            }
            Refresh(); // phiên có thể đã đổi: lấy bản mới trước khi đặt
            foreach (var a in cur.apps)
            {
                if (a.id != id) continue;
                if (isMute) a.vol.SetMute(mute, ref ctx); else a.vol.SetMasterVolume(v, ref ctx);
                return true;
            }
            return false;
        }

        static void SwitchDevice(string id)
        {
            // Ranh giới thứ hai (service cũng đã chặn): không bao giờ chạm IPolicyConfig khi allowSwitch=false.
            if (!allowSwitch) { Ack("device", false, "switch-disabled"); return; }
            Refresh();
            bool found = false; foreach (var d in cur.devs) if (d.id == id) found = true;
            if (!found) { Ack("device", false, "device-not-found"); return; }
            var pc = (IPolicyConfig)new PolicyConfigClient();
            try
            {
                for (int role = 0; role < 3; role++)
                {
                    int hr = pc.SetDefaultEndpoint(id, role);
                    if (hr != 0) { Ack("device", false, "hresult-0x" + hr.ToString("x8")); return; }
                }
            }
            finally { Rel(pc); }
            Ack("device", true, null);
        }

        static void Handle(List<string> cmds)
        {
            // Gộp lệnh đặt cùng (loại,id): chỉ giữ cái cuối (kéo thanh trượt gửi rất nhiều lệnh vol).
            var last = new Dictionary<string, string>(); var order = new List<string>(); bool wantList = false;
            foreach (var raw in cmds)
            {
                string c = raw.Trim(); if (c.Length == 0) continue;
                if (c == "list") { wantList = true; continue; }
                if (c.StartsWith("vol:") || c.StartsWith("mute:"))
                {
                    int i1 = c.IndexOf(':'), i2 = c.LastIndexOf(':');
                    if (i2 <= i1) { Err(c.Substring(0, i1), "bad-args"); continue; }
                    string k = c.Substring(0, i1) + ":" + c.Substring(i1 + 1, i2 - i1 - 1);
                    if (!last.ContainsKey(k)) order.Add(k);
                    last[k] = c.Substring(i2 + 1);
                    continue;
                }
                order.Add("\u0001" + c); // lệnh không gộp (meter/device/lạ) chạy theo thứ tự
            }
            bool changed = false;
            foreach (var k in order)
            {
                try
                {
                    if (k[0] == '\u0001')
                    {
                        string c = k.Substring(1);
                        if (c == "meter:1") { meterOn = true; nextTick = sw.ElapsedMilliseconds + 100; Refresh(); lastPeak = ""; wantList = true; }
                        else if (c == "meter:0") { meterOn = false; lastPeak = ""; }
                        else if (c.StartsWith("device:")) { SwitchDevice(c.Substring(7)); changed = true; wantList = true; }
                        else Err(c, "unknown-command");
                        continue;
                    }
                    int p = k.IndexOf(':'); string kind = k.Substring(0, p), id = k.Substring(p + 1), arg = last[k];
                    bool ok;
                    if (kind == "vol")
                    {
                        float v;
                        if (!float.TryParse(arg, NumberStyles.Float, CultureInfo.InvariantCulture, out v)) { Err("vol", "bad-value"); continue; }
                        ok = SetVol(id, Math.Max(0f, Math.Min(1f, v)), false, false);
                    }
                    else ok = SetVol(id, 0, true, arg == "1");
                    Ack(kind, ok, ok ? null : "not-found");
                    changed = true;
                }
                catch (Exception e) { Err(k, e.GetType().Name + ":" + e.Message); }
            }
            if (changed) Refresh();
            if (cur == null) Refresh();
            if (wantList || changed) EmitList(wantList);
        }

        static long nextTick;
        static int tickN;
        static void Tick()
        {
            tickN++;
            if (tickN % 20 == 0) { Refresh(); EmitList(false); } // phiên mới/đổi âm lượng từ nơi khác: cập nhật mỗi ~2 s khi đang đo
            if (cur == null) return;
            var sb = new StringBuilder("{\"t\":\"peak\",\"master\":").Append(N(Peak(cur.mMeter))).Append(",\"apps\":{");
            bool first = true;
            foreach (var a in cur.apps)
            {
                float p = Peak(a.meter); if (p <= 0.001f) continue;
                if (!first) sb.Append(','); first = false;
                sb.Append(J(a.id)).Append(':').Append(N(p));
            }
            string j = sb.Append("}}").ToString();
            if (j == lastPeak) return; // không đổi (ví dụ im lặng): không phát
            lastPeak = j; Emit(j);
        }

        public static void Run(bool allow)
        {
            allowSwitch = allow;
            var w = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)); w.AutoFlush = true; w.NewLine = "\n"; outw = w;
            var rd = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
            var t = new Thread(() => { try { string l; while ((l = rd.ReadLine()) != null) q.Add(l); } catch { } finally { try { q.CompleteAdding(); } catch { } } });
            t.IsBackground = true; t.Start();
            Emit("{\"t\":\"ready\"}");
            while (true)
            {
                // Không đo: chặn vô hạn trên hàng đợi lệnh = 0% CPU. Đang đo: dậy mỗi ~100 ms.
                int wait = meterOn ? (int)Math.Max(0, nextTick - sw.ElapsedMilliseconds) : Timeout.Infinite;
                string first;
                bool got = q.TryTake(out first, wait);
                if (!got && q.IsCompleted) break; // stdin đóng: thoát êm
                if (got)
                {
                    var batch = new List<string>(); batch.Add(first);
                    string more; while (q.TryTake(out more, 0)) batch.Add(more);
                    try { Handle(batch); } catch (Exception e) { Err("handle", e.GetType().Name + ":" + e.Message); }
                }
                if (meterOn && sw.ElapsedMilliseconds >= nextTick)
                {
                    nextTick = sw.ElapsedMilliseconds + 100;
                    try { Tick(); } catch (Exception e) { Err("tick", e.GetType().Name + ":" + e.Message); }
                }
            }
            Free(cur);
        }
    }
}
`;

/** Script PowerShell đầy đủ (chạy bằng -File). Tham số -AllowSwitch 1 mới cho phép lệnh device:. */
export const AUDIO_HELPER_SCRIPT = `param([int]$AllowSwitch = 0)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'${CSHARP}'@
[AgentIslandAudio.Helper]::Run($AllowSwitch -eq 1)
`;

export interface AudioHelperHandle {
  send(line: string): void;
  /** Dừng êm (đóng stdin) rồi ép kill nếu chưa thoát. */
  kill(): void;
  onLine(cb: (line: string) => void): void;
  onExit(cb: (code: number | null, stderr: string) => void): void;
}
export type AudioLauncher = (opts: { allowSwitch: boolean }) => AudioHelperHandle;

/** Ghi script ra đĩa (có BOM cho PS 5.1). Nội dung không đổi thì không ghi lại (tránh EBUSY khi đang chạy). */
export function writeHelperScript(dir: string = DATA_DIR, name = "audio-helper.ps1"): string {
  mkdirSync(dir, { recursive: true });
  const p = join(dir, name);
  const content = "﻿" + AUDIO_HELPER_SCRIPT;
  try { if (readFileSync(p, "utf8") === content) return p; } catch { /* chưa có file */ }
  try { writeFileSync(p, content); return p; }
  catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== "EBUSY" && code !== "EPERM") throw e;
    const alt = join(dir, name.replace(/\.ps1$/i, `.${process.pid}.ps1`));
    writeFileSync(alt, content);
    return alt;
  }
}

/** Bộ khởi chạy thật: một tiến trình powershell.exe duy nhất, đọc/ghi theo dòng UTF-8. */
export function createRealLauncher(scriptDir?: string): AudioLauncher {
  return ({ allowSwitch }) => {
    const script = writeHelperScript(scriptDir);
    const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-AllowSwitch", allowSwitch ? "1" : "0"], { windowsHide: true });
    let buf = "";
    let err = "";
    let lineCb: (l: string) => void = () => {};
    let exited = false;
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (c: string) => {
      buf += c;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) lineCb(l); }
    });
    p.stderr.setEncoding("utf8");
    p.stderr.on("data", (c: string) => { err = (err + c).slice(-2000); });
    p.stdin.on("error", () => { /* helper đã chết: "exit" sẽ báo */ });
    return {
      send(line) { if (!exited && p.stdin.writable) p.stdin.write(line + "\n"); },
      kill() {
        if (exited) return;
        try { p.stdin.end(); } catch { /* đã đóng */ }
        setTimeout(() => { if (!exited) p.kill(); }, 1500).unref();
      },
      onLine(cb) { lineCb = cb; },
      onExit(cb) {
        p.on("error", (e) => { exited = true; cb(null, String(e)); });
        p.on("exit", (code) => { exited = true; cb(code, err); });
      },
    };
  };
}

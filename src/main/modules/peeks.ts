import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { diffPeeks, PeekScheduler, type PeekConfig, type PeekData, type PeekKind, type RawState, type Shown } from "../../core/peek-rules";
import { fragmentOf } from "../settings-fragments";
import peeksFragment from "../settings-fragments/peeks";
import type { MainModule, ModuleContext, ModuleHost } from "./host";
import { spawnPs, writeScript } from "./ps";

/**
 * Module nền "peeks" (Agent F): MỘT tiến trình PowerShell thường trú chạy vòng lặp C# (Add-Type) đọc
 * pin/sạc (GetSystemPowerStatus), Caps/Num Lock (GetKeyState, bit bật/tắt), thiết bị âm thanh mặc định + âm lượng/tắt tiếng
 * (Core Audio: IMMDeviceEnumerator / IAudioEndpointVolume). Chỉ in một dòng JSON khi có thay đổi; tự thoát khi stdin đóng.
 * Windows không có sự kiện Caps Lock nếu không cài keyboard hook (không cài) → đọc 500 ms/lần (một lệnh rẻ; trước là 150 ms, tốn đánh thức CPU không cần thiết);
 * đã kiểm trên Windows 11: thiếu PeekMessage thì GetKeyState từ luồng nền trả trạng thái cũ.
 * Ý tưởng tham khảo: quiera-island src-tauri/src/platform/windows/peeks.rs (GPL-3.0), viết lại bằng C#/TS.
 */
const PROBE = String.raw`
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Text;
public static class AiPeekProbe {
  [DllImport("user32.dll")] static extern short GetKeyState(int vk);
  [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr h; public uint m; public IntPtr w; public IntPtr l; public uint t; public int x; public int y; }
  [DllImport("user32.dll")] static extern bool PeekMessage(out MSG m, IntPtr h, uint a, uint b, uint r);
  [StructLayout(LayoutKind.Sequential)] struct SPS { public byte AC; public byte Flag; public byte Pct; public byte Saver; public int Life; public int Full; }
  [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out SPS s);
  [StructLayout(LayoutKind.Sequential)] public struct PK { public Guid fmtid; public int pid; }
  [StructLayout(LayoutKind.Sequential)] public struct PV { public ushort vt; public ushort r1; public ushort r2; public ushort r3; public IntPtr p; public IntPtr p2; }
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PV pv);
  [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore { int GetCount(out int c); int GetAt(int i, out PK k); [PreserveSig] int GetValue(ref PK k, out PV v); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore ps);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { int EnumAudioEndpoints(int f, int m, out IntPtr c); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr p); int UnregisterControlChangeNotify(IntPtr p); int GetChannelCount(out int c);
    int SetMasterVolumeLevel(float f, ref Guid g); int SetMasterVolumeLevelScalar(float f, ref Guid g);
    int GetMasterVolumeLevel(out float f); [PreserveSig] int GetMasterVolumeLevelScalar(out float f);
    int SetChannelVolumeLevel(uint n, float f, ref Guid g); int SetChannelVolumeLevelScalar(uint n, float f, ref Guid g);
    int GetChannelVolumeLevel(uint n, out float f); int GetChannelVolumeLevelScalar(uint n, out float f);
    int SetMute(bool b, ref Guid g); [PreserveSig] int GetMute(out bool b);
  }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCo {}
  static volatile bool closed;
  static string Esc(string s) {
    var b = new StringBuilder();
    foreach (char c in s ?? "") { if (c == '"' || c == '\\') { b.Append('\\'); b.Append(c); } else if (c < ' ') b.Append(' '); else b.Append(c); }
    return b.ToString();
  }
  static string NameOf(IMMDevice d) {
    try {
      IPropertyStore ps; if (d.OpenPropertyStore(0, out ps) != 0 || ps == null) return "";
      // PKEY_Device_FriendlyName {a45c254e-df1c-4efd-8020-67d146a850e0},14
      var k = new PK { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
      PV v; string s = "";
      if (ps.GetValue(ref k, out v) == 0) { if (v.vt == 31) s = Marshal.PtrToStringUni(v.p); PropVariantClear(ref v); }
      Marshal.ReleaseComObject(ps);
      return s ?? "";
    } catch { return ""; }
  }
  public static void Run() {
    var t = new Thread(() => { try { while (Console.In.ReadLine() != null) {} } catch {} closed = true; }); t.IsBackground = true; t.Start();
    IMMDeviceEnumerator en = null;
    try { en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCo()); } catch {}
    string devId = null, devName = ""; IAudioEndpointVolume vol = null;
    string last = "", power = ""; int tick = 0;
    while (!closed) {
      if (tick % 2 == 0) {
        SPS s; power = "";
        if (GetSystemPowerStatus(out s)) {
          if (s.AC != 255) power += "\"ac\":" + (s.AC == 1 ? "true" : "false") + ",";
          if (s.Pct != 255 && (s.Flag & 128) == 0) power += "\"batt\":" + s.Pct + ",";
        }
      }
      if (en != null) {
        try {
          IMMDevice d; string id = null;
          if (en.GetDefaultAudioEndpoint(0, 0, out d) == 0 && d != null) {
            d.GetId(out id);
            if (id != devId) {
              devId = id; devName = NameOf(d);
              if (vol != null) { Marshal.ReleaseComObject(vol); vol = null; }
              object o; var iid = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
              if (d.Activate(ref iid, 23, IntPtr.Zero, out o) == 0) vol = (IAudioEndpointVolume)o;
            }
            Marshal.ReleaseComObject(d);
          } else { devId = null; devName = ""; }
        } catch { devId = null; }
      }
      string audio = "";
      if (devId != null) {
        audio = "\"devId\":\"" + Esc(devId) + "\",\"devName\":\"" + Esc(devName) + "\",";
        float f; bool m;
        if (vol != null && vol.GetMasterVolumeLevelScalar(out f) == 0 && vol.GetMute(out m) == 0) audio += "\"vol\":" + (int)Math.Round(f * 100) + ",\"mute\":" + (m ? "true" : "false") + ",";
      }
      // Luồng không bơm thông điệp thì bảng phím của nó không được Windows đồng bộ: PeekMessage (không lấy ra) để đồng bộ.
      MSG msg; PeekMessage(out msg, IntPtr.Zero, 0, 0, 0);
      string keys = "\"caps\":" + ((GetKeyState(0x14) & 1) != 0 ? "true" : "false") + ",\"num\":" + ((GetKeyState(0x90) & 1) != 0 ? "true" : "false");
      string line = "{" + power + audio + keys + "}";
      if (line != last) { last = line; try { Console.Out.WriteLine(line); Console.Out.Flush(); } catch { return; } }
      tick++;
      Thread.Sleep(500);
    }
  }
}
'@
[AiPeekProbe]::Run()
`;

const TEXT = {
  vi: { plugged: "Đang sạc", unplugged: "Đã rút sạc", caps: "Caps Lock", num: "Num Lock", on: "bật", off: "tắt", volume: "Âm lượng", muted: "Đã tắt tiếng", audio: "Đầu ra âm thanh", unknownDev: "Thiết bị mới" },
  en: { plugged: "Charging", unplugged: "On battery", caps: "Caps Lock", num: "Num Lock", on: "on", off: "off", volume: "Volume", muted: "Muted", audio: "Audio output", unknownDev: "New device" },
};

/** Chữ hiển thị của một peek (main dựng sẵn để thẻ thông báo chung GenericNotice cũng đọc được). */
export function peekSummary(d: PeekData, lang: "vi" | "en"): { icon: string; text: string; sub?: string } {
  const t = TEXT[lang];
  switch (d.kind) {
    case "power": return { icon: "battery", text: d.plugged ? t.plugged : t.unplugged, ...(d.pct !== undefined ? { sub: `${d.pct}%` } : {}) };
    case "audio": return { icon: "speaker", text: d.name || t.unknownDev, sub: t.audio };
    case "lock": return { icon: "keyboard", text: `${d.lock === "caps" ? t.caps : t.num} ${d.on ? t.on : t.off}` };
    case "volume": return { icon: "speaker", text: d.muted ? t.muted : `${t.volume} ${d.level}%` };
  }
}

/** Đọc một dòng JSON từ tiến trình dò (dữ liệu ngoài): chỉ nhận đúng kiểu, cắt độ dài. */
export function parseProbeLine(line: string): RawState | undefined {
  let j: unknown;
  try { j = JSON.parse(line); } catch { return undefined; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return undefined;
  const r = j as Record<string, unknown>;
  const out: RawState = {};
  if (typeof r.ac === "boolean") out.ac = r.ac;
  if (typeof r.batt === "number" && r.batt >= 0 && r.batt <= 100) out.batt = r.batt;
  if (typeof r.caps === "boolean") out.caps = r.caps;
  if (typeof r.num === "boolean") out.num = r.num;
  if (typeof r.vol === "number" && r.vol >= 0 && r.vol <= 100) out.vol = r.vol;
  if (typeof r.mute === "boolean") out.mute = r.mute;
  if (typeof r.devId === "string") out.devId = r.devId.slice(0, 300);
  if (typeof r.devName === "string") out.devName = r.devName.slice(0, 120);
  return out;
}

export function configFrom(s: ReturnType<ModuleContext["settings"]>, now = Date.now()): PeekConfig {
  const f = fragmentOf(s, peeksFragment);
  return { enabled: { power: f.power, audio: f.audio, lock: f.locks, volume: f.volume }, showMs: f.showMs, quiet: now < s.dndUntil };
}

let hostRef: ModuleHost | undefined;
/** features/peeks.ts gọi khi đăng ký: để báo lỗi module (⚠ ở Cài đặt) khi tiến trình dò chết. */
export function bindHost(h: ModuleHost) { hostRef = h; }

interface Run { proc: ChildProcessWithoutNullStreams; last?: RawState; shown?: Shown; test(k: PeekKind): void; dispose(): void }
let run: Run | undefined;

/** Trạng thái cho IPC peeks:status (không lộ id thiết bị). */
export function peekStatus() {
  const { devId: _d, ...state } = run?.last ?? {};
  return { running: !!run, state: run?.last ? state : undefined, current: run?.shown };
}

/** Peek thử từ trang Cài đặt (bỏ qua chờ ổn định, vẫn tôn trọng công tắc từng loại + Không làm phiền). */
export function testPeek(kind: PeekKind): boolean { if (!run) return false; run.test(kind); return true; }

export const mainModule: MainModule | null = {
  id: "peeks",
  requiredPermissions: ["Không cần quyền đặc biệt: đọc pin, phím khóa, âm thanh của Windows trên máy; không lưu, không gửi đi"],
  start(ctx: ModuleContext) {
    if (process.platform !== "win32") throw new Error("Peeks: mới hỗ trợ Windows");
    const sched = new PeekScheduler();
    let timer: NodeJS.Timeout | undefined;
    const apply = () => {
      if (!run) return;
      if (timer) { clearTimeout(timer); timer = undefined; }
      const now = Date.now();
      const r = sched.step(now, configFrom(ctx.settings(), now));
      if (r.show) {
        run.shown = r.show;
        const sum = peekSummary(r.show.data, ctx.settings().language === "en" ? "en" : "vi");
        // Một key duy nhất: peek mới thay peek cũ, không bao giờ hai peek cùng lúc.
        ctx.emit({ key: "peek", priority: 2, persistent: false, createdAt: now, expiresAt: r.show.until, summary: { ...sum, tone: "info" }, data: r.show.data });
      } else if (r.hide) { run.shown = undefined; ctx.remove("peek"); }
      const wake = sched.nextWake(now);
      if (wake !== undefined) timer = setTimeout(apply, Math.max(16, wake - now));
    };
    const onLine = (line: string) => {
      if (!run) return;
      const next = parseProbeLine(line);
      if (!next) return;
      const now = Date.now();
      const cfg = configFrom(ctx.settings(), now);
      for (const pk of diffPeeks(run.last, next)) sched.push(pk, now, cfg);
      run.last = next;
      apply();
    };
    const proc = spawnPs(writeScript("peeks.ps1", PROBE), (l) => { try { onLine(l); } catch (e) { ctx.log(`bỏ qua dòng lỗi: ${(e as Error).message}`); } });
    run = {
      proc,
      test(kind) {
        const b: RawState = run?.last ?? {};
        const pairs: Record<PeekKind, [RawState, RawState]> = {
          power: [{ ac: !(b.ac ?? true) }, { ac: b.ac ?? true, ...(b.batt !== undefined ? { batt: b.batt } : {}) }],
          audio: [{ devId: "test-prev" }, { devId: "test", devName: b.devName || "Speakers" }],
          lock: [{ caps: !(b.caps ?? false) }, { caps: b.caps ?? false }],
          volume: [{ vol: ((b.vol ?? 50) + 50) % 100, mute: false }, { vol: b.vol ?? 50, mute: b.mute ?? false }],
        };
        const now = Date.now();
        for (const p of diffPeeks(...pairs[kind])) sched.push({ ...p, fromSig: "test" }, now - 2000, configFrom(ctx.settings(), now));
        apply();
      },
      dispose() { if (timer) clearTimeout(timer); timer = undefined; sched.clear(); },
    };
    proc.on("exit", (code) => {
      if (run?.proc !== proc) return; // đã stop() chủ động
      run.dispose(); run = undefined;
      ctx.remove("peek");
      const err = new Error(`Tiến trình dò peeks đã thoát (mã ${code ?? "?"})`);
      if (hostRef) { hostRef.fail("peeks", err); hostRef.onChange(); } else ctx.log(err.message);
    });
  },
  stop() {
    const r = run; run = undefined;
    if (!r) return;
    r.dispose();
    r.proc.kill();
  },
};

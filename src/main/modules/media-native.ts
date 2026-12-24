import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Bản exe của media.ps1 (xem MEDIA_SCRIPT ở media.ts): CÙNG lệnh stdin, CÙNG các dòng JSON, cùng luật chọn phiên và nhịp đọc.
 * Biên dịch một lần bằng csc.exe có sẵn của Windows (profiles/native-probe.ts); chưa có exe thì vẫn chạy PowerShell như cũ.
 * Lý do: PowerShell trần đã tốn ~58 MB RAM riêng + conhost; exe chỉ cần phần CLR + WinRT. Sửa luật ở đây thì sửa cả media.ts
 * (tests/media-pro/media-native.test.ts; chạy bản thật bằng MEDIA_REAL=1).
 */
export const MEDIA_CS = String.raw`
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Media;
using Windows.Media.Control;
using Windows.Storage.Streams;
using Mgr = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager;
using Ses = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;
using Props = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties;
using Info = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackInfo;
public static class AiMedia {
  sealed class Item { public string id, app, title, artist, status, rep; public int dur, mask; public bool shuf, sys; public double pos, rate; public long upd, ps, lp; public Ses obj; public Props props; }
  static readonly ConcurrentQueue<string> Q = new ConcurrentQueue<string>();
  static readonly AutoResetEvent E = new AutoResetEvent(false);
  static volatile bool closed, sessDirty = true, propsDirty;
  static StreamWriter Out;
  static void Write(string s) { Out.Write(s); Out.Write('\n'); Out.Flush(); }
  // Tự chờ bằng Completed: hàm mở rộng AsTask/AsStreamForRead đòi Windows.winmd gộp của SDK, máy thường không có.
  static bool Wait<T>(IAsyncOperation<T> op, out T res) {
    res = default(T);
    var ev = new ManualResetEvent(false);
    try {
      op.Completed = (o, s) => ev.Set();
      if (!ev.WaitOne(4000)) { op.Cancel(); return false; }
      if (op.Status != AsyncStatus.Completed) return false;
      res = op.GetResults(); return true;
    } catch (Exception) { return false; }
  }
  static T Await<T>(IAsyncOperation<T> op) where T : class { T v; return Wait(op, out v) ? v : null; }
  static string J(string s) {
    if (s == null) return "\"\"";
    var b = new StringBuilder(s.Length + 8); b.Append('"');
    foreach (char c in s) { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < 32 || c > 126) b.Append("\\u").Append(((int)c).ToString("x4")); else b.Append(c); }
    return b.Append('"').ToString();
  }
  static string N(double d) { return d.ToString("0.###", CultureInfo.InvariantCulture); } // máy đặt tiếng Việt in "12,5": hỏng JSON
  static string Fnv(string s) { uint h = 2166136261; foreach (char c in s) h = unchecked((h ^ c) * 16777619); return h.ToString("x8"); }
  static int MaskOf(Info inf) {
    var c = inf.Controls; int k = 0;
    if (c.IsPlayEnabled) k |= 1; if (c.IsPauseEnabled) k |= 2; if (c.IsPlayPauseToggleEnabled) k |= 4; if (c.IsNextEnabled) k |= 8;
    if (c.IsPreviousEnabled) k |= 16; if (c.IsPlaybackPositionEnabled) k |= 32; if (c.IsShuffleEnabled) k |= 64; if (c.IsRepeatEnabled) k |= 128;
    return k;
  }
  static Item Pick(List<Item> list, string pin, bool auto) {
    if (pin.Length > 0) foreach (var e in list) if (e.id == pin) return e;
    Item best = null;
    if (auto) {
      foreach (var e in list) if (e.status == "Playing" && (best == null || e.ps > best.ps || (e.ps == best.ps && e.sys && !best.sys))) best = e;
      if (best != null) return best;
    }
    foreach (var e in list) if (e.sys) return e;
    foreach (var e in list) if (e.lp > 0 && (best == null || e.lp > best.lp)) best = e;
    if (best != null) return best;
    return list.Count > 0 ? list[list.Count - 1] : null;
  }
  static string Art(Props p) {
    try {
      if (p.Thumbnail == null) return "";
      var rs = Await(p.Thumbnail.OpenReadAsync());
      if (rs == null) return "";
      byte[] b;
      using (rs) using (var dr = new DataReader(rs)) using (var ms = new MemoryStream()) {
        uint n; while (Wait(dr.LoadAsync(65536), out n) && n > 0) { var part = new byte[n]; dr.ReadBytes(part); ms.Write(part, 0, part.Length); if (ms.Length > 1500000) return ""; }
        b = ms.ToArray();
      }
      if (b.Length <= 16 || b.Length > 1500000) return "";
      string ct = b[0] == 0x89 && b[1] == 0x50 ? "image/png" : b[0] == 0xFF && b[1] == 0xD8 ? "image/jpeg" : b[0] == 0x47 && b[1] == 0x49 ? "image/gif" : b[0] == 0x52 && b[8] == 0x57 ? "image/webp" : b[0] == 0x42 && b[1] == 0x4D ? "image/bmp" : "";
      return ct.Length == 0 ? "" : "data:" + ct + ";base64," + Convert.ToBase64String(b);
    } catch { return ""; }
  }
  static void Command(Ses s, string cmd) {
    if (cmd.StartsWith("seek:")) {
      double sec; if (double.TryParse(cmd.Substring(5), NumberStyles.Float, CultureInfo.InvariantCulture, out sec)) { var _ = s.TryChangePlaybackPositionAsync(s.GetTimelineProperties().StartTime.Ticks + (long)(sec * 10000000)); }
      return;
    }
    switch (cmd) {
      case "toggle": {
        var inf = s.GetPlaybackInfo(); var c = inf.Controls;
        if (c.IsPlayPauseToggleEnabled) { var _ = s.TryTogglePlayPauseAsync(); }
        else if (inf.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing && c.IsPauseEnabled) { var _ = s.TryPauseAsync(); }
        else if (c.IsPlayEnabled) { var _ = s.TryPlayAsync(); }
        else { var _ = s.TryTogglePlayPauseAsync(); }
        break; }
      case "shuffle:1": { var _ = s.TryChangeShuffleActiveAsync(true); break; }
      case "shuffle:0": { var _ = s.TryChangeShuffleActiveAsync(false); break; }
      case "repeat:off": { var _ = s.TryChangeAutoRepeatModeAsync(MediaPlaybackAutoRepeatMode.None); break; }
      case "repeat:all": { var _ = s.TryChangeAutoRepeatModeAsync(MediaPlaybackAutoRepeatMode.List); break; }
      case "repeat:one": { var _ = s.TryChangeAutoRepeatModeAsync(MediaPlaybackAutoRepeatMode.Track); break; }
      case "next": { var _ = s.TrySkipNextAsync(); break; }
      case "prev": { var _ = s.TrySkipPreviousAsync(); break; }
    }
  }
  public static int Main() {
    Out = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    var rd = new Thread(() => { try { string l; while ((l = input.ReadLine()) != null) { Q.Enqueue(l); E.Set(); } } catch { } closed = true; E.Set(); }, 256 * 1024); rd.IsBackground = true; rd.Start();
    var m = Await(Mgr.RequestAsync()); if (m == null) return 3;
    m.SessionsChanged += (a, b) => { sessDirty = true; E.Set(); }; m.CurrentSessionChanged += (a, b) => E.Set();
    TypedEventHandler<Ses, MediaPropertiesChangedEventArgs> onProps = (a, b) => { propsDirty = true; E.Set(); };
    TypedEventHandler<Ses, PlaybackInfoChangedEventArgs> onPlay = (a, b) => E.Set();
    var held = new List<Ses>();
    string last = "", artKey = "", artLast = "", pinned = ""; int artTry = 0, quiet = 0, turn = 0; bool eco = false, auto = true;
    var since = new Dictionary<string, long>(); var lastPlay = new Dictionary<string, long>(); Ses cur = null;
    while (true) {
      if (closed) return 0;
      if (++turn % 64 == 0) GC.Collect(); // vòng này cấp phát quá ít để CLR tự dọn: vỏ COM (phiên, ảnh bìa) sẽ giữ bộ nhớ gốc mãi
      string cmd; bool acted = false;
      while (Q.TryDequeue(out cmd)) {
        if (cmd.StartsWith("eco:")) { eco = cmd == "eco:1"; continue; }
        if (cmd.StartsWith("auto:")) { auto = cmd != "auto:0"; last = ""; continue; }
        if (cmd.StartsWith("select:")) { pinned = cmd.Substring(7).Trim(); last = ""; continue; }
        try { var s = cur ?? m.GetCurrentSession(); if (s != null) { acted = true; Command(s, cmd); } } catch (Exception) { }
      }
      if (acted) { Thread.Sleep(220); last = ""; }
      if (sessDirty) {
        sessDirty = false;
        foreach (var x in held) { try { x.MediaPropertiesChanged -= onProps; x.PlaybackInfoChanged -= onPlay; } catch { } }
        held = new List<Ses>(m.GetSessions());
        foreach (var x in held) { try { x.MediaPropertiesChanged += onProps; x.PlaybackInfoChanged += onPlay; } catch { } }
      }
      if (propsDirty) { propsDirty = false; artTry = 0; }
      long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
      var sysS = m.GetCurrentSession(); string sysApp = ""; try { if (sysS != null) sysApp = sysS.SourceAppUserModelId; } catch { }
      var list = new List<Item>(); var seen = new HashSet<string>();
      foreach (var x in m.GetSessions()) {
        try {
          string app = x.SourceAppUserModelId ?? "", b = Fnv(app), id = b; int n = 0;
          while (!seen.Add(id)) { n++; id = b + "-" + n; }
          var inf = x.GetPlaybackInfo(); string st = inf.PlaybackStatus.ToString(); var tl = x.GetTimelineProperties();
          long v; if (st == "Playing") { if (!since.TryGetValue(id, out v) || v == 0) since[id] = now; lastPlay[id] = now; } else since[id] = 0;
          var pr = Await(x.TryGetMediaPropertiesAsync()); lastPlay.TryGetValue(id, out v);
          // Position là ảnh chụp tại LastUpdatedTime (không tự chạy): gửi cả hai cùng tốc độ để TS tính.
          double pos = Math.Round((tl.Position - tl.StartTime).TotalSeconds, 3), rate = inf.PlaybackRate ?? 1.0; long upd = Math.Max(0L, tl.LastUpdatedTime.ToUnixTimeMilliseconds());
          list.Add(new Item { id = id, app = app, title = pr == null ? "" : pr.Title ?? "", artist = pr == null ? "" : pr.Artist ?? "", status = st, pos = pos, upd = upd, rate = rate, dur = (int)Math.Round((tl.EndTime - tl.StartTime).TotalSeconds),
            mask = MaskOf(inf), shuf = inf.IsShuffleActive == true, rep = inf.AutoRepeatMode == null ? "" : inf.AutoRepeatMode.ToString(), sys = app == sysApp, ps = since[id], lp = v, obj = x, props = pr });
        } catch (Exception) { /* phiên vừa đóng giữa chừng: bỏ qua lượt này */ }
      }
      foreach (var k in new List<string>(since.Keys)) if (!seen.Contains(k)) { since.Remove(k); lastPlay.Remove(k); }
      if (pinned.Length > 0 && !seen.Contains(pinned)) { pinned = ""; last = ""; }
      var prim = Pick(list, pinned, auto); cur = prim == null ? null : prim.obj;
      if (prim != null && prim.props == null) { Thread.Sleep(250); continue; }
      string key = "none"; var sb = new StringBuilder();
      if (prim != null) {
        var kb = new StringBuilder(); kb.Append(prim.id).Append('|').Append(prim.title).Append('|').Append(prim.artist).Append('|').Append(prim.status).Append('|').Append(N(prim.pos)).Append('|').Append(prim.upd).Append('|').Append(N(prim.rate)).Append('|').Append(prim.dur).Append('|').Append(pinned).Append('|').Append(auto);
        sb.Append("{\"primary\":").Append(J(prim.id)).Append(",\"pinned\":").Append(pinned.Length > 0 && pinned == prim.id ? "true" : "false").Append(",\"sessions\":[");
        for (int i = 0; i < list.Count; i++) {
          var e = list[i]; if (i > 0) sb.Append(',');
          kb.Append(';').Append(e.id).Append(':').Append(e.title).Append(':').Append(e.artist).Append(':').Append(e.status).Append(':').Append(e.mask).Append(':').Append(e.shuf).Append(':').Append(e.rep);
          sb.Append("{\"id\":").Append(J(e.id)).Append(",\"app\":").Append(J(e.app)).Append(",\"title\":").Append(J(e.title)).Append(",\"artist\":").Append(J(e.artist)).Append(",\"status\":").Append(J(e.status))
            .Append(",\"pos\":").Append(N(e.pos)).Append(",\"dur\":").Append(e.dur).Append(",\"upd\":").Append(e.upd).Append(",\"rate\":").Append(N(e.rate)).Append(",\"mask\":").Append(e.mask).Append(",\"shuf\":").Append(e.shuf ? "true" : "false").Append(",\"rep\":").Append(J(e.rep))
            .Append(",\"sys\":").Append(e.sys ? 1 : 0).Append(",\"ps\":").Append(e.ps).Append(",\"lp\":").Append(e.lp).Append('}');
        }
        sb.Append("]}"); key = kb.ToString();
      } else sb.Append("{\"none\":true}");
      if (key != last) { last = key; Write(sb.ToString()); }
      bool artWait = false;
      if (prim != null) {
        string tk = prim.app + "|" + prim.title + "|" + prim.artist;
        if (tk != artKey) { artKey = tk; artTry = 0; artLast = ""; }
        if (artTry >= 0 && artTry < 12) {
          artTry++; string a = Art(prim.props);
          if (a.Length > 0) { artTry = -1; if (a != artLast) { artLast = a; Write("{\"art\":\"" + a + "\",\"key\":" + J(tk) + "}"); } }
          else if (artTry <= 8) artWait = true;
        }
      }
      bool any = false; foreach (var e in list) if (e.status == "Playing") { any = true; break; }
      quiet = any ? 0 : quiet + 1;
      int nap = quiet > 20 ? 30 : 15; if (eco && nap < 40) nap = 40; if (artWait) nap = 2;
      list = null;
      if (Q.IsEmpty && !closed && E.WaitOne(nap * 100) && Q.IsEmpty) { Thread.Sleep(40); E.Reset(); }
    }
  }
}
`;

/** Tham chiếu để csc của .NET Framework 4 hiểu kiểu WinRT (có sẵn trên mọi Windows 10/11). Thiếu tệp nào thì trả undefined: dùng PowerShell. */
export function winrtRefs(env: NodeJS.ProcessEnv = process.env): string[] | undefined {
  const win = env.windir ?? env.SystemRoot ?? "C:\\Windows";
  const net = [join(win, "Microsoft.NET", "Framework64", "v4.0.30319"), join(win, "Microsoft.NET", "Framework", "v4.0.30319")].find((d) => existsSync(join(d, "System.Runtime.WindowsRuntime.dll")));
  if (!net) return undefined;
  const refs = [
    ...["System.Runtime.dll", "System.Runtime.WindowsRuntime.dll", "System.Runtime.InteropServices.WindowsRuntime.dll"].map((f) => join(net, f)),
    ...["Windows.Foundation.winmd", "Windows.Media.winmd", "Windows.Storage.winmd"].map((f) => join(win, "System32", "WinMetadata", f)),
  ];
  return refs.every((f) => existsSync(f)) ? refs.map((f) => `/reference:${f}`) : undefined;
}

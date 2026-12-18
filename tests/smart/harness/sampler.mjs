// Bộ chụp màn hình thường trú (Windows, GDI CopyFromScreen) cho harness đo "island có lọt vào ảnh chụp không" (ux-smart-core).
// Lệnh (mỗi dòng): "ref x y w h" → lưu ảnh tham chiếu; "diff" → chụp lại cùng vùng, đếm điểm ảnh khác tham chiếu (> 40 mỗi kênh).
// Trả "ok" / "d <số điểm khác> <ms chụp+so>". Chỉ ĐỌC màn hình; ảnh không ghi ra đĩa, không rời tiến trình.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Drawing.Imaging; using System.Runtime.InteropServices; using System.Diagnostics; using System.Threading; using System.Collections.Generic; using System.Text;
public static class Cap {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct KbInfo { public uint vk; public uint scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct Msg { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }
  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern int GetMessage(out Msg m, IntPtr hwnd, uint min, uint max);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);
  static readonly Stopwatch G = Stopwatch.StartNew();
  static HookProc obs; static IntPtr obsHook = IntPtr.Zero; static int obsVk = 0; static double obsDown = -1; static double asyncDown = -1;
  static IntPtr OnObs(int code, IntPtr w, IntPtr l) {
    if (code >= 0 && obsVk != 0) { var k = (KbInfo)Marshal.PtrToStructure(l, typeof(KbInfo)); int m = w.ToInt32(); if ((m == 0x100 || m == 0x104) && k.vk == (uint)obsVk && obsDown < 0) obsDown = G.Elapsed.TotalMilliseconds; }
    return CallNextHookEx(obsHook, code, w, l);
  }
  public static string Observe(int vk) {
    obsVk = vk; if (obsHook != IntPtr.Zero) return "ok";
    obs = OnObs;
    var t = new Thread(() => { obsHook = SetWindowsHookEx(13, obs, GetModuleHandle(null), 0); Msg m; while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { } });
    t.IsBackground = true; t.Start(); Thread.Sleep(200); return obsHook != IntPtr.Zero ? "ok" : "err hook";
  }
  static byte[] refb; static int X, Y, W, H;
  static byte[] Grab() {
    using (var bmp = new Bitmap(W, H, PixelFormat.Format32bppArgb)) {
      using (var g = Graphics.FromImage(bmp)) { g.CopyFromScreen(X, Y, 0, 0, new Size(W, H), CopyPixelOperation.SourceCopy); }
      var d = bmp.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
      var b = new byte[d.Stride * H]; Marshal.Copy(d.Scan0, b, 0, b.Length); bmp.UnlockBits(d); return b;
    }
  }
  static int DiffN() {
    var b = Grab(); int n = 0;
    for (int i = 0; i + 2 < b.Length; i += 4) {
      if (Math.Abs(b[i] - refb[i]) > 40 || Math.Abs(b[i+1] - refb[i+1]) > 40 || Math.Abs(b[i+2] - refb[i+2]) > 40) n++;
    }
    return n;
  }
  /** Bấm phím ảo vk (keybd_event) trong khi một luồng khác chụp liên tục. Trả "k inj ret down | t:n t:n ..." (ms, gốc = lúc ngay trước khi bấm). */
  public static string Key(int vk, int preMs, int postMs) {
    var sw = G; var list = new List<double[]>(); bool stop = false; obsDown = -1;
    var spin = new Thread(() => { while (!stop) { if (asyncDown < 0 && (GetAsyncKeyState(vk) & 0x8000) != 0) asyncDown = sw.Elapsed.TotalMilliseconds; } }); asyncDown = -1; spin.Start();
    var th = new Thread(() => { while (!stop) { double t = sw.Elapsed.TotalMilliseconds; int n = DiffN(); lock (list) list.Add(new double[] { t, n }); } });
    th.Start(); Thread.Sleep(preMs);
    double inj = sw.Elapsed.TotalMilliseconds;
    keybd_event((byte)vk, 0, 0, UIntPtr.Zero);
    double ret = sw.Elapsed.TotalMilliseconds;
    Thread.Sleep(40);
    keybd_event((byte)vk, 0, 2, UIntPtr.Zero);
    Thread.Sleep(postMs); stop = true; th.Join(); spin.Join();
    double od = obsDown, ad = asyncDown; var sb = new StringBuilder("k " + (ret - inj).ToString("F1") + " " + (od < 0 ? "-1" : (od - inj).ToString("F1")) + " " + (ad < 0 ? "-1" : (ad - inj).ToString("F1")) + " |");
    lock (list) foreach (var s in list) sb.Append(" " + (s[0] - inj).ToString("F1") + ":" + (int)s[1]);
    return sb.ToString();
  }
  public static string Init() { SetProcessDPIAware(); return "ok"; }
  public static string Ref(int x, int y, int w, int h) { X = x; Y = y; W = w; H = h; refb = Grab(); return "ok"; }
  public static string Diff() {
    var sw = Stopwatch.StartNew(); var b = Grab(); int n = 0;
    for (int i = 0; i + 2 < b.Length; i += 4) {
      if (Math.Abs(b[i] - refb[i]) > 40 || Math.Abs(b[i+1] - refb[i+1]) > 40 || Math.Abs(b[i+2] - refb[i+2]) > 40) n++;
    }
    return "d " + n + " " + sw.ElapsedMilliseconds;
  }
}
'@
[void][Cap]::Init()
[Console]::Out.WriteLine("ready")
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $a = $line.Split([char]32)
  try {
    if ($a[0] -eq "ref") { $r = [Cap]::Ref([int]$a[1], [int]$a[2], [int]$a[3], [int]$a[4]) }
    elseif ($a[0] -eq "diff") { $r = [Cap]::Diff() }
    elseif ($a[0] -eq "observe") { $r = [Cap]::Observe([int]$a[1]) }
    elseif ($a[0] -eq "key") { $r = [Cap]::Key([int]$a[1], [int]$a[2], [int]$a[3]) }
    else { $r = "err" }
  } catch { $r = "err " + $_.Exception.Message }
  [Console]::Out.WriteLine($r)
}
`;

export async function startSampler() {
  const dir = mkdtempSync(join(tmpdir(), "ai-smart-sampler-"));
  const file = join(dir, "sampler.ps1");
  writeFileSync(file, "\ufeff" + PS);
  const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file], { windowsHide: true });
  let buf = ""; const waiters = [];
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (c) => { buf += c; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); waiters.shift()?.(l); } });
  const next = () => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("sampler quá hạn")), 30000); waiters.push((l) => { clearTimeout(t); res(l); }); });
  await next(); // "ready"
  const ask = async (cmd) => { const w = next(); p.stdin.write(cmd + "\n"); return w; };
  return {
    ref: (x, y, w, h) => ask(`ref ${x} ${y} ${w} ${h}`),
    /** Số điểm ảnh khác tham chiếu. */
    async diff() { const r = await ask("diff"); const m = /^d (\d+) (\d+)/.exec(r); if (!m) throw new Error("sampler: " + r); return { n: Number(m[1]), ms: Number(m[2]) }; },
    /** Bấm phím ảo vk khi đang chụp liên tục. {holdMs: thời gian lời gọi keybd_event, downAtMs: lúc phím tới hook quan sát = lúc phím được thả đi (-1 nếu không thấy), samples:[[t,n]]} */
    /** Cài hook quan sát phím vk TRƯỚC khi app cài hook của nó (hook cài sau được gọi trước) để biết lúc phím thật sự được thả đi. */
    observe: (vk) => ask(`observe ${vk}`),
    async key(vk, preMs = 150, postMs = 350) {
      const r = await ask(`key ${vk} ${preMs} ${postMs}`);
      const m = /^k (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) \|(.*)$/.exec(r);
      if (!m) throw new Error("sampler key: " + r.slice(0, 200));
      const samples = m[4].trim().split(/\s+/).filter(Boolean).map((x) => x.split(":").map(Number));
      return { holdMs: Number(m[1]), downAtMs: Number(m[2]), asyncDownAtMs: Number(m[3]), samples };
    },
    stop() { try { p.stdin.end(); } catch { /* đã thoát */ } setTimeout(() => { try { p.kill(); } catch { /* đã thoát */ } rmSync(dir, { recursive: true, force: true }); }, 1500).unref?.(); },
  };
}

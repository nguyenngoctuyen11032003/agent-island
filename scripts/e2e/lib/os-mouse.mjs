// Gửi sự kiện chuột MỨC HỆ ĐIỀU HÀNH (Windows, SendInput) và đo độ trễ (E2E "i-hover").
// Input.dispatchMouseEvent của CDP đi thẳng vào renderer nên KHÔNG đi qua setIgnoreMouseEvents/hit-test của cửa sổ: muốn đo độ trễ
// "con trỏ vào nút → cửa sổ nhận chuột" thì phải di con trỏ thật. Chỉ DI CHUYỂN (không bấm) để không lỡ bấm trúng cửa sổ của người dùng.
//
// Đồng hồ: PowerShell trả số tick Stopwatch (QPC) ngay trước SendInput; `sync()` hiệu chỉnh tick → epoch ms của Node (lấy RTT nhỏ nhất,
// sai số ≲ 1 ms) để so với Date.now() của main/renderer.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class OsMouse {
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public MI mi; }
  [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  public static void MoveTo(int x, int y) {
    int w = GetSystemMetrics(0), h = GetSystemMetrics(1);
    INPUT[] a = new INPUT[1];
    a[0].type = 0; a[0].mi.dx = (int)Math.Round(x * 65535.0 / (w - 1)); a[0].mi.dy = (int)Math.Round(y * 65535.0 / (h - 1));
    a[0].mi.dwFlags = 0x8001; // MOVE | ABSOLUTE
    SendInput(1, a, Marshal.SizeOf(typeof(INPUT)));
  }
  public static string Pos() { POINT p; GetCursorPos(out p); return p.X + " " + p.Y; }
}
"@
[void][OsMouse]::SetProcessDPIAware()
$sw = [System.Diagnostics.Stopwatch]
[Console]::Out.WriteLine("ready " + $sw::Frequency + " " + [OsMouse]::GetSystemMetrics(0) + " " + [OsMouse]::GetSystemMetrics(1))
while (($line = [Console]::In.ReadLine()) -ne $null) {
  $p = $line.Split(' ')
  if ($p[0] -eq 'sync') { [Console]::Out.WriteLine("t " + $p[1] + " " + $sw::GetTimestamp()) }
  elseif ($p[0] -eq 'move') { $t = $sw::GetTimestamp(); [OsMouse]::MoveTo([int]$p[2], [int]$p[3]); [Console]::Out.WriteLine("m " + $p[1] + " " + $t) }
  elseif ($p[0] -eq 'pos') { [Console]::Out.WriteLine("p " + [OsMouse]::Pos()) }
  elseif ($p[0] -eq 'quit') { break }
}
`;

export const osMouseSupported = () => process.platform === "win32";

export async function startOsMouse() {
  if (!osMouseSupported()) throw new Error("os-mouse chỉ hỗ trợ Windows");
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "-"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const waiters = new Map(); // khóa "t:id" / "m:id" / "p" / "ready" → resolve
  let freq = 1e7, screenW = 0, screenH = 0, errText = "";
  child.stderr.on("data", (d) => { errText = (errText + d).slice(-2000); });
  const rl = createInterface({ input: child.stdout });
  const take = (k, v) => { const f = waiters.get(k); if (f) { waiters.delete(k); f(v); } };
  rl.on("line", (l) => {
    const p = l.trim().split(" ");
    if (p[0] === "ready") { freq = Number(p[1]); screenW = Number(p[2]); screenH = Number(p[3]); take("ready", true); }
    else if (p[0] === "t") take("t:" + p[1], BigInt(p[2]));
    else if (p[0] === "m") take("m:" + p[1], BigInt(p[2]));
    else if (p[0] === "p") take("p", { x: Number(p[1]), y: Number(p[2]) });
  });
  const wait = (k, ms = 15000) => new Promise((res, rej) => { waiters.set(k, res); setTimeout(() => { if (waiters.delete(k)) rej(new Error("PowerShell không trả lời: " + k + " " + errText)); }, ms); });
  child.stdin.write(PS + "\n");
  await wait("ready", 30000);
  let seq = 0;
  const send = (s) => child.stdin.write(s + "\n");

  // Hiệu chỉnh: tick QPC ↔ epoch ms của Node. offset: epochMs = tickMs + offset.
  let offset = 0;
  const sync = async (n = 12) => {
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const id = ++seq; const w = wait("t:" + id);
      const a = performance.timeOrigin + performance.now();
      send("sync " + id);
      const tk = await w;
      const b = performance.timeOrigin + performance.now();
      if (b - a < best) { best = b - a; offset = (a + b) / 2 - Number(tk) * 1000 / freq; }
    }
    return best;
  };
  const rtt = await sync();
  return {
    screenW, screenH, rttMs: rtt,
    /** Di con trỏ thật tới (x, y) pixel vật lý; trả epoch ms (đồng hồ Node/Chromium) ngay trước SendInput. */
    async move(x, y) {
      const id = ++seq; const w = wait("m:" + id);
      send(`move ${id} ${Math.round(x)} ${Math.round(y)}`);
      const tk = await w;
      return Number(tk) * 1000 / freq + offset;
    },
    async pos() { const w = wait("p"); send("pos"); return w; },
    resync: sync,
    close() { try { send("quit"); } catch { /* đã đóng */ } setTimeout(() => child.kill(), 500).unref?.(); },
  };
}

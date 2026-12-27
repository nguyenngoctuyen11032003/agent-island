/**
 * Chạy C# THẬT của helper (PowerShell + Add-Type) nhưng mọi hàm Win32 động tới chuột, bàn phím, cửa sổ trước nhất đều được thay bằng bản GIẢ ghi nhật ký:
 * kiểm được thứ tự nhấn/di/nhả, nhịp, phát hiện người dùng… mà KHÔNG chạm máy đang dùng. Nếu còn sót một hàm thật nào thì từ chối chạy.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CU_HELPER_SCRIPT } from "../../src/main/cu/helper-script";
import { openHelper, type HelperClient, type Transport } from "../../src/main/cu/helper";

const STUBS: Record<string, string> = {
  SendInput: `static uint SendInput(uint n, INPUT[] a, int size) { foreach (var i in a) { if (i.type == 0) { uint f = i.u.mi.dwFlags;
      if ((f & 0x8000) != 0) { Drift(); prevX = sx; prevY = sy; sx = VX() + (int)((long)i.u.mi.dx * VW() / 65536); sy = VY() + (int)((long)i.u.mi.dy * VH() / 65536); lagAt = Clock(); L("m"); }
      else if ((f & 0x2) != 0) L("Dl"); else if ((f & 0x4) != 0) L("Ul"); else if ((f & 0x8) != 0) L("Dr"); else if ((f & 0x10) != 0) L("Ur"); else L("b" + f); }
    else { if ((i.u.ki.dwFlags & 2) != 0) kd.Remove(i.u.ki.wVk); else kd.Add(i.u.ki.wVk); LK(i.u.ki.wVk, i.u.ki.wScan, i.u.ki.dwFlags); } }
    tick = GetTickCount(); if (fgAfter > 0 && --fgAfter == 0) fg = fgNext; return n; }`,
  SetCursorPos: `static bool SetCursorPos(int x, int y) { Drift(); sx = x; sy = y; prevX = x; prevY = y; L("s"); return true; }`,
  GetCursorPos: `static bool GetCursorPos(out POINT p) { Drift(); p = new POINT(); bool old = lag > 0 && Clock() - lagAt < lag; p.x = old ? prevX : sx; p.y = old ? prevY : sy; return true; }`,
  GetLastInputInfo: `static bool GetLastInputInfo(ref LASTINPUTINFO i) { Drift(); i.dwTime = tick; return true; }`,
  GetAsyncKeyState: `static short GetAsyncKeyState(int vk) { return vk == btnVk || kd.Contains(vk) ? unchecked((short)0x8000) : (short)0; }`,
  GetSystemMetrics: `static int GetSystemMetrics(int i) { return i == 76 ? mx : i == 77 ? my : i == 78 ? mw : i == 79 ? mh : 0; }`,
  GetForegroundWindow: `static IntPtr GetForegroundWindow() { return new IntPtr(fg); }`,
  SetForegroundWindow: `static bool SetForegroundWindow(IntPtr h) { log.Append("F " + h + ";"); fg = h.ToInt64(); return true; }`,
  WindowFromPoint: `static IntPtr WindowFromPoint(POINT p) { return new IntPtr(over != 0 ? over : fg); }`,
  GetAncestor: `static IntPtr GetAncestor(IntPtr h, uint f) { return h; }`,
  IsWindow: `static bool IsWindow(IntPtr h) { return true; }`,
  IsIconic: `static bool IsIconic(IntPtr h) { return false; }`,
  ShowWindowAsync: `static bool ShowWindowAsync(IntPtr h, int c) { log.Append("W;"); return true; }`,
  BringWindowToTop: `static bool BringWindowToTop(IntPtr h) { return true; }`,
  AttachThreadInput: `static bool AttachThreadInput(uint a, uint b, bool f) { return true; }`,
  keybd_event: `static void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra) { LK(vk, scan, flags); tick = GetTickCount(); }`,
};
const SIM = `
  static HashSet<int> kd = new HashSet<int>();
  static StringBuilder log = new StringBuilder(); static int sx = 500, sy = 500, prevX = 500, prevY = 500, mx = 0, my = 0, mw = 1920, mh = 1080, btnVk = 0, lag = 0, fgAfter = 0; static uint tick = GetTickCount();
  static long fg = 100, over = 0, fgNext = 0; static double uvx = 0, uvy = 0, ut = 0, lagAt = -1e9, fx = 0, fy = 0; static System.Diagnostics.Stopwatch sw = System.Diagnostics.Stopwatch.StartNew();
  static double Clock() { return sw.Elapsed.TotalMilliseconds; }
  static void L(string k) { log.Append(k + " " + sx + " " + sy + " " + (int)Clock() + ";"); }
  // Phím ghi kèm giờ hệ thống (ms từ 1970, cùng đồng hồ với Date.now() của Node). tell = 1: báo sự kiện "go" ở phím kế tiếp để test biết helper đã thật sự bắt đầu gõ.
  static bool tell = false;
  static void LK(int vk, int scan, uint flags) { log.Append("k " + vk + " " + scan + " " + flags + " " + (DateTime.UtcNow.Ticks - 621355968000000000L) / 10000 + ";"); if (tell) { tell = false; Console.Out.WriteLine("!\tgo"); } }
  static void Drift() { if (uvx == 0 && uvy == 0) return; double now = Clock(), d = now - ut; ut = now; fx += uvx * d; fy += uvy * d; int ix = (int)fx, iy = (int)fy; if (ix != 0 || iy != 0) { fx -= ix; fy -= iy; sx += ix; sy += iy; prevX += ix; prevY += iy; tick = GetTickCount(); } }
  public static string SimSet(string k, string v) { long n = long.Parse(v);
    if (k == "x") { sx = prevX = (int)n; tick = GetTickCount(); } else if (k == "y") { sy = prevY = (int)n; tick = GetTickCount(); } else if (k == "key") tick = GetTickCount(); else if (k == "btn") btnVk = (int)n; else if (k == "lag") lag = (int)n;
    else if (k == "fg") fg = n; else if (k == "over") over = n; else if (k == "fgnext") fgNext = n; else if (k == "fgafter") fgAfter = (int)n; else if (k == "uvx") { ut = Clock(); uvx = n / 1000.0; } else if (k == "tell") tell = n != 0; else if (k == "mx") mx = (int)n; else if (k == "mw") mw = (int)n; else throw new Exception("sim"); return "{\\"ok\\":true}"; }
  public static string SimLog() { var s = log.ToString(); log.Clear(); return "{\\"ok\\":true,\\"log\\":\\"" + s + "\\"}"; }
`;

export function simScript(): string {
  let s = CU_HELPER_SCRIPT;
  for (const [name, stub] of Object.entries(STUBS)) {
    const re = new RegExp(`\\[DllImport\\([^\\n]*\\)\\] static extern \\w+ ${name}\\([^\\n]*\\);`);
    if (!re.test(s)) throw new Error(`Không thấy khai báo ${name} để thay`);
    s = s.replace(re, () => stub);
  }
  s = s.replace("static uint selfPid = 0;", () => `${SIM}\n  static uint selfPid = 0;`).replace("'ping' {", () => "'simset' { $r = [CU]::SimSet($a[2], $a[3]) }\n      'simlog' { $r = [CU]::SimLog() }\n      'ping' {");
  const cu = s.slice(0, s.indexOf("public static class CUCap"));
  for (const m of cu.matchAll(/static extern \w+ (\w+)\(/g)) if (m[1]! in STUBS || /Input|Cursor|keybd|mouse_event|PostMessage|SendMessage|SetWindow|SetFocus|SetActive/i.test(m[1]!.replace("AttachThreadInput", "").replace("OpenInputDesktop", ""))) throw new Error(`Còn hàm thật: ${m[1]}`);
  return s;
}

export interface Ev { k: string; x: number; y: number; t: number }
/** Một cú nhấn/nhả phím; `t` = giờ hệ thống (ms), so thẳng được với Date.now(). */
export interface KeyEv { vk: number; scan: number; up: boolean; t: number }
export interface Sim { h: HelperClient; /** Đóng đường vào như khi Agent Island chết đột ngột (KHÔNG gửi lệnh dừng nào); trả thời gian tới lúc tiến trình tự thoát (ms). */ hangUp(): Promise<number>; set(k: string, v: number): Promise<void>; log(): Promise<{ raw: string; mouse: Ev[]; keys: KeyEv[] }>; close(): Promise<void> }

export async function startSim(): Promise<Sim> {
  const dir = mkdtempSync(join(tmpdir(), "ai-cusim-"));
  const file = join(dir, "sim.ps1");
  writeFileSync(file, "\ufeff" + simScript());
  const p = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file], { windowsHide: true });
  let err = ""; p.stderr.on("data", (d) => { err += String(d); }); p.stdin.on("error", () => undefined);
  let buf = ""; const lines: Array<(l: string) => void> = [];
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (c: string) => { buf += c; let i: number; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) for (const f of lines) f(l); } });
  const tr: Transport = { write: (l) => { p.stdin.write(l); }, onLine: (cb) => { lines.push(cb); }, onExit: (cb) => { p.on("exit", () => cb()); }, kill: () => { p.stdin.end(); } };
  const h = await openHelper({ transport: tr, readyTimeoutMs: 40_000 }).catch((e) => { throw new Error(`${(e as Error).message}\n${err.slice(0, 1500)}`); });
  await h.call("init", [process.pid], 20_000);
  return {
    h,
    set: async (k, v) => { const r = await h.call("simset", [k, v]); if (!r.ok) throw new Error(`simset ${k}`); },
    log: async () => {
      const raw = String((await h.call("simlog")).log); const mouse: Ev[] = [], keys: KeyEv[] = [];
      for (const e of raw.split(";")) { const q = e.split(" "); if (q[0] === "k") keys.push({ vk: +q[1]!, scan: +q[2]!, up: (+q[3]! & 2) !== 0, t: +q[4]! }); else if (q.length === 4) mouse.push({ k: q[0]!, x: +q[1]!, y: +q[2]!, t: +q[3]! }); }
      return { raw, mouse, keys };
    },
    hangUp: () => { const t0 = Date.now(); return new Promise<number>((r) => { p.on("exit", () => r(Date.now() - t0)); p.stdin.end(); }); },
    close: async () => { if (p.exitCode !== null) { rmSync(dir, { recursive: true, force: true }); return; } const gone = new Promise<void>((r) => p.on("exit", () => r())); h.close(); const t = setTimeout(() => p.kill(), 3000); await gone; clearTimeout(t); rmSync(dir, { recursive: true, force: true }); },
  };
}

import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ClipForeground } from "./types";

/**
 * Tên tiến trình đã đặt nội dung vào clipboard (vd "KeePass.exe") để gắn nguồn cho bản copy và loại trừ trình quản lý mật khẩu.
 * Hỏi CHỦ clipboard trước: app thăm dò mỗi 1,5 giây trở lên nên lúc thấy bản copy người dùng thường đã chuyển sang cửa sổ khác; ứng dụng
 * không khai chủ (hoặc đã đóng) thì mới lấy cửa sổ đang ở tiền cảnh.
 * Chỉ trả TÊN tệp thực thi (không đường dẫn, không tiêu đề cửa sổ). Một tiến trình PowerShell thường trú dựng LƯỜI khi cần
 * (lần đầu có bản copy mới) và tự thoát sau `idleMs` không dùng, nên khi rảnh không tốn gì. Giao thức một dòng như input/foreground-win.ts:
 *   vào: "<id>\tapp"   ra: "<id>\t<tên.exe>"  (rỗng = không biết)
 * An toàn: chỉ GetClipboardOwner/GetForegroundWindow (không đọc nội dung) + OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) + QueryFullProcessImageName; không đọc bộ nhớ/inject.
 */
export const APP_SCRIPT = String.raw`
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class CF {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint f, StringBuilder s, ref int n);
  [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
  public static string App() { string a = NameOf(GetClipboardOwner()); return a != "" ? a : NameOf(GetForegroundWindow()); }
  static string NameOf(IntPtr w) {
    if (w == IntPtr.Zero) return "";
    uint pid; GetWindowThreadProcessId(w, out pid); if (pid == 0) return "";
    IntPtr p = OpenProcess(0x1000, false, pid); if (p == IntPtr.Zero) return "";
    try {
      var sb = new StringBuilder(520); int n = sb.Capacity;
      if (!QueryFullProcessImageName(p, 0, sb, ref n)) return "";
      string path = sb.ToString(); int i = path.LastIndexOf('\\');
      return i >= 0 ? path.Substring(i + 1) : path;
    } finally { CloseHandle(p); }
  }
}
"@
[Console]::Out.WriteLine("ready")
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $a = $line.Split([char]9)
  try { switch ($a[1]) { "app" { $r = [CF]::App() } "ping" { $r = "pong" } default { $r = "" } } } catch { $r = "" }
  [Console]::Out.WriteLine($a[0] + [char]9 + $r)
}
`;

export interface ClipForegroundOptions {
  /** Thư mục ghi script (dataDir). */
  dir: string;
  platform?: NodeJS.Platform;
  spawn?: typeof nodeSpawn;
  /** Chờ trả lời tối đa (ms) khi tiến trình đã sẵn sàng. Mặc định 1500. */
  timeoutMs?: number;
  /** Chờ tối đa (ms) khi tiến trình vừa dựng, còn phải nạp PowerShell và biên dịch C#. Mặc định 6000. */
  coldTimeoutMs?: number;
  /** Tự thoát sau chừng này không dùng (ms). Mặc định 3 phút. */
  idleMs?: number;
}

/** Chuẩn hóa một dòng trả lời thành tên tiến trình an toàn (chỉ tên tệp, ≤ 80 ký tự, không ký tự điều khiển). */
export function cleanAppName(s: string): string | undefined {
  const n = (s.trim().split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 80);
  return n || undefined;
}

export function createClipForegroundApp(o: ClipForegroundOptions): ClipForeground & { stop(): void } {
  const platform = o.platform ?? process.platform;
  const spawn = o.spawn ?? nodeSpawn;
  const timeoutMs = o.timeoutMs ?? 1500;
  const coldMs = o.coldTimeoutMs ?? (o.timeoutMs ?? 6000);
  const idleMs = o.idleMs ?? 180_000;
  if (platform !== "win32") return { appName: async () => undefined, stop() {} };

  let worker: ChildProcessWithoutNullStreams | null = null;
  let buf = "";
  let ready = false;
  let nextId = 1;
  let idleTimer: NodeJS.Timeout | undefined;
  let scriptFile: string | undefined;
  const pending = new Map<number, (v: string | undefined) => void>();
  const failAll = () => { for (const [, f] of pending) f(undefined); pending.clear(); };

  function stop(): void {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = undefined; }
    const w = worker;
    worker = null;
    if (w) { try { w.stdin.end(); } catch { /* bỏ qua */ } try { w.kill(); } catch { /* bỏ qua */ } }
    failAll();
  }
  function getWorker(): ChildProcessWithoutNullStreams {
    if (worker && worker.exitCode === null && !worker.stdin.destroyed) return worker;
    if (!scriptFile) {
      mkdirSync(o.dir, { recursive: true });
      scriptFile = join(o.dir, "clip-fg.ps1");
      writeFileSync(scriptFile, "\ufeff" + APP_SCRIPT); // BOM để PowerShell 5.1 đọc UTF-8
    }
    buf = "";
    ready = false;
    const w = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptFile], { windowsHide: true });
    w.stdout.setEncoding("utf8");
    w.stdout.on("data", (d: string) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, "");
        buf = buf.slice(i + 1);
        if (worker === w) ready = true;
        const t = line.indexOf("\t");
        if (t <= 0) continue;
        const id = Number(line.slice(0, t));
        const f = Number.isInteger(id) ? pending.get(id) : undefined;
        if (f) { pending.delete(id); f(line.slice(t + 1)); }
      }
    });
    w.stderr.on("data", () => {});
    w.on("error", () => {});
    w.stdin.on("error", () => {});
    w.on("close", () => { if (worker === w) { worker = null; failAll(); } });
    worker = w;
    return w;
  }
  const bump = () => { if (idleTimer) clearTimeout(idleTimer); idleTimer = setTimeout(stop, idleMs); idleTimer.unref?.(); };

  return {
    appName(): Promise<string | undefined> {
      return new Promise((resolve) => {
        let w: ChildProcessWithoutNullStreams;
        try { w = getWorker(); } catch { return resolve(undefined); }
        bump();
        const id = nextId++;
        const timer = setTimeout(() => { pending.delete(id); resolve(undefined); }, ready ? timeoutMs : coldMs);
        timer.unref?.();
        pending.set(id, (v) => { clearTimeout(timer); resolve(v ? cleanAppName(v) : undefined); });
        try { w.stdin.write(`${id}\tapp\n`); } catch { pending.delete(id); clearTimeout(timer); resolve(undefined); }
      });
    },
    stop,
  };
}

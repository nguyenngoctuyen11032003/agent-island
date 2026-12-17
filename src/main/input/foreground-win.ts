import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Đọc và trả cửa sổ foreground của Windows cho chế độ "tập trung vào island" (focus-mode.ts). Electron không có API
 * lấy HWND của cửa sổ foreground nên dùng một tiến trình PowerShell sống lâu (kiểu C# biên dịch một lần), giao thức một dòng:
 *   vào:  "<id>\tfg"            ra: "<id>\t<hwnd>"   (0 = không có)
 *   vào:  "<id>\traise\t<hwnd>" ra: "<id>\tok" | "fail" | "gone"
 * Có id để một câu trả lời đến muộn (sau khi bên gọi đã bỏ cuộc vì quá hạn) không bị ghép nhầm vào yêu cầu khác.
 *
 * "raise" chạy khi island đang là cửa sổ foreground, nên thường được phép gọi SetForegroundWindow thẳng; nếu Windows vẫn chặn
 * thì gắn tạm vào luồng của cửa sổ foreground (AttachThreadInput), và chỉ khi cả hai đều thất bại mới dùng mẹo nhấn/nhả Alt
 * (giống src/platform/windows.ts). Không bao giờ tự mở cửa sổ đang thu nhỏ (cửa sổ ở foreground lúc vào chế độ thì không thu nhỏ).
 */
export const FG_SCRIPT = String.raw`
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class F {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  public static long Fg() { return GetForegroundWindow().ToInt64(); }
  public static string Raise(long hv) {
    var h = new IntPtr(hv);
    if (!IsWindow(h)) return "gone";
    if (SetForegroundWindow(h) && GetForegroundWindow() == h) return "ok";
    uint pid; uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    uint me = GetCurrentThreadId();
    bool att = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
    try { BringWindowToTop(h); SetForegroundWindow(h); }
    finally { if (att) AttachThreadInput(me, fg, false); }
    if (GetForegroundWindow() == h) return "ok";
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(h);
    return GetForegroundWindow() == h ? "ok" : "fail";
  }
}
"@
[Console]::Out.WriteLine("ready")
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $a = $line.Split([char]9)
  $id = $a[0]
  try {
    switch ($a[1]) {
      "fg" { $r = [string][F]::Fg() }
      "raise" { $r = [F]::Raise([long]$a[2]) }
      "ping" { $r = "pong" }
      default { $r = "error" }
    }
  } catch { $r = "error" }
  [Console]::Out.WriteLine($id + [char]9 + $r)
}
`;

export interface ForegroundTracker {
  /** HWND của cửa sổ foreground; null nếu không đọc được / không phải Windows. */
  current(): Promise<number | null>;
  raise(hwnd: number): Promise<boolean>;
  /** Dựng sẵn tiến trình để lần đầu bấm phím tắt cũng nhanh. */
  prewarm(): void;
  stop(): void;
}

export interface ForegroundOptions {
  /** Thư mục ghi script (dataDir). */
  dir: string;
  platform?: NodeJS.Platform;
  spawn?: typeof nodeSpawn;
  timeoutMs?: number;
}

/** Phân tích một dòng trả lời "<id>\t<giá trị>"; null nếu không đúng dạng. */
export function parseReply(line: string): { id: number; value: string } | null {
  const i = line.indexOf("\t");
  if (i <= 0) return null;
  const id = Number(line.slice(0, i));
  return Number.isInteger(id) && id > 0 ? { id, value: line.slice(i + 1).trim() } : null;
}

export function createForegroundTracker(o: ForegroundOptions): ForegroundTracker {
  const platform = o.platform ?? process.platform;
  const spawn = o.spawn ?? nodeSpawn;
  const timeoutMs = o.timeoutMs ?? 1500;
  if (platform !== "win32") return { current: async () => null, raise: async () => false, prewarm() {}, stop() {} };

  let worker: ChildProcessWithoutNullStreams | null = null;
  let buf = "";
  let nextId = 1;
  const pending = new Map<number, (v: string | null) => void>();
  let scriptFile: string | undefined;

  const failAll = () => { for (const [, f] of pending) f(null); pending.clear(); };
  function getWorker(): ChildProcessWithoutNullStreams {
    if (worker && worker.exitCode === null && !worker.stdin.destroyed) return worker;
    if (!scriptFile) {
      mkdirSync(o.dir, { recursive: true });
      scriptFile = join(o.dir, "input-fg.ps1");
      writeFileSync(scriptFile, "\ufeff" + FG_SCRIPT); // BOM để PowerShell 5.1 đọc UTF-8
    }
    buf = "";
    const w = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptFile], { windowsHide: true });
    w.stdout.setEncoding("utf8");
    w.stdout.on("data", (d: string) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const r = parseReply(line);
        if (r) { const f = pending.get(r.id); if (f) { pending.delete(r.id); f(r.value); } }
      }
    });
    w.stderr.on("data", () => {});
    w.on("error", () => {});
    w.stdin.on("error", () => {});
    w.on("close", () => { if (worker === w) { worker = null; failAll(); } });
    worker = w;
    return w;
  }

  function ask(cmd: string): Promise<string | null> {
    return new Promise((resolve) => {
      let w: ChildProcessWithoutNullStreams;
      try { w = getWorker(); } catch { return resolve(null); }
      const id = nextId++;
      const timer = setTimeout(() => { pending.delete(id); resolve(null); }, timeoutMs);
      pending.set(id, (v) => { clearTimeout(timer); resolve(v); });
      try { w.stdin.write(`${id}\t${cmd}\n`); } catch { pending.delete(id); clearTimeout(timer); resolve(null); }
    });
  }

  return {
    async current() {
      const v = await ask("fg");
      const n = v === null ? NaN : Number(v);
      return Number.isInteger(n) && n > 0 ? n : null;
    },
    async raise(hwnd) {
      if (!Number.isInteger(hwnd) || hwnd <= 0) return false;
      return (await ask(`raise\t${hwnd}`)) === "ok";
    },
    prewarm() { try { getWorker().stdin.write(`${nextId++}\tping\n`); } catch { /* bỏ qua */ } },
    stop() { try { worker?.kill(); } catch { /* bỏ qua */ } worker = null; failAll(); },
  };
}

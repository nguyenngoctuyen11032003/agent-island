import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/**
 * Probe C# biên dịch sẵn bằng csc.exe của .NET Framework 4 (có trên mọi Windows 10/11): exe `winexe` ~15 MB RAM, không conhost,
 * thay cho tiến trình PowerShell (~58 MB private + conhost ~8 MB) chạy cùng mã. Biên dịch một lần ở nền, lưu theo băm nội dung;
 * lúc chưa có exe (hoặc csc lỗi) thì dùng đường PowerShell cũ, KHÔNG bao giờ chặn khởi động. Electron-free.
 */
export function cscPath(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (process.platform !== "win32") return undefined;
  const win = env.windir ?? env.SystemRoot ?? "C:\\Windows";
  for (const d of ["Framework64", "Framework"]) {
    const p = join(win, "Microsoft.NET", d, "v4.0.30319", "csc.exe");
    if (existsSync(p)) return p;
  }
  return undefined;
}

export const exeNameFor = (prefix: string, source: string): string => `${prefix}-${createHash("sha256").update(source).digest("hex").slice(0, 10)}.exe`;

/**
 * Chạy mồi exe VỪA biên dịch rồi mới giao cho app. Lần chạy đầu của một exe lạ bị phần mềm diệt virus quét ngay trong CreateProcess, mà `spawn` của Node là
 * lệnh đồng bộ: luồng chính đứng hình suốt lúc quét (đo được 70 ms – 2 s). Để cmd.exe chạy nó trước: phần chờ quét nằm ở tiến trình cmd, app không đứng.
 * Exe đọc stdin từ NUL (hết ngay) nên tự thoát. Mồi hỏng hay quá giờ thì vẫn đi tiếp như cũ. Chỉ truyền TÊN tệp (đường dẫn có dấu, &, % không qua cmd).
 */
export function primeExe(exe: string, args: readonly string[], done: () => void): void {
  const cmd = join(process.env.windir ?? process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe");
  try { execFile(cmd, ["/d", "/c", `.\\${basename(exe)}`, ...args, "<nul"], { cwd: dirname(exe), windowsHide: true, windowsVerbatimArguments: true, timeout: 30_000 }, () => done()); } catch { done(); }
}

const inflight = new Set<string>();
/** Người chờ exe biên dịch xong (đổi từ PowerShell sang exe ngay trong phiên này). Biên dịch lỗi thì bỏ, không gọi. */
const waiting = new Map<string, Array<(exe: string) => void>>();

/** Đường dẫn exe nếu đã có; chưa có thì lên lịch biên dịch nền (một lần) và trả undefined, xong thì gọi `onReady`. */
export function nativeProbeExe(dir: string, prefix: string, source: string, log?: (m: string) => void, extraArgs: readonly string[] = [], onReady?: (exe: string) => void): string | undefined {
  const exe = join(dir, exeNameFor(prefix, source));
  if (existsSync(exe)) return exe;
  if (onReady && (inflight.has(exe) || cscPath())) waiting.set(exe, [...(waiting.get(exe) ?? []), onReady]);
  if (inflight.has(exe)) return undefined;
  const csc = cscPath();
  if (!csc) return undefined;
  inflight.add(exe);
  try {
    mkdirSync(dir, { recursive: true });
    const cs = join(dir, `${prefix}.build.cs`);
    const tmp = join(dir, `${prefix}.build.exe`);
    writeFileSync(cs, source, "utf8");
    // Hoãn một nhịp: không tranh CPU với lúc khởi động.
    setTimeout(() => {
      execFile(csc, ["/nologo", "/target:winexe", "/optimize+", "/debug-", ...extraArgs, `/out:${tmp}`, cs], { windowsHide: true, timeout: 60_000 }, (err) => {
        if (err) { inflight.delete(exe); waiting.delete(exe); }
        try { rmSync(cs, { force: true }); } catch { /* bỏ qua */ }
        if (err) { log?.(`[native-probe] csc lỗi: ${err.message.slice(0, 200)}`); try { rmSync(tmp, { force: true }); } catch { /* */ } return; }
        try {
          renameSync(tmp, exe);
          for (const f of readdirSync(dir)) if (f.startsWith(`${prefix}-`) && f.endsWith(".exe") && f !== exeNameFor(prefix, source)) { try { rmSync(join(dir, f), { force: true }); } catch { /* đang chạy */ } }
        } catch (e) { inflight.delete(exe); waiting.delete(exe); log?.(`[native-probe] không lưu được exe: ${(e as Error).message}`); return; }
        primeExe(exe, [], () => {
          inflight.delete(exe);
          const ready = waiting.get(exe) ?? []; waiting.delete(exe);
          for (const f of ready) { try { f(exe); } catch (e) { log?.(`[native-probe] ${(e as Error).message}`); } }
        });
      }).on("error", () => { inflight.delete(exe); waiting.delete(exe); });
    }, 8000).unref?.();
  } catch (e) { inflight.delete(exe); waiting.delete(exe); log?.(`[native-probe] ${(e as Error).message}`); }
  return undefined;
}

/**
 * Cài Microsoft Visual C++ 2015–2022 (x64) khi bộ nhận dạng giọng nói không chạy được vì thiếu thư viện.
 *
 * CHỈ gọi từ cú bấm của người dùng (voice.ts: repair()), không bao giờ từ việc tự tải nền. Trình cài tải từ liên kết chính thức của Microsoft,
 * phải có chữ ký Authenticode hợp lệ của "Microsoft Corporation" mới được chạy; Windows hỏi quyền quản trị (UAC) trước khi cài.
 */
import { execFile, spawn } from "node:child_process";
import { createWriteStream, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { formatExit, type RepairProblem, type RepairStep } from "../../core/voice-runtime";

export const VCREDIST_URL = "https://aka.ms/vs/17/release/vc_redist.x64.exe";
export const VCREDIST_ARGS = ["/install", "/passive", "/norestart"];
/** Không nhận thêm byte nào trong ngần này thì bỏ tải. */
const STALL_MS = 60_000;
const INSTALL_TIMEOUT_MS = 15 * 60_000;

export interface Signature { status: string; subject: string }
export type VcRedistResult = { ok: true; reboot: boolean } | { ok: false; problem: Extract<RepairProblem, "download" | "signature" | "cancelled" | "install">; code?: string };
export interface VcRedistDeps {
  download?: (url: string, dest: string, onPct: (pct: number) => void) => Promise<void>;
  signature?: (file: string) => Promise<Signature>;
  run?: (file: string, args: string[]) => Promise<number>;
  tmpRoot?: string;
}

export const signedByMicrosoft = (s: Signature): boolean =>
  s.status === "Valid" && /(^|,\s*)CN=Microsoft Corporation(,|$)/.test(s.subject) && /(^|,\s*)O=Microsoft Corporation(,|$)/.test(s.subject);

async function download(url: string, dest: string, onPct: (pct: number) => void): Promise<void> {
  const stop = new AbortController();
  let stall = setTimeout(() => stop.abort(), STALL_MS);
  try {
    const r = await fetch(url, { redirect: "follow", headers: { "user-agent": "agent-island" }, signal: stop.signal });
    if (!r.ok || !r.body || (r.url && !r.url.startsWith("https://"))) throw new Error(`Tải thất bại (${r.status})`);
    const total = Number(r.headers.get("content-length") ?? 0);
    let done = 0;
    const src = Readable.fromWeb(r.body as never);
    src.on("data", (c: Buffer) => {
      clearTimeout(stall); stall = setTimeout(() => stop.abort(), STALL_MS);
      done += c.length; if (total) onPct(Math.round((done / total) * 100));
    });
    await pipeline(src, createWriteStream(dest), { signal: stop.signal });
  } finally { clearTimeout(stall); }
}

/** Lệnh hằng: đường dẫn tệp đi qua biến môi trường, không bao giờ ghép vào lệnh (tests/security/code-scan.test.ts). */
const SCRIPT = "$s = Get-AuthenticodeSignature -LiteralPath $env:AGENT_ISLAND_VERIFY_FILE; @{ status = [string]$s.Status; subject = [string]$s.SignerCertificate.Subject } | ConvertTo-Json -Compress";

function signature(file: string): Promise<Signature> {
  const root = process.env.SystemRoot ?? "C:\\Windows";
  // PSModulePath thừa hưởng từ PowerShell 7 làm Windows PowerShell 5.1 không nạp được Get-AuthenticodeSignature: bỏ đi để nó dùng mặc định.
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== "psmodulepath"));
  env.AGENT_ISLAND_VERIFY_FILE = file;
  return new Promise((res, rej) => {
    execFile(join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", SCRIPT], { env, windowsHide: true, timeout: 60_000 }, (e, out) => {
      if (e) { rej(e); return; }
      try { const j = JSON.parse(String(out).trim()) as Partial<Signature>; res({ status: String(j.status ?? ""), subject: String(j.subject ?? "") }); }
      catch (err) { rej(err as Error); }
    });
  });
}

/** Không ẩn cửa sổ: /passive cần hiện thanh tiến độ. Quá hạn thì chỉ thôi chờ, không giết trình cài giữa chừng. */
function run(file: string, args: string[]): Promise<number> {
  return new Promise((res, rej) => {
    const c = spawn(file, args, { stdio: "ignore", windowsHide: false });
    const t = setTimeout(() => res(-1), INSTALL_TIMEOUT_MS);
    t.unref?.();
    c.on("error", (e) => { clearTimeout(t); rej(e); });
    c.on("close", (code) => { clearTimeout(t); res(code ?? -1); });
  });
}

/** 0 = xong; 3010/1641 = xong, cần khởi động lại; 1638 = đã có bản mới hơn. 1602/1223/0x800704C7 = người dùng không cho. */
const OK = new Set([0, 1638]), REBOOT = new Set([3010, 1641]), CANCELLED = new Set([1602, 1223, 0x800704c7]);

export async function installVcRedist(onStep: (step: RepairStep, pct: number) => void, deps: VcRedistDeps = {}): Promise<VcRedistResult> {
  const dir = mkdtempSync(join(deps.tmpRoot ?? tmpdir(), "agent-island-vcrt-"));
  const file = join(dir, "vc_redist.x64.exe");
  try {
    onStep("download", 0);
    try { await (deps.download ?? download)(VCREDIST_URL, file, (pct) => onStep("download", pct)); }
    catch { return { ok: false, problem: "download" }; }
    onStep("verify", 0);
    try { if (!signedByMicrosoft(await (deps.signature ?? signature)(file))) return { ok: false, problem: "signature" }; }
    catch { return { ok: false, problem: "signature" }; }
    onStep("install", 0);
    let exit: number;
    try { exit = (await (deps.run ?? run)(file, VCREDIST_ARGS)) >>> 0; }
    catch (e) { return { ok: false, problem: "install", code: (e as NodeJS.ErrnoException).code ?? "spawn" }; }
    if (OK.has(exit)) return { ok: true, reboot: false };
    if (REBOOT.has(exit)) return { ok: true, reboot: true };
    return CANCELLED.has(exit) ? { ok: false, problem: "cancelled" } : { ok: false, problem: "install", code: formatExit(exit) };
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* trình cài còn giữ tệp: Windows tự dọn %TEMP% sau */ }
  }
}

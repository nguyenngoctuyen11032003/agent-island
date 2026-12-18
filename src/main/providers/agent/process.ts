import { execFile, spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { redact } from "../../../core/redact";
import { killTree, stripAnsi } from "../spawn";

/**
 * Tiến trình con DÀI HẠN của chế độ làm việc (claude/codex): stdin MỞ để gửi tin tiếp theo và trả lời duyệt quyền (control_response).
 * Khác providers/spawn.ts (runLines đóng stdin ngay). Dùng lại killTree (taskkill /T /F theo PID: giết cả cây) và stripAnsi.
 *  - spawn bằng MẢNG tham số, không shell; môi trường do bên gọi dựng (token đi qua env, không lên dòng lệnh);
 *  - theo dõi PID trong một tập + tệp PID (để dọn tiến trình mồ côi nếu app chết đột ngột); dọn khi thoát app theo PID (KHÔNG theo tên);
 *  - giới hạn tổng đầu ra và độ dài một dòng (ảnh chụp màn hình base64 có thể lớn: 8 MB một dòng là trần).
 */
export interface AgentProcOpts {
  exe: string;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  onLine(line: string): void;
  /** Tổng byte stdout tối đa. Vượt → dừng tiến trình. Mặc định 256 MB (phiên dài có nhiều ảnh). */
  maxBytes?: number;
  /** Một dòng dài hơn mức này bị bỏ. Mặc định 12 MB (ảnh 1280 px base64 ≈ vài MB). */
  maxLineBytes?: number;
}

export interface AgentProcExit { code: number | null; stderr: string; error?: string; truncated: boolean }

export interface AgentProc {
  readonly pid: number | undefined;
  /** Ghi một dòng JSON vào stdin. false nếu stdin đã đóng. */
  writeLine(obj: unknown): boolean;
  /** Ghi văn bản thô vào stdin (prompt của Codex). */
  writeText(text: string): boolean;
  /** Đóng stdin (CLI kết thúc êm sau lượt hiện tại). */
  endInput(): void;
  /** Giết cả cây tiến trình (không chờ). */
  kill(): void;
  exited: Promise<AgentProcExit>;
}

export interface AgentProcDeps { spawn?: typeof nodeSpawn; killTree?: (c: ChildProcess) => void; onPid?: (pid: number, exe: string) => void; onGone?: (pid: number) => void }

const STDERR_KEEP = 16_000;

export function spawnAgentProc(o: AgentProcOpts, deps: AgentProcDeps = {}): AgentProc {
  const maxBytes = o.maxBytes ?? 256 * 1024 * 1024;
  const maxLine = o.maxLineBytes ?? 12 * 1024 * 1024;
  const kill = deps.killTree ?? killTree;
  let child: ChildProcess;
  let resolveExit!: (e: AgentProcExit) => void;
  const exited = new Promise<AgentProcExit>((r) => { resolveExit = r; });
  let settled = false;
  let stderr = "", buf = "", total = 0, skipping = false, truncated = false, spawnError: string | undefined;
  const finish = (code: number | null) => {
    if (settled) return;
    settled = true;
    if (child?.pid !== undefined) deps.onGone?.(child.pid);
    if (buf && !skipping && !truncated) { try { o.onLine(stripAnsi(buf).replace(/\r$/, "")); } catch { /* lỗi bên nhận không làm hỏng luồng */ } }
    resolveExit({ code, stderr: redact(stripAnsi(stderr)).trim(), truncated, ...(spawnError ? { error: spawnError } : {}) });
  };
  try {
    child = (deps.spawn ?? nodeSpawn)(o.exe, [...o.args], { cwd: o.cwd, env: o.env, windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"] });
  } catch (e) {
    spawnError = (e as Error).message;
    queueMicrotask(() => finish(null));
    return { pid: undefined, writeLine: () => false, writeText: () => false, endInput: () => undefined, kill: () => undefined, exited };
  }
  if (child.pid !== undefined) deps.onPid?.(child.pid, o.exe);
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    if (truncated) return;
    total += Buffer.byteLength(chunk);
    if (total > maxBytes) { truncated = true; kill(child); return; }
    buf += chunk;
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (skipping) { skipping = false; continue; }
      if (line.length > maxLine) continue;
      const l = stripAnsi(line).replace(/\r$/, "");
      if (l.trim()) { try { o.onLine(l); } catch { /* lỗi bên nhận không làm hỏng luồng đọc */ } }
    }
    if (buf.length > maxLine) { buf = ""; skipping = true; }
  });
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (c: string) => { stderr = (stderr + c).slice(-STDERR_KEEP); });
  child.on("error", (e) => { spawnError = `${(e as NodeJS.ErrnoException).code ?? ""} ${e.message}`.trim(); finish(null); });
  child.on("close", (code) => finish(code));
  child.stdin?.on("error", () => { /* tiến trình đóng stdin sớm */ });
  return {
    pid: child.pid,
    writeLine(obj) {
      const s = child.stdin;
      if (!s || s.destroyed || s.writableEnded) return false;
      try { s.write(`${JSON.stringify(obj)}\n`, "utf8"); return true; } catch { return false; }
    },
    writeText(text) {
      const s = child.stdin;
      if (!s || s.destroyed || s.writableEnded) return false;
      try { s.write(text, "utf8"); return true; } catch { return false; }
    },
    endInput() { try { child.stdin?.end(); } catch { /* đã đóng */ } },
    kill() { kill(child); },
    exited,
  };
}

/* ------------------------------------------------------------------ sổ PID (dọn tiến trình mồ côi) */

interface PidEntry { pid: number; exe: string; at: number }

export interface PidDeps {
  file: string;
  now(): number;
  /** Tên ảnh tiến trình đang chạy theo PID (null = không còn). Mặc định tasklist (Windows). */
  imageOf(pid: number): Promise<string | null>;
  killPid(pid: number): void;
}

export const realImageOf = (pid: number): Promise<string | null> => new Promise((res) => {
  if (process.platform !== "win32") { try { process.kill(pid, 0); res("?"); } catch { res(null); } return; }
  execFile("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { windowsHide: true, timeout: 6000 }, (_e, out) => {
    const m = /^"([^"]+)","(\d+)"/m.exec(String(out ?? ""));
    res(m && Number(m[2]) === pid ? m[1]! : null);
  });
});

export const realKillPid = (pid: number): void => {
  if (process.platform === "win32") execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 5000 }, () => undefined);
  else { try { process.kill(pid, "SIGKILL"); } catch { /* đã thoát */ } }
};

/** Sổ PID các tiến trình chế độ làm việc đang chạy. Ghi ra tệp để lần khởi động sau dọn nếu app chết đột ngột. */
export class PidLedger {
  private live = new Map<number, PidEntry>();
  constructor(private d: PidDeps) {}

  private save() {
    try { mkdirSync(dirname(this.d.file), { recursive: true }); writeFileSync(this.d.file, JSON.stringify([...this.live.values()]), "utf8"); } catch { /* không ghi được: bỏ qua */ }
  }
  add(pid: number, exe: string) { this.live.set(pid, { pid, exe, at: this.d.now() }); this.save(); }
  remove(pid: number) { if (this.live.delete(pid)) this.save(); }
  pids(): number[] { return [...this.live.keys()]; }

  /** Thoát app: giết mọi tiến trình đang chạy theo PID. */
  killAll() { for (const pid of this.pids()) this.d.killPid(pid); this.live.clear(); this.save(); }

  /**
   * Khởi động: dọn các PID còn sót trong tệp từ lần chạy trước. CHỈ giết khi PID còn sống VÀ tên ảnh khớp tệp chạy đã ghi
   * (tránh giết nhầm tiến trình khác dùng lại PID). Trả số tiến trình đã dọn.
   */
  async reap(): Promise<number> {
    let list: PidEntry[] = [];
    try { if (existsSync(this.d.file)) { const j = JSON.parse(readFileSync(this.d.file, "utf8")) as unknown; if (Array.isArray(j)) list = j.filter((e): e is PidEntry => !!e && typeof (e as PidEntry).pid === "number" && typeof (e as PidEntry).exe === "string"); } } catch { list = []; }
    let n = 0;
    for (const e of list) {
      if (this.live.has(e.pid)) continue;
      const img = await this.d.imageOf(e.pid);
      if (img && (img === "?" || img.toLowerCase() === basename(e.exe).toLowerCase())) { this.d.killPid(e.pid); n++; }
    }
    this.live.clear();
    this.save();
    return n;
  }
}

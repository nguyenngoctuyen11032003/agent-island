import { execFile } from "node:child_process";
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve, isAbsolute } from "node:path";
import { parseCodexUsageTail, type CodexUsage } from "../core/codex-usage";
import type { AgentState, AgentSource } from "../core/types";
import { CODEX_TOOL_OPEN_MAX_MS } from "./codex-discover";

/**
 * IO chỉ đọc quanh thư mục của Codex ($CODEX_HOME, mặc định ~/.codex):
 * - giới hạn dùng: đuôi rollout mới nhất trong sessions/YYYY/MM/DD, chỉ giải mã bản ghi token_count (số);
 * - nguồn phiên: trường `originator` ở đầu rollout (không đọc hội thoại);
 * - phiên chết: không còn tiến trình codex / im lặng quá lâu.
 */

export const codexHome = (): string => process.env.CODEX_HOME || join(homedir(), ".codex");

const TAIL_BYTES = 256 * 1024;
const HEAD_BYTES = 8 * 1024;

function dirsDesc(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && /^\d+$/.test(e.name)).map((e) => e.name)
      .sort((a, b) => Number(b) - Number(a)).map((n) => join(dir, n));
  } catch { return []; }
}

/** Rollout mới nhất: duyệt năm/tháng/ngày từ mới tới cũ, ngày đầu tiên có .jsonl thì lấy file sửa gần nhất. */
export function newestRollout(sessionsDir: string, maxDays = 14): string | null {
  let seen = 0;
  for (const y of dirsDesc(sessionsDir)) for (const m of dirsDesc(y)) for (const d of dirsDesc(m)) {
    if (++seen > maxDays) return null;
    let best: { f: string; t: number } | null = null;
    try {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (!e.isFile() || !e.name.endsWith(".jsonl")) continue;
        const f = join(d, e.name);
        const t = statSync(f).mtimeMs;
        if (!best || t > best.t) best = { f, t };
      }
    } catch { continue; }
    if (best) return best.f;
  }
  return null;
}

function readSlice(file: string, fromEnd: boolean, bytes: number): string {
  const fd = openSync(file, "r");
  try {
    const size = statSync(file).size;
    const len = Math.min(bytes, size);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, fromEnd ? size - len : 0);
    return buf.toString("utf8");
  } finally { closeSync(fd); }
}

/** Giới hạn dùng mới nhất của Codex, hoặc null nếu chưa có. Không ném lỗi. */
export function readCodexUsage(home = codexHome()): (CodexUsage & { file: string }) | null {
  try {
    const f = newestRollout(join(home, "sessions"));
    if (!f) return null;
    const u = parseCodexUsageTail(readSlice(f, true, TAIL_BYTES));
    return u ? { ...u, file: f } : null;
  } catch { return null; }
}

/** `originator` của phiên (codex_vscode, codex_exec…). Chỉ với file .jsonl nằm TRONG $CODEX_HOME/sessions. */
export function readOriginator(transcriptPath: string | undefined, home = codexHome()): string | undefined {
  if (!transcriptPath || !transcriptPath.endsWith(".jsonl")) return undefined;
  const root = resolve(home, "sessions");
  const file = resolve(transcriptPath);
  const rel = relative(root, file);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return undefined;
  try {
    if (!existsSync(file)) return undefined;
    const m = /"originator"\s*:\s*"([^"\\]{1,64})"/.exec(readSlice(file, false, HEAD_BYTES));
    return m?.[1];
  } catch { return undefined; }
}

/** Kết quả `tasklist /FO CSV /NH /FI "IMAGENAME eq codex.exe"`. */
export const parseTasklist = (out: string): boolean => /^"codex\.exe"/im.test(out);

/** Có tiến trình codex nào đang chạy không. undefined = không biết (lỗi): khi đó chỉ dựa vào độ im lặng. */
export function codexRunning(platform: NodeJS.Platform = process.platform): Promise<boolean | undefined> {
  return new Promise((done) => {
    const [cmd, args] = platform === "win32"
      ? ["tasklist", ["/FO", "CSV", "/NH", "/FI", "IMAGENAME eq codex.exe"]] as const
      : ["pgrep", ["-x", "codex"]] as const;
    execFile(cmd, [...args], { timeout: 5000, windowsHide: true }, (err, stdout) => {
      if (platform === "win32") return done(err ? undefined : parseTasklist(String(stdout)));
      // pgrep: mã 1 = không có tiến trình khớp.
      if (!err) return done(String(stdout).trim().length > 0);
      return done((err as { code?: unknown }).code === 1 ? false : undefined);
    });
  });
}

export interface DeadProbe { now: number; codexRunning: boolean | undefined; quietMs: number }
interface SessionLike {
  id: string; state: AgentState; source: AgentSource; lastEventAt: number;
  /** Lần ghi cuối của rollout: cũng là dấu hiệu sống. */
  transcriptMtime?: number;
  /** Còn công cụ chưa xong (lệnh dài im lặng). */
  openTool?: boolean;
}

const GRACE_MS = 60_000;

/**
 * Phiên Codex nên coi là đã kết thúc. Hook Codex chạy dưới PowerShell nên không có PID của Codex:
 * - không còn tiến trình codex nào (và im ≥ 60 s) → mọi phiên Codex đang mở đã chết;
 * - còn codex nhưng im lặng quá `quietMs` → kết thúc, trừ phiên đang chờ bạn duyệt và lượt còn công cụ đang chạy (tối đa 4 giờ).
 */
export function codexDeadSessions(sessions: readonly SessionLike[], p: DeadProbe): string[] {
  return sessions.filter((s) => {
    if (s.source !== "codex" || s.state === "ended") return false;
    const quiet = p.now - Math.max(s.lastEventAt, s.transcriptMtime ?? s.lastEventAt);
    if (p.codexRunning === false && quiet >= GRACE_MS) return true;
    if (p.codexRunning === true && s.openTool && (s.state === "running" || s.state === "stale") && quiet <= CODEX_TOOL_OPEN_MAX_MS) return false;
    return quiet > p.quietMs && s.state !== "waiting";
  }).map((s) => s.id);
}

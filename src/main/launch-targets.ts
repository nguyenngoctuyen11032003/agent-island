import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { isBackgroundSession } from "../core/agent-identity";
import type { LaunchFolder, LaunchSession, LaunchTargets } from "../core/agent-types";
import type { Session } from "../core/types";
import type { LaunchAgent } from "./launch";

/**
 * Nơi có thể giao việc từ island: thư mục và phiên. MAIN là bên quyết: renderer chỉ gửi lại đường dẫn/id trong danh sách này,
 * giá trị lạ bị từ chối (resolveLaunch). Thuần trừ phần đọc đĩa, thay được khi test.
 */
export type LaunchSource = Pick<Session, "id" | "cwd" | "projectName" | "source" | "state" | "lastEventAt"> & Partial<Pick<Session, "agent" | "envLabel" | "transcriptPath" | "title" | "taskTitle" | "host">> & { displayName?: string };
export interface FsProbe { isDir(p: string): boolean; exists(p: string): boolean; home(): string }
const realFs: FsProbe = {
  isDir: (p) => { try { return statSync(p).isDirectory(); } catch { return false; } },
  exists: (p) => { try { return existsSync(p); } catch { return false; } },
  home: homedir,
};

export const MAX_LAUNCH_FOLDERS = 8;
/** Mỗi thư mục giữ tối đa chừng này phiên cho mỗi agent. */
export const MAX_LAUNCH_SESSIONS = 6;
/** Claude và Codex đều dùng UUID làm id phiên; id khác (phiên dò theo tiến trình, agent khác) không tiếp tục được. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Thư mục người dùng tự chọn bằng hộp thoại hệ thống (chỉ trong RAM: giao việc xong thì phiên mới đã đưa nó vào danh sách). */
const picked = new Set<string>();
export function rememberPicked(folder: string): void { picked.delete(folder); picked.add(folder); while (picked.size > 5) picked.delete(picked.values().next().value!); }
export const pickedFolders = (): string[] => [...picked].reverse();
export const forgetPicked = (): void => picked.clear();

const keyOf = (p: string) => resolve(p).toLowerCase();
const cliOf = (s: LaunchSource): LaunchAgent | null => {
  const a = s.agent ?? (s.source === "codex" ? "codex" : "claude");
  return a === "claude" || a === "codex" ? a : null;
};
/** Phiên trên máy này, trong thư mục thật của người dùng (bỏ phiên từ xa và thư mục riêng của trợ lý). */
export const isLocalSource = (s: { cwd: string; envLabel?: string }): boolean => !!s.cwd && !s.envLabel && !/assistant-cwd/i.test(s.cwd);

/**
 * Phiên tiếp tục được bằng CLI: id là UUID, KHÔNG đang làm hay chờ bạn (không chen vào), và bản ghi còn trên đĩa. Claude chỉ tìm
 * phiên trong thư mục dự án (tên thư mục chứa bản ghi = đường dẫn đã mã hóa) nên bản ghi phải thuộc đúng cwd của phiên.
 */
export function resumable(s: LaunchSource, fs: FsProbe = realFs): boolean {
  const agent = cliOf(s);
  if (!agent || !isLocalSource(s) || !UUID.test(s.id) || s.state === "running" || s.state === "waiting") return false;
  if (!s.transcriptPath || !fs.exists(s.transcriptPath)) return false;
  return agent === "codex" || basename(dirname(s.transcriptPath)).toLowerCase() === s.cwd.replace(/[^A-Za-z0-9]/g, "-").toLowerCase();
}

export function launchTargets(sessions: readonly LaunchSource[], opts: { picked?: readonly string[]; names?: Record<string, string>; fs?: FsProbe } = {}): LaunchTargets {
  const fs = opts.fs ?? realFs, extra = opts.picked ?? pickedFolders();
  const home = resolve(fs.home());
  const folders = new Map<string, LaunchFolder>();
  const nameOf = (p: string, fallback?: string) => opts.names?.[p] || fallback || basename(p) || p;
  for (const p of extra) if (fs.isDir(p)) folders.set(keyOf(p), { path: p, name: nameOf(p), last: {}, picked: true });
  const seen = new Set<string>();
  const out: LaunchSession[] = [];
  const perFolder = new Map<string, number>();
  for (const s of [...sessions].sort((a, b) => b.lastEventAt - a.lastEventAt)) {
    const agent = cliOf(s);
    if (!agent || !isLocalSource(s) || isBackgroundSession(s as never)) continue;
    const k = keyOf(s.cwd);
    let f = folders.get(k);
    if (!f) {
      if (seen.has(k)) continue;
      seen.add(k);
      if (folders.size >= MAX_LAUNCH_FOLDERS + extra.length || !fs.isDir(s.cwd)) continue;
      f = { path: s.cwd, name: nameOf(s.cwd, k === keyOf(home) ? undefined : basename(s.cwd)), last: {} };
      folders.set(k, f);
    }
    f.last[agent] = Math.max(f.last[agent] ?? 0, s.lastEventAt);
    const slot = `${agent}|${k}`;
    if ((perFolder.get(slot) ?? 0) >= MAX_LAUNCH_SESSIONS || !resumable(s, fs)) continue;
    perFolder.set(slot, (perFolder.get(slot) ?? 0) + 1);
    out.push({ id: s.id, agent, folder: f.path, name: (s.taskTitle || s.title || s.displayName || s.projectName).slice(0, 120), at: s.lastEventAt, fork: s.state !== "ended" });
  }
  return { folders: [...folders.values()], sessions: out, home };
}

export interface LaunchPick { folder?: string; sessionId?: string }
/** Đối chiếu lựa chọn của renderer với danh sách của main. Không có trong danh sách = từ chối, không bao giờ dùng thẳng đường dẫn nhận được. */
export function resolveLaunch(agent: LaunchAgent, pick: LaunchPick, t: LaunchTargets): { ok: true; folder?: string; resume?: { id: string; fork: boolean } } | { ok: false; reason: "unknownFolder" | "badSession" } {
  const folder = pick.folder === undefined ? undefined : [...t.folders.map((f) => f.path), t.home].find((p) => keyOf(p) === keyOf(pick.folder!));
  if (pick.folder !== undefined && !folder) return { ok: false, reason: "unknownFolder" };
  if (pick.sessionId === undefined) return { ok: true, ...(folder ? { folder } : {}) };
  const s = t.sessions.find((x) => x.id === pick.sessionId && x.agent === agent);
  if (!s || (folder && keyOf(folder) !== keyOf(s.folder))) return { ok: false, reason: "badSession" };
  return { ok: true, folder: s.folder, resume: { id: s.id, fork: s.fork } };
}

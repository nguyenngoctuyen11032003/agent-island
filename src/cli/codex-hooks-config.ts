import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isPsCommand, powershellCommand } from "./ps-hook";

/**
 * Hook của Agent Island trong hooks.json của Codex ($CODEX_HOME/hooks.json, mặc định ~/.codex/hooks.json).
 * Định dạng (kiểm trên codex-cli 0.166.0, schema nhúng trong codex.exe): giống Claude Code —
 *   { "hooks": { "<Sự kiện>": [ { "matcher"?: "...", "hooks": [ { "type": "command", "command": "...", "timeout": 10 } ] } ] } }
 * Mục của mình nhận diện bằng chuỗi "agent-island" trong lệnh (đường dẫn ~/.agent-island/…).
 */

export const CODEX_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PermissionRequest", "PostToolUse", "Stop", "SessionEnd"] as const;
export const CODEX_PERMISSION_EVENT = "PermissionRequest";
export const MARK = "agent-island";

export interface HookEntry { type?: string; command?: string; timeout?: number; [k: string]: unknown }
export interface HookGroup { matcher?: string; hooks?: HookEntry[]; [k: string]: unknown }
export interface CodexHooksFile { hooks?: Record<string, HookGroup[]>; [k: string]: unknown }

export class CodexHooksError extends Error {}

export type CodexHookState = "missing" | "unreadable" | "off" | "partial" | "on";
export interface CodexHooksStatus {
  /** Hook đã cài chạy bằng hook.ps1 (không cần Node.js). */
  powershell?: boolean;
  /** missing = chưa có thư mục Codex; unreadable = hooks.json hỏng; partial = thiếu vài sự kiện; on = đủ. */
  state: CodexHookState;
  permissions: boolean;
  /** Lệnh đã cài khác lệnh hiện tại (đổi đường dẫn): nên cài lại. */
  outdated?: boolean;
  error?: string;
}

/**
 * Lệnh Codex chạy. Windows: Codex chạy hook qua PowerShell, PowerShell không tự chuyển stdin cho tiến trình con → đọc hết stdin (UTF-8) rồi pipe.
 * `hookJs` kết thúc bằng .ps1 (máy không có Node.js, chỉ Windows) → pipe vào hook.ps1 thay cho node.
 */
export function codexHookCommand(hookJs: string, platform: NodeJS.Platform = process.platform): string {
  const p = hookJs.replace(/"/g, "");
  if (platform !== "win32") return `node "${p}" --source codex`;
  const run = /\.ps1$/i.test(p) ? powershellCommand(p) : `node "${p}"`;
  return `[Console]::InputEncoding = [Text.UTF8Encoding]::new($false); $d = [Console]::In.ReadToEnd(); $OutputEncoding = [Text.UTF8Encoding]::new($false); $d | & ${run} --source codex`;
}

export const isOurCodexEntry = (h: HookEntry): boolean => typeof h?.command === "string" && h.command.toLowerCase().includes(MARK);

/**
 * Hạn (giây) của từng hook. Hook PowerShell khởi động HAI tiến trình (PowerShell của Codex rồi powershell.exe chạy hook.ps1): vài giây khi máy tải
 * nhẹ, hơn 10 giây khi CPU đầy (đang build, diệt virus quét). Hạn ngắn như hook Node thì Codex giết hook trước khi kịp gửi hay ghi spool.
 */
const timeoutOf = (ev: string, ps: boolean) => (ev === CODEX_PERMISSION_EVENT ? 600 : ev === "SessionEnd" ? (ps ? 15 : 3) : ps ? 30 : 10);

/** Kiểm cấu trúc trước khi đụng vào: cấu trúc lạ thì báo lỗi, không đoán/sửa. */
function checkShape(data: CodexHooksFile): Record<string, HookGroup[]> {
  if (data.hooks === undefined) return {};
  if (!data.hooks || typeof data.hooks !== "object" || Array.isArray(data.hooks)) throw new CodexHooksError('"hooks" trong hooks.json không phải object. Không tự sửa; hãy sửa tay rồi thử lại.');
  for (const [ev, groups] of Object.entries(data.hooks)) {
    if (!Array.isArray(groups)) throw new CodexHooksError(`"hooks.${ev}" trong hooks.json không phải mảng. Không tự sửa; hãy sửa tay rồi thử lại.`);
  }
  return data.hooks;
}

/** Thuần: gỡ đúng các mục của Agent Island. Nhóm/sự kiện chỉ còn rỗng do mình thì xóa; mục người dùng giữ nguyên. */
export function removeCodexHooks(data: CodexHooksFile): CodexHooksFile {
  const src = checkShape(data);
  const hooks: Record<string, HookGroup[]> = {};
  for (const [ev, groups] of Object.entries(src)) {
    const kept: HookGroup[] = [];
    for (const g of groups) {
      if (!g || !Array.isArray(g.hooks)) { kept.push(g); continue; }
      const rest = g.hooks.filter((h) => !isOurCodexEntry(h));
      if (rest.length === g.hooks.length) kept.push(g);
      else if (rest.length > 0) kept.push({ ...g, hooks: rest });
    }
    if (kept.length > 0) hooks[ev] = kept;
  }
  const out: CodexHooksFile = { ...data };
  if (Object.keys(hooks).length > 0) out.hooks = hooks;
  else delete out.hooks;
  return out;
}

/** Thuần: thay mục cũ của mình bằng mục mới, giữ mọi thứ khác. Idempotent. Không đổi đầu vào. */
export function addCodexHooks(data: CodexHooksFile, command: string, opts: { permissions: boolean }): CodexHooksFile {
  const cleaned = removeCodexHooks(data);
  const hooks: Record<string, HookGroup[]> = { ...(cleaned.hooks ?? {}) };
  for (const ev of CODEX_EVENTS) {
    if (ev === CODEX_PERMISSION_EVENT && !opts.permissions) continue;
    hooks[ev] = [...(hooks[ev] ?? []), { hooks: [{ type: "command", command, timeout: timeoutOf(ev, isPsCommand(command)) }] }];
  }
  return { ...cleaned, hooks };
}

/** Thuần: trạng thái cài từ nội dung file. */
export function statusOf(data: CodexHooksFile, expectedCommand?: string | readonly string[]): Omit<CodexHooksStatus, "error"> {
  const hooks = checkShape(data);
  const ours = (ev: string) => (hooks[ev] ?? []).flatMap((g) => (Array.isArray(g?.hooks) ? g.hooks.filter(isOurCodexEntry) : []));
  const base = CODEX_EVENTS.filter((e) => e !== CODEX_PERMISSION_EVENT);
  const have = base.filter((e) => ours(e).length > 0).length;
  const permissions = ours(CODEX_PERMISSION_EVENT).length > 0;
  const all = CODEX_EVENTS.flatMap((e) => ours(e));
  const expected = typeof expectedCommand === "string" ? [expectedCommand] : expectedCommand;
  const outdated = expected !== undefined && all.some((h) => !expected.includes(h.command!));
  const powershell = all.length > 0 && all.every((h) => isPsCommand(h.command!));
  const state: CodexHookState = have === 0 && !permissions ? "off" : have === base.length ? "on" : "partial";
  return { state, permissions, ...(outdated ? { outdated: true } : {}), ...(powershell ? { powershell: true } : {}) };
}

export function readCodexHooks(file: string): { data: CodexHooksFile; raw: string | null } {
  if (!existsSync(file)) return { data: {}, raw: null };
  const raw = readFileSync(file, "utf8");
  if (!raw.trim()) return { data: {}, raw };
  let data: unknown;
  try { data = JSON.parse(raw.replace(/^﻿/, "")); }
  catch (e) { throw new CodexHooksError(`hooks.json của Codex không phải JSON hợp lệ (${(e as Error).message}). Không tự sửa; hãy sửa tay rồi thử lại.`); }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new CodexHooksError("hooks.json của Codex không phải object JSON. Không tự sửa; hãy sửa tay rồi thử lại.");
  return { data: data as CodexHooksFile, raw };
}

export function codexHooksStatus(file: string, codexDir: string, expectedCommand?: string | readonly string[]): CodexHooksStatus {
  if (!existsSync(codexDir) || !statSync(codexDir).isDirectory()) return { state: "missing", permissions: false };
  try { return statusOf(readCodexHooks(file).data, expectedCommand); }
  catch (e) { return { state: "unreadable", permissions: false, error: (e as Error).message }; }
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

/** Sao lưu (nếu có file cũ) rồi ghi nguyên tử: ghi file tạm cạnh bên rồi đổi tên. */
function write(file: string, raw: string | null, next: CodexHooksFile): string | null {
  mkdirSync(dirname(file), { recursive: true });
  let backup: string | null = null;
  if (raw !== null) {
    backup = `${file}.${stamp()}.agent-island.bak`;
    copyFileSync(file, backup);
  }
  const tmp = `${file}.agent-island.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n");
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
  return backup;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export interface InstallOptions { permissions: boolean; platform?: NodeJS.Platform }

/** Cài (hoặc cập nhật) hook. Không đổi gì thì không ghi, không sao lưu (đổi lệnh = Codex bắt tin cậy lại qua /hooks). */
export function installCodexHooks(file: string, hookJs: string, opts: InstallOptions): { changed: boolean; backup: string | null } {
  const { data, raw } = readCodexHooks(file);
  const next = addCodexHooks(data, codexHookCommand(hookJs, opts.platform), { permissions: opts.permissions });
  if (raw !== null && same(data, next)) return { changed: false, backup: null };
  return { changed: true, backup: write(file, raw, next) };
}

export function uninstallCodexHooks(file: string): { changed: boolean; backup: string | null } {
  const { data, raw } = readCodexHooks(file);
  if (raw === null) return { changed: false, backup: null };
  const next = removeCodexHooks(data);
  if (same(data, next)) return { changed: false, backup: null };
  // Chỉ còn hook của mình (không còn khóa nào khác): xóa hẳn file thay vì để lại `{}` và một bản sao lưu vô ích.
  if (Object.keys(next).length === 0) { rmSync(file, { force: true }); return { changed: true, backup: null }; }
  return { changed: true, backup: write(file, raw, next) };
}

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Sự kiện cần theo dõi. Interrupt/PostToolUseFailure/StopFailure/SubagentStart có trong Claude Code >= 2.1.x (xem README). */
export const EVENTS = [
  "SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure",
  "Notification", "Stop", "StopFailure", "Interrupt", "SubagentStart", "SubagentStop", "SessionEnd",
];
export const PERMISSION_EVENT = "PermissionRequest";
/** Dấu hiệu nhận diện mục của Agent Island trong settings.json. */
export const MARK = "agent-island";

interface HookEntry { type?: string; command?: string; [k: string]: unknown }
interface Group { matcher?: string; hooks?: HookEntry[]; [k: string]: unknown }
type Settings = { hooks?: Record<string, Group[]>; statusLine?: { type?: string; command?: string; [k: string]: unknown }; [k: string]: unknown };

export class SettingsError extends Error {}

const quote = (p: string) => `"${p.replace(/"/g, '\\"')}"`;

export function hookCommand(hookJs: string): string {
  // `node "<đường dẫn>"`: đường dẫn có dấu cách và \ trên Windows đều ổn khi nằm trong dấu ngoặc kép.
  return `node ${quote(hookJs)}`;
}

const isOurStatus = (s: Settings["statusLine"]) => typeof s?.command === "string" && s.command.toLowerCase().includes(MARK) && s.command.includes("--status");
const isOurs = (h: HookEntry) => typeof h.command === "string" && h.command.toLowerCase().includes(MARK);

export function readSettings(file: string): { data: Settings; raw: string | null } {
  if (!existsSync(file)) return { data: {}, raw: null };
  const raw = readFileSync(file, "utf8");
  if (!raw.trim()) return { data: {}, raw };
  try {
    // BOM UTF-8 (Notepad cũ, một số trình soạn thảo Windows) làm JSON.parse hỏng: bỏ đi.
    const data = JSON.parse(raw.replace(/^\uFEFF/, "")) as Settings;
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("không phải object");
    return { data, raw };
  } catch (e) {
    throw new SettingsError(`settings.json không phải JSON hợp lệ (${(e as Error).message}). Không tự sửa; hãy sửa tay rồi chạy lại.`);
  }
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

/** Pure: thêm hook của Agent Island vào settings, giữ nguyên mọi mục khác. Idempotent. */
export function addHooks(data: Settings, command: string, withPermission: boolean): Settings {
  const out: Settings = { ...data, hooks: { ...(data.hooks ?? {}) } };
  const events = withPermission ? [...EVENTS, PERMISSION_EVENT] : EVENTS;
  // Gỡ mục cũ của mình trước (đổi đường dẫn / bỏ permission) rồi thêm lại.
  const cleaned = removeHooks(out);
  const hooks = cleaned.hooks ?? {};
  for (const ev of events) {
    const groups = [...(hooks[ev] ?? [])];
    const entry: HookEntry = { type: "command", command };
    if (ev === PERMISSION_EVENT) entry.timeout = 600;
    else entry.timeout = 5;
    groups.push({ matcher: "*", hooks: [entry] });
    hooks[ev] = groups;
  }
  // Status line (cho giới hạn dùng + % context): chỉ đặt khi bạn chưa có status line riêng. Nó không in gì nên Claude Code trông như cũ.
  const next: Settings = { ...cleaned, hooks };
  if (!data.statusLine || isOurStatus(data.statusLine)) next.statusLine = { type: "command", command: `${command} --status` };
  return next;
}

/** Pure: gỡ đúng các mục của Agent Island. Nhóm/sự kiện rỗng do mình tạo thì xóa; không thì giữ. */
export function removeHooks(data: Settings): Settings {
  if (isOurStatus(data.statusLine)) { const { statusLine: _s, ...rest } = data; data = rest; }
  if (!data.hooks) return data;
  const hooks: Record<string, Group[]> = {};
  for (const [ev, groups] of Object.entries(data.hooks)) {
    const kept: Group[] = [];
    for (const g of groups) {
      if (!Array.isArray(g.hooks)) { kept.push(g); continue; }
      const rest = g.hooks.filter((h) => !isOurs(h));
      if (rest.length === g.hooks.length) kept.push(g);
      else if (rest.length > 0) kept.push({ ...g, hooks: rest });
    }
    if (kept.length > 0) hooks[ev] = kept;
  }
  const out = { ...data };
  if (Object.keys(hooks).length > 0) out.hooks = hooks;
  else delete out.hooks;
  return out;
}

export function isInstalled(data: Settings): boolean {
  return isOurStatus(data.statusLine) || Object.values(data.hooks ?? {}).some((gs) => gs.some((g) => g.hooks?.some(isOurs)));
}

const RETRYABLE = new Set(["EPERM", "EBUSY", "EACCES"]);
const sleepSync = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Ghi settings nguyên tử: ghi file tạm cùng thư mục rồi rename (không bao giờ để lại file nửa vời nếu sập giữa chừng).
 * Trước khi thay, đọc lại file: nếu khác `raw` lúc đọc (Claude Code/bạn vừa lưu) thì hủy để không ghi đè thay đổi của họ.
 * Windows: rename thất bại tạm thời (EPERM/EBUSY khi tiến trình khác đang mở file) thì thử lại vài lần.
 * Trả đường dẫn bản sao lưu (nếu file đã có).
 */
export function writeSettingsAtomic(file: string, raw: string | null, next: Settings): string | null {
  mkdirSync(dirname(file), { recursive: true });
  const current = existsSync(file) ? readFileSync(file, "utf8") : null;
  if (current !== raw) throw new SettingsError(`${file} vừa bị tiến trình khác thay đổi. Không ghi đè; hãy chạy lại.`);
  let backup: string | null = null;
  if (raw !== null) {
    backup = `${file}.${stamp()}.agent-island.bak`;
    copyFileSync(file, backup);
  }
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { flag: "wx" });
    for (let i = 0; ; i++) {
      try { renameSync(tmp, file); break; } catch (e) {
        if (i >= 9 || !RETRYABLE.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
        sleepSync(50 * (i + 1));
      }
    }
  } catch (e) {
    rmSync(tmp, { force: true });
    throw new SettingsError(`Không ghi được ${file} (${(e as Error).message}). File gốc giữ nguyên.`);
  }
  return backup;
}

/** Không đổi gì thì không ghi, không sao lưu (install lặp lại là no-op). */
function write(file: string, raw: string | null, data: Settings, next: Settings): string | null {
  if (raw !== null && JSON.stringify(next) === JSON.stringify(data)) return null;
  return writeSettingsAtomic(file, raw, next);
}

/** Hook chạy bằng `node`; bản cài native của Claude Code không kèm Node nên phải kiểm tra. */
export const NODE_MISSING_WARNING = "Không tìm thấy Node.js trên PATH: hook sẽ không chạy. Cài Node.js 20+ rồi bấm Cài lại.";
export function nodeAvailable(): boolean {
  try {
    const r = spawnSync("node", ["--version"], { timeout: 5000, windowsHide: true, encoding: "utf8" });
    return r.status === 0 && /^v\d+/.test((r.stdout ?? "").trim());
  } catch { return false; }
}

export function install(file: string, hookJs: string, withPermission: boolean, hasNode: () => boolean = nodeAvailable): { backup: string | null; warning?: string } {
  const { data, raw } = readSettings(file);
  const backup = write(file, raw, data, addHooks(data, hookCommand(hookJs), withPermission));
  return hasNode() ? { backup } : { backup, warning: NODE_MISSING_WARNING };
}

export function uninstall(file: string): { backup: string | null; changed: boolean } {
  const { data, raw } = readSettings(file);
  if (raw === null || !isInstalled(data)) return { backup: null, changed: false };
  return { backup: write(file, raw, data, removeHooks(data)), changed: true };
}

/* ----------------------------------------------------------------- Codex */

/** Sự kiện Codex hỗ trợ (cùng định dạng payload với hook của Claude Code). */
export const CODEX_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PermissionRequest", "PostToolUse", "Stop", "SessionEnd"];

/**
 * Codex chạy lệnh qua PowerShell trên Windows và PowerShell không tự chuyển stdin cho tiến trình con:
 * đọc hết stdin (UTF-8) rồi đưa qua pipe.
 */
export function codexCommand(hookJs: string): string {
  const path = hookJs.replace(/"/g, "");
  return `[Console]::InputEncoding = [Text.UTF8Encoding]::new($false); $d = [Console]::In.ReadToEnd(); $OutputEncoding = [Text.UTF8Encoding]::new($false); $d | & node "${path}" --source codex`;
}

/** Pure: thêm hook của Agent Island vào hooks.json của Codex (thay mục cũ của mình, giữ mục của bạn). Idempotent. */
export function addCodexHooks(data: Settings, hookJs: string, withPermission: boolean): Settings {
  const cleaned = removeHooks(data);
  const hooks = { ...(cleaned.hooks ?? {}) };
  for (const ev of CODEX_EVENTS) {
    if (ev === PERMISSION_EVENT && !withPermission) continue;
    const timeout = ev === "SessionEnd" ? 3 : ev === PERMISSION_EVENT ? 600 : 10;
    hooks[ev] = [...(hooks[ev] ?? []), { hooks: [{ type: "command", command: codexCommand(hookJs), timeout }] }];
  }
  return { ...cleaned, hooks };
}

export function installCodex(file: string, hookJs: string, withPermission: boolean, hasNode: () => boolean = nodeAvailable): { backup: string | null; warning?: string } {
  const { data, raw } = readSettings(file);
  const backup = write(file, raw, data, addCodexHooks(data, hookJs, withPermission));
  return hasNode() ? { backup } : { backup, warning: NODE_MISSING_WARNING };
}

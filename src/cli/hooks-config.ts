import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { chainStatusLine, isOurStatusCommand, rebaseStatusLine, splitStatusCommand, statusLineState, unchainStatusLine, type StatusLine, type StatusLineState } from "../core/statusline-chain";
import { nodeAvailable } from "./node-detect";
import { isPsCommand, powershellCommand, PS_HOOK_TIMEOUT_S, psHookPath, psHookUsable } from "./ps-hook";

export { nodeAvailable };

/** Sự kiện cần theo dõi. Interrupt/PostToolUseFailure/StopFailure/SubagentStart có trong Claude Code >= 2.1.x (xem README). */
export const EVENTS = [
  "SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure",
  "Notification", "Stop", "StopFailure", "Interrupt", "SubagentStart", "SubagentStop", "SessionEnd",
];
export const PERMISSION_EVENT = "PermissionRequest";
/**
 * Sự kiện chỉ để báo tin, bắn quanh MỌI công cụ: chạy nền (`async`) để Claude Code không phải đợi Node khởi động hai lần mỗi công cụ
 * (đo trên 2.1.354: 353 ms → 73 ms mỗi lượt gọi công cụ, không hook là 32 ms). Chúng có thể tới đảo thứ tự: reducer xếp theo giờ hook chạy.
 * Các sự kiện còn lại giữ đồng bộ: ít, và `claude -p` hủy hook nền còn chạy lúc thoát nên Stop/SessionEnd chạy nền sẽ bị mất.
 */
export const BACKGROUND_EVENTS: ReadonlySet<string> = new Set(["PreToolUse", "PostToolUse", "PostToolUseFailure"]);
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

/** Hook chạy bằng gì: Node.js (mặc định) hay PowerShell (máy Windows không có Node.js, xem hook/hook.ps1). */
export type HookRuntime = "node" | "powershell";

export function claudeHookCommand(hookJs: string, runtime: HookRuntime = "node"): string {
  return runtime === "powershell" ? powershellCommand(psHookPath(hookJs)) : hookCommand(hookJs);
}

/** Có Node.js → như trước giờ. Không có → hook.ps1 nếu dùng được (đã chép cạnh hook.js); không thì vẫn ghi lệnh Node kèm cảnh báo. */
function pickRuntime(hookJs: string, hasNode: () => boolean, platform: NodeJS.Platform): { runtime: HookRuntime; broken: boolean } {
  if (hasNode()) return { runtime: "node", broken: false };
  return psHookUsable(psHookPath(hookJs), platform) ? { runtime: "powershell", broken: false } : { runtime: "node", broken: true };
}

const isOurStatus = (s: Settings["statusLine"]) => isOurStatusCommand(s?.command, MARK);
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
export function addHooks(data: Settings, command: string, withPermission: boolean, opts: { chainStatus?: boolean } = {}): Settings {
  const out: Settings = { ...data, hooks: { ...(data.hooks ?? {}) } };
  const events = withPermission ? [...EVENTS, PERMISSION_EVENT] : EVENTS;
  // Gỡ mục cũ của mình trước (đổi đường dẫn / bỏ permission) rồi thêm lại.
  const cleaned = removeHooks(out);
  const hooks = cleaned.hooks ?? {};
  for (const ev of events) {
    const groups = [...(hooks[ev] ?? [])];
    const entry: HookEntry = { type: "command", command };
    if (ev === PERMISSION_EVENT) entry.timeout = 600;
    else entry.timeout = isPsCommand(command) ? PS_HOOK_TIMEOUT_S : 5;
    if (BACKGROUND_EVENTS.has(ev)) entry.async = true;
    groups.push({ matcher: "*", hooks: [entry] });
    hooks[ev] = groups;
  }
  // Status line (cho giới hạn dùng + % context): chỉ đặt khi bạn chưa có status line riêng (nó không in gì nên Claude Code trông như cũ).
  // Của ta sẵn rồi → giữ phần nối (nếu có) và chỉ cập nhật lệnh. Của bạn → KHÔNG đụng, trừ khi bạn đã xác nhận nối (opts.chainStatus).
  const next: Settings = { ...cleaned, hooks };
  const base = `${command} --status`;
  if (!data.statusLine) next.statusLine = { type: "command", command: base };
  else if (isOurStatus(data.statusLine)) next.statusLine = rebaseStatusLine(data.statusLine as StatusLine, base);
  else if (opts.chainStatus) { const c = chainStatusLine(data.statusLine as StatusLine, base); if (c) next.statusLine = c; }
  return next;
}

/** Pure: gỡ đúng các mục của Agent Island. Nhóm/sự kiện rỗng do mình tạo thì xóa; không thì giữ. */
export function removeHooks(data: Settings): Settings {
  if (isOurStatus(data.statusLine)) {
    // Có nối thì khôi phục NGUYÊN status line gốc của bạn; không thì xóa mục do ta đặt.
    const back = unchainStatusLine(data.statusLine as StatusLine);
    if (back) data = { ...data, statusLine: back };
    else { const { statusLine: _s, ...rest } = data; data = rest; }
  }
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

/** Hook của Claude Code đã cài chạy bằng gì: "node" nếu còn bất kỳ lệnh nào gọi node, null nếu chưa cài. */
export function installedRuntime(data: Settings): HookRuntime | null {
  const ours = Object.values(data.hooks ?? {}).flatMap((gs) => gs.flatMap((g) => (g.hooks ?? []).filter(isOurs))).map((h) => h.command as string);
  if (isOurStatus(data.statusLine)) ours.push(splitStatusCommand(data.statusLine!.command!).base);
  if (ours.length === 0) return null;
  return ours.every(isPsCommand) ? "powershell" : "node";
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

/** Hook (của agent không có hook.ps1, hoặc khi hook.ps1 không dùng được) chạy bằng `node`; bản cài native của Claude Code không kèm Node. */
export const NODE_MISSING_WARNING = "Không tìm thấy Node.js trên PATH: hook sẽ không chạy. Cài Node.js 20+ rồi bấm Cài lại.";

export function install(file: string, hookJs: string, withPermission: boolean, hasNode: () => boolean = nodeAvailable, opts: { chainStatus?: boolean; platform?: NodeJS.Platform } = {}): { backup: string | null; warning?: string; runtime?: "powershell" } {
  const { data, raw } = readSettings(file);
  const { runtime, broken } = pickRuntime(hookJs, hasNode, opts.platform ?? process.platform);
  const backup = write(file, raw, data, addHooks(data, claudeHookCommand(hookJs, runtime), withPermission, opts));
  return { backup, ...(broken ? { warning: NODE_MISSING_WARNING } : {}), ...(runtime === "powershell" ? { runtime } : {}) };
}

/** Trạng thái status line của settings.json (để giao diện biết có số hạn mức Claude hay không và có thể nối được không). */
export function statusLineInfo(file: string): { state: StatusLineState; exists: boolean } | { error: string } {
  try {
    const { data, raw } = readSettings(file);
    return { state: statusLineState(data.statusLine as StatusLine | undefined, MARK), exists: raw !== null };
  } catch (e) { return { error: (e as Error).message }; }
}

export type StatusChainResult =
  | { ok: true; changed: boolean; backup: string | null; state: StatusLineState }
  | { ok: false; error: "unsupported" | "too-long" | "bad-json" | "failed"; message: string };

/**
 * Bật nhận số hạn mức Claude (người dùng đã xác nhận): chưa có status line → đặt của ta; có status line riêng → NỐI (lệnh gốc được giữ
 * nguyên trong --chain, gỡ là khôi phục); đã là của ta → chỉ cập nhật đường dẫn. Sao lưu settings.json trước khi ghi; ghi nguyên tử.
 */
export function enableStatusChain(file: string, hookJs: string, hasNode: () => boolean = nodeAvailable, platform: NodeJS.Platform = process.platform): StatusChainResult {
  try {
    const { data, raw } = readSettings(file);
    const base = `${claudeHookCommand(hookJs, pickRuntime(hookJs, hasNode, platform).runtime)} --status`;
    const st = statusLineState(data.statusLine as StatusLine | undefined, MARK);
    if (st === "unsupported") return { ok: false, error: "unsupported", message: "statusLine không phải dạng lệnh" };
    let next: Settings;
    if (st === "none") next = { ...data, statusLine: { type: "command", command: base } };
    else if (st === "ours" || st === "chained") next = { ...data, statusLine: rebaseStatusLine(data.statusLine as StatusLine, base) };
    else {
      const c = chainStatusLine(data.statusLine as StatusLine, base);
      if (!c) return { ok: false, error: "too-long", message: "lệnh status line quá dài để nối" };
      next = { ...data, statusLine: c };
    }
    const backup = write(file, raw, data, next);
    return { ok: true, changed: JSON.stringify(next) !== JSON.stringify(data), backup, state: statusLineState(next.statusLine as StatusLine | undefined, MARK) };
  } catch (e) {
    return { ok: false, error: e instanceof SettingsError ? "bad-json" : "failed", message: (e as Error).message };
  }
}

/** Tắt nhận số hạn mức: có nối → khôi phục status line gốc; chỉ của ta → xóa statusLine. Hook sự kiện không đổi. */
export function disableStatusChain(file: string): StatusChainResult {
  try {
    const { data, raw } = readSettings(file);
    if (!isOurStatus(data.statusLine)) return { ok: true, changed: false, backup: null, state: statusLineState(data.statusLine as StatusLine | undefined, MARK) };
    const back = unchainStatusLine(data.statusLine as StatusLine);
    const next: Settings = { ...data };
    if (back) next.statusLine = back; else delete next.statusLine;
    const backup = write(file, raw, data, next);
    return { ok: true, changed: true, backup, state: statusLineState(next.statusLine as StatusLine | undefined, MARK) };
  } catch (e) {
    return { ok: false, error: e instanceof SettingsError ? "bad-json" : "failed", message: (e as Error).message };
  }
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

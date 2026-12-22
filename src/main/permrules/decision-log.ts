/**
 * Nhật ký quyết định (ndjson). Mỗi dòng đã che bí mật (`redact`) và cắt (`shorten`, lệnh ≤ 400 ký tự) TRƯỚC khi ghi.
 * KHÔNG import electron. Lỗi fs không bao giờ ném ra ngoài (nhật ký hỏng không được làm hỏng luồng duyệt quyền).
 * Xoay file: `decisions.ndjson` (hiện tại) + `decisions.1.ndjson` (cũ); mỗi file tối đa maxBytes/2 → tổng dung lượng ≤ maxBytes.
 * Không có timer: `prune()` tự chạy tối đa mỗi 6 giờ ngay trong `append`, hoặc gọi tay (lúc khởi động).
 */
import { DANGER_CATEGORIES, DEFAULT_LOG_KEEP_DAYS, isAgentId, type AgentId, type DangerCategory, type DecisionBy, type DecisionLogEntry, type DecisionResult } from "../../core/agent-types";
import { shorten } from "../../core/redact";
import { realFs, writeAtomic, type PermFs } from "./fs";

export const LOG_VERSION = 1;
export const MAX_LOG_COMMAND = 400;
export const DEFAULT_LOG_MAX_BYTES = 2 * 1024 * 1024;
const DAY = 86_400_000;
const PRUNE_EVERY_MS = 6 * 3_600_000;

export const DECISION_RESULTS: readonly DecisionResult[] = ["allow", "deny", "terminal", "closed", "auto-rule", "auto-safe", "expired", "released"];
export const DECISION_BYS: readonly DecisionBy[] = ["island", "phone", "terminal", "rule", "safe-list", "system"];

export interface DecisionLogOptions {
  /** Thư mục chứa `decisions.ndjson`. */
  dir: string;
  keepDays: number | (() => number);
  enabled: boolean | (() => boolean);
  now: () => number;
  fs?: PermFs;
  /** Trần tổng dung lượng (mặc định 2 MB). */
  maxBytes?: number;
  newId?: () => string;
}

export type LogInput = Omit<DecisionLogEntry, "id" | "ts" | "danger" | "project" | "sessionId"> & { id?: string; ts?: number; danger?: readonly DangerCategory[]; project?: string; sessionId?: string };
export interface LogQuery { limit?: number; before?: number; result?: DecisionResult; agent?: AgentId }
export interface ExportResult { ok: boolean; path?: string; count: number; error?: string }

export interface DecisionLog {
  /** Ghi một dòng (đã che/cắt). Trả về bản đã ghi, hoặc null khi tắt/không hợp lệ/lỗi ghi. */
  append(entry: LogInput): DecisionLogEntry | null;
  /** Mới nhất trước. `before` = chỉ lấy ts < before (phân trang). limit mặc định 100, tối đa 1000. */
  query(q?: LogQuery): DecisionLogEntry[];
  /** JSON có phiên bản: { version, exportedAt, count, entries } (ghi nguyên tử). */
  exportTo(path: string): ExportResult;
  /** Xóa toàn bộ; trả về số dòng đã xóa. */
  clear(): number;
  /** Bỏ các dòng quá keepDays ngày; trả về số dòng đã bỏ. */
  prune(): number;
  lastError(): string | null;
}

let counter = 0;
const defaultId = () => `d-${Date.now().toString(36)}-${(++counter).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** Chuẩn hóa + che một dòng. null nếu thiếu trường bắt buộc / giá trị ngoài hợp đồng. */
export function sanitizeEntry(e: LogInput, now: number, newId: () => string): DecisionLogEntry | null {
  if (!isAgentId(e.agent) || !DECISION_RESULTS.includes(e.result) || !DECISION_BYS.includes(e.by)) return null;
  const danger = [...new Set((e.danger ?? []).filter((d): d is DangerCategory => DANGER_CATEGORIES.includes(d)))];
  const out: DecisionLogEntry = {
    id: typeof e.id === "string" && e.id ? shorten(e.id, 80) : newId(),
    ts: typeof e.ts === "number" && Number.isFinite(e.ts) ? e.ts : now,
    agent: e.agent,
    sessionId: shorten(String(e.sessionId ?? ""), 100),
    project: shorten(String(e.project ?? ""), 120),
    tool: shorten(String(e.tool ?? ""), 60),
    command: shorten(String(e.command ?? ""), MAX_LOG_COMMAND),
    danger,
    result: e.result,
    by: e.by,
  };
  if (e.ruleId) out.ruleId = shorten(String(e.ruleId), 80);
  if (e.env) out.env = shorten(String(e.env), 60);
  return out;
}

function parseLine(line: string): DecisionLogEntry | null {
  if (!line) return null;
  try {
    const o = JSON.parse(line) as Partial<DecisionLogEntry>;
    if (!o || typeof o !== "object" || typeof o.ts !== "number" || typeof o.id !== "string" || !isAgentId(o.agent) || !DECISION_RESULTS.includes(o.result as DecisionResult)) return null;
    return o as DecisionLogEntry;
  } catch { return null; }
}

export function createDecisionLog(opts: DecisionLogOptions): DecisionLog {
  const fs = opts.fs ?? realFs;
  const sep = opts.dir.includes("\\") && !opts.dir.includes("/") ? "\\" : "/";
  const cur = `${opts.dir.replace(/[\\/]+$/, "")}${sep}decisions.ndjson`;
  const old = `${opts.dir.replace(/[\\/]+$/, "")}${sep}decisions.1.ndjson`;
  const maxBytes = Math.max(2048, opts.maxBytes ?? DEFAULT_LOG_MAX_BYTES);
  const half = Math.floor(maxBytes / 2);
  const newId = opts.newId ?? defaultId;
  const on = () => (typeof opts.enabled === "function" ? opts.enabled() : opts.enabled);
  const keep = () => { const k = typeof opts.keepDays === "function" ? opts.keepDays() : opts.keepDays; return Number.isFinite(k) && k >= 1 ? Math.min(Math.floor(k), 3650) : DEFAULT_LOG_KEEP_DAYS; };
  let err: string | null = null;
  let size: number | null = null; // kích thước file hiện tại (ước tính trong RAM)
  let lastPrune = opts.now();

  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
  const readEntries = (file: string): DecisionLogEntry[] => {
    try {
      if (!fs.existsSync(file)) return [];
      const out: DecisionLogEntry[] = [];
      for (const l of fs.readFileSync(file, "utf8").split("\n")) { const e = parseLine(l.trim()); if (e) out.push(e); }
      return out;
    } catch (e) { err = msg(e); return []; }
  };
  const rewrite = (file: string, entries: DecisionLogEntry[]) => {
    if (entries.length === 0) { try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (e) { err = msg(e); } return; }
    try { writeAtomic(fs, file, entries.map((e) => JSON.stringify(e)).join("\n") + "\n", { backup: false }); } catch (e) { err = msg(e); } // ndjson: đã tự bỏ dòng hỏng khi đọc, không cần .bak
  };

  function prune(): number {
    const cutoff = opts.now() - keep() * DAY;
    lastPrune = opts.now();
    let removed = 0;
    for (const f of [old, cur]) {
      const all = readEntries(f);
      const kept = all.filter((e) => e.ts >= cutoff);
      if (kept.length !== all.length) { removed += all.length - kept.length; rewrite(f, kept); if (f === cur) size = null; }
    }
    return removed;
  }

  return {
    append(entry) {
      if (!on()) return null;
      const e = sanitizeEntry(entry, opts.now(), newId);
      if (!e) return null;
      const line = JSON.stringify(e) + "\n";
      try {
        fs.mkdirSync(opts.dir, { recursive: true });
        if (size === null) { try { size = fs.existsSync(cur) ? fs.statSync(cur).size : 0; } catch { size = 0; } }
        const bytes = Buffer.byteLength(line); // file đo bằng BYTE: chữ có dấu chiếm 2–3 byte, đếm ký tự sẽ làm file vượt trần
        if (size > 0 && size + bytes > half) {
          try { if (fs.existsSync(old)) fs.unlinkSync(old); } catch { /* bỏ qua */ }
          fs.renameSync(cur, old);
          size = 0;
        }
        fs.appendFileSync(cur, line);
        size += bytes;
        err = null;
      } catch (ex) { err = msg(ex); size = null; return null; }
      if (opts.now() - lastPrune >= PRUNE_EVERY_MS) prune();
      return e;
    },
    query(q = {}) {
      const l = Math.floor(q.limit ?? 100);
      const limit = l >= 1 ? Math.min(l, 1000) : 100;
      let all = [...readEntries(old), ...readEntries(cur)];
      if (typeof q.before === "number") all = all.filter((e) => e.ts < q.before!);
      if (q.result) all = all.filter((e) => e.result === q.result);
      if (q.agent) all = all.filter((e) => e.agent === q.agent);
      // Ổn định: cùng ts giữ thứ tự ghi (dòng ghi sau = mới hơn).
      return all.map((e, i) => ({ e, i })).sort((a, b) => b.e.ts - a.e.ts || b.i - a.i).slice(0, limit).map((x) => x.e);
    },
    exportTo(path) {
      const entries = [...readEntries(old), ...readEntries(cur)].sort((a, b) => a.ts - b.ts);
      try {
        writeAtomic(fs, path, JSON.stringify({ version: LOG_VERSION, exportedAt: opts.now(), count: entries.length, entries }, null, 2));
        return { ok: true, path, count: entries.length };
      } catch (e) { err = msg(e); return { ok: false, count: entries.length, error: msg(e) }; }
    },
    clear() {
      const n = readEntries(old).length + readEntries(cur).length;
      for (const f of [old, cur]) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (e) { err = msg(e); } }
      size = 0;
      return n;
    },
    prune,
    lastError: () => err,
  };
}

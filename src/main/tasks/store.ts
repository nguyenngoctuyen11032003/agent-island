/**
 * Lưu cục bộ `tasks.json` (đường dẫn truyền vào; không import electron).
 *  - Ghi nguyên tử: tệp tạm cùng thư mục → fsync → rename, kèm `.bak` (safe-fs, M11); tệp hỏng/cụt → khôi phục từ .bak (báo qua safe-fs).
 *  - Tệp hỏng (JSON sai, quá trần kích thước, hình dạng sai) → đổi tên thành `<tên>.corrupt-<ms>` rồi bắt đầu rỗng; dữ liệu không bị ghi đè.
 *  - Từng phần tử được kiểm hình dạng (normalizeTask); phần tử hỏng bị bỏ, và bản gốc được sao thành `.corrupt-<ms>` để không mất dữ liệu.
 *  - Trần: kích thước tệp (2 MiB) và số việc (TASK_MAX_COUNT).
 * Dữ liệu: { version, tasks, base (mốc đồng bộ cuối), hidden (remoteId đã xóa cục bộ), syncedAt }.
 */
import { copyFileSync } from "node:fs";
import { readJsonSafe, writeAtomic } from "../safe-fs";
import type { TaskItem } from "../../core/m8-types";
import { normalizeTask, REMOTE_SOURCES, TASK_MAX_COUNT, type RemoteSource } from "../../core/task-model";
import type { SyncBase } from "../../core/task-merge";

export const TASKS_FILE_MAX_BYTES = 2 * 1024 * 1024;
export const HIDDEN_MAX = 1000;

export interface TaskFile {
  version: 1;
  tasks: TaskItem[];
  base: SyncBase;
  /** Khóa "<nguồn>:<remoteId>" của việc nguồn ngoài mà người dùng đã xóa khỏi máy này. */
  hidden: string[];
  syncedAt: Partial<Record<RemoteSource, number>>;
}
export const emptyFile = (): TaskFile => ({ version: 1, tasks: [], base: {}, hidden: [], syncedAt: {} });

export interface TaskStore {
  /** Bản trong bộ nhớ (đọc từ đĩa lần đầu). Trả bản sao nông an toàn để sửa rồi `save`. */
  load(): TaskFile;
  /** Ghi nguyên tử. false nếu vượt trần/ghi lỗi: bản trong bộ nhớ giữ như trên đĩa (xem `lastError`). */
  save(f: TaskFile): boolean;
  /** Lý do lần `save` gần nhất hỏng: quá trần kích thước hay không ghi được ra đĩa. */
  lastError(): "full" | "disk" | null;
}

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function parseTaskFile(raw: unknown): { file: TaskFile; dropped: number } | null {
  if (!isRec(raw) || raw.version !== 1 || !Array.isArray(raw.tasks)) return null;
  const seen = new Set<string>();
  const tasks: TaskItem[] = [];
  let dropped = 0;
  for (const x of raw.tasks) {
    const t = normalizeTask(x);
    if (!t || seen.has(t.id) || tasks.length >= TASK_MAX_COUNT) { dropped++; continue; }
    seen.add(t.id);
    tasks.push(t);
  }
  const base: SyncBase = {};
  if (isRec(raw.base)) for (const [k, v] of Object.entries(raw.base)) if (seen.has(k) && typeof v === "number" && Number.isFinite(v) && v >= 0) base[k] = v;
  const hidden = Array.isArray(raw.hidden) ? raw.hidden.filter((h): h is string => typeof h === "string" && h.length > 0 && h.length <= 400).slice(-HIDDEN_MAX) : [];
  const syncedAt: TaskFile["syncedAt"] = {};
  if (isRec(raw.syncedAt)) for (const s of REMOTE_SOURCES) { const v = raw.syncedAt[s]; if (typeof v === "number" && Number.isFinite(v) && v >= 0) syncedAt[s] = v; }
  return { file: { version: 1, tasks, base, hidden, syncedAt }, dropped };
}

export function createTaskStore(o: { path: string; now?: () => number; log?: (m: string) => void }): TaskStore {
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  let cache: TaskFile | null = null;
  let err: "full" | "disk" | null = null;
  let locked = false;
  const quarantine = (why: string): void => {
    const dest = `${o.path}.corrupt-${now()}`;
    try { copyFileSync(o.path, dest); log(`tasks: ${why}, đã giữ bản gốc ở ${dest}`); } catch { /* không giữ được thì thôi, không chặn */ }
  };
  const read = (): TaskFile => {
    let dropped = 0;
    const r = readJsonSafe<TaskFile>(o.path, {
      label: "tasks", now, maxBytes: TASKS_FILE_MAX_BYTES,
      shape: (raw) => { const p = parseTaskFile(raw); if (!p) return undefined; dropped = p.dropped; return p.file; },
      quarantine: (f, t) => `${f}.corrupt-${t}`,
      ...(locked ? { readRetries: 0 } : {}),
    });
    locked = r.unreadable; // đang bị khóa: chưa coi đây là dữ liệu thật, lần dùng sau đọc lại
    if (r.lost) log(`tasks: tệp hỏng và không có bản sao lưu, đã giữ bản gốc ở ${r.quarantinedTo ?? "(không giữ được)"}`);
    else if (r.restored) log(`tasks: tệp hỏng, đã khôi phục từ bản sao lưu${r.quarantinedTo ? `; bản hỏng giữ ở ${r.quarantinedTo}` : ""}`);
    if (!r.value) return emptyFile();
    if (r.source === "main" && dropped > 0) quarantine(`bỏ ${dropped} phần tử hỏng`);
    return r.value;
  };
  return {
    load() {
      const cur = cache ?? read();
      if (!locked) cache = cur;
      return { ...cur, tasks: [...cur.tasks], base: { ...cur.base }, hidden: [...cur.hidden], syncedAt: { ...cur.syncedAt } };
    },
    save(f) {
      const next: TaskFile = { version: 1, tasks: f.tasks.slice(0, TASK_MAX_COUNT), base: f.base, hidden: f.hidden.slice(-HIDDEN_MAX), syncedAt: f.syncedAt };
      const json = JSON.stringify(next);
      if (Buffer.byteLength(json) > TASKS_FILE_MAX_BYTES) { log("tasks: vượt trần kích thước tệp, không ghi"); err = "full"; return false; }
      if (locked) { log("tasks: tệp đang bị khóa, chưa ghi"); err = "disk"; return false; }
      try {
        writeAtomic(o.path, json, { mode: 0o600, now, backup: { minIntervalMs: 60_000 } });
        cache = next;
        err = null;
        return true;
      } catch {
        log("tasks: ghi tệp lỗi");
        err = "disk";
        return false;
      }
    },
    lastError: () => err,
  };
}

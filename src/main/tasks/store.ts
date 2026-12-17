/**
 * Lưu cục bộ `tasks.json` (đường dẫn truyền vào; không import electron).
 *  - Ghi nguyên tử: tệp tạm cùng thư mục rồi rename.
 *  - Tệp hỏng (JSON sai, quá trần kích thước, hình dạng sai) → đổi tên thành `<tên>.corrupt-<ms>` rồi bắt đầu rỗng; dữ liệu không bị ghi đè.
 *  - Từng phần tử được kiểm hình dạng (normalizeTask); phần tử hỏng bị bỏ, và bản gốc được sao thành `.corrupt-<ms>` để không mất dữ liệu.
 *  - Trần: kích thước tệp (2 MiB) và số việc (TASK_MAX_COUNT).
 * Dữ liệu: { version, tasks, base (mốc đồng bộ cuối), hidden (remoteId đã xóa cục bộ), syncedAt }.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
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
  /** Ghi nguyên tử. false nếu vượt trần/ghi lỗi (bản trong bộ nhớ vẫn là bản mới). */
  save(f: TaskFile): boolean;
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
  const quarantine = (why: string, copy: boolean): void => {
    const dest = `${o.path}.corrupt-${now()}`;
    try { if (copy) copyFileSync(o.path, dest); else renameSync(o.path, dest); log(`tasks: ${why}, đã giữ bản gốc ở ${dest}`); } catch { /* không giữ được thì thôi, không chặn */ }
  };
  const read = (): TaskFile => {
    if (!existsSync(o.path)) return emptyFile();
    try {
      if (statSync(o.path).size > TASKS_FILE_MAX_BYTES) { quarantine("tệp quá lớn", false); return emptyFile(); }
      const parsed = parseTaskFile(JSON.parse(readFileSync(o.path, "utf8")));
      if (!parsed) { quarantine("hình dạng tệp sai", false); return emptyFile(); }
      if (parsed.dropped > 0) quarantine(`bỏ ${parsed.dropped} phần tử hỏng`, true);
      return parsed.file;
    } catch {
      quarantine("JSON hỏng", false);
      return emptyFile();
    }
  };
  return {
    load() {
      cache ??= read();
      return { ...cache, tasks: [...cache.tasks], base: { ...cache.base }, hidden: [...cache.hidden], syncedAt: { ...cache.syncedAt } };
    },
    save(f) {
      const next: TaskFile = { version: 1, tasks: f.tasks.slice(0, TASK_MAX_COUNT), base: f.base, hidden: f.hidden.slice(-HIDDEN_MAX), syncedAt: f.syncedAt };
      cache = next;
      const json = JSON.stringify(next);
      if (Buffer.byteLength(json) > TASKS_FILE_MAX_BYTES) { log("tasks: vượt trần kích thước tệp, không ghi"); return false; }
      const tmp = `${o.path}.tmp-${process.pid}`;
      try {
        mkdirSync(dirname(o.path), { recursive: true });
        writeFileSync(tmp, json, { encoding: "utf8", mode: 0o600 });
        renameSync(tmp, o.path);
        return true;
      } catch {
        try { unlinkSync(tmp); } catch { /* không có thì thôi */ }
        log("tasks: ghi tệp lỗi");
        return false;
      }
    },
  };
}

/**
 * Kho lời nhắc (JSON nguyên tử). KHÔNG import electron; đường dẫn, đồng hồ, fs tiêm vào.
 *  - Ghi: file tạm → fsync → đổi tên + `.bak` (safe-fs, M11); không bao giờ để lại file nửa chừng. Lỗi ghi KHÔNG ném: bộ nhớ vẫn đúng, `lastError()` báo lỗi.
 *  - Đọc: kiểm hình dạng từng phần tử (phần tử hỏng bị bỏ); file hỏng → khôi phục từ .bak (báo qua safe-fs); không còn bản nào → đổi tên `<file>.corrupt-<ms>` và bắt đầu rỗng.
 *  - Dọn: nhắc một lần đã bắn giữ tối đa 30 ngày và 50 mục.
 */
import { MAX_FIRED_HISTORY, FIRED_RETENTION_MS, REMINDER_ID_MAX, type StoredReminder } from "../../core/rmd-types";
import { MAX_REMINDER_TEXT } from "../../core/rmd-parse";
import { normExe } from "../../core/rmd-apps";
import { readJsonVia, realFs, writeAtomic, type PermFs } from "../permrules/fs";

export interface ReminderStoreOptions { file: string; now: () => number; fs?: PermFs }

export interface ReminderStore {
  /** Bản sao (sửa không ảnh hưởng kho). Thứ tự = thứ tự tạo. */
  list(): StoredReminder[];
  get(id: string): StoredReminder | undefined;
  add(r: StoredReminder): boolean;
  /** Sửa tại chỗ rồi ghi. Trả về bản sao mới, hoặc undefined nếu không có. */
  update(id: string, fn: (r: StoredReminder) => void): StoredReminder | undefined;
  remove(id: string): boolean;
  /** Dọn nhắc đã bắn quá hạn / quá số lượng. Trả về số mục đã xóa. */
  prune(): number;
  lastError(): string | null;
  /** reminders.json tồn tại nhưng đang bị khóa nên chưa đọc được: danh sách chưa đầy đủ, dịch vụ cần thử lại. Mỗi lần gọi là một lần thử đọc. */
  blocked(): boolean;
}

const clone = (r: StoredReminder): StoredReminder => ({ ...r, trigger: { ...r.trigger } });
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Kiểm và chuẩn hóa một phần tử đọc từ đĩa. undefined = bỏ. */
export function sanitize(x: unknown): StoredReminder | undefined {
  if (!x || typeof x !== "object") return undefined;
  const o = x as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id || o.id.length > REMINDER_ID_MAX) return undefined;
  if (typeof o.text !== "string") return undefined;
  const text = o.text.trim().slice(0, MAX_REMINDER_TEXT);
  if (!text) return undefined;
  if (!finite(o.createdAt)) return undefined;
  const t = o.trigger as Record<string, unknown> | undefined;
  if (!t || typeof t !== "object") return undefined;
  let trigger: StoredReminder["trigger"];
  if (t.kind === "time" && finite(t.at)) trigger = { kind: "time", at: t.at };
  else if (t.kind === "app" && typeof t.app === "string" && normExe(t.app)) trigger = { kind: "app", app: normExe(t.app) };
  else return undefined;
  const out: StoredReminder = { id: o.id, text, trigger, createdAt: o.createdAt };
  if (finite(o.firedAt)) out.firedAt = o.firedAt;
  if (trigger.kind === "time" && (o.repeat === "daily" || o.repeat === "weekdays")) out.repeat = o.repeat;
  else if (o.repeat === "once") out.repeat = "once";
  if (finite(o.snoozeUntil)) out.snoozeUntil = o.snoozeUntil;
  if (isRepeating(out) && finite(o.wall) && Number.isInteger(o.wall) && o.wall >= 0 && o.wall < 1440) out.wall = o.wall;
  return out;
}

export const isRepeating = (r: { repeat?: string }): boolean => r.repeat === "daily" || r.repeat === "weekdays";
/** Đang chờ: nhắc lặp luôn chờ; nhắc một lần chờ tới khi bắn. */
export const isPending = (r: StoredReminder): boolean => isRepeating(r) || r.firedAt === undefined;

export function createReminderStore(opts: ReminderStoreOptions): ReminderStore {
  const fs = opts.fs ?? realFs;
  const { file, now } = opts;
  let items: StoredReminder[] = [];
  let err: string | null = null;
  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

  let locked = false;
  function load(readRetries?: number): void {
    const r = readJsonVia<unknown[]>(fs, file, {
      label: "remind", now,
      shape: (p) => (Array.isArray(p) ? p : p && typeof p === "object" && Array.isArray((p as { items?: unknown }).items) ? (p as { items: unknown[] }).items : undefined),
      quarantine: (f, t) => `${f}.corrupt-${t}`,
      ...(readRetries === undefined ? {} : { readRetries }),
    });
    locked = r.unreadable;
    items = [];
    if (!locked) err = null;
    if (r.unreadable && r.value === undefined) err = "không đọc được reminders.json (đang bị khóa?)";
    const list = r.value;
    if (!list) return;
    const seen = new Set<string>();
    for (const x of list) {
      const rem = sanitize(x);
      if (!rem || seen.has(rem.id)) continue;
      seen.add(rem.id);
      items.push(rem);
    }
  }

  function persist(): void {
    try { writeAtomic(fs, file, JSON.stringify({ v: 1, items }, null, 1)); err = null; } catch (e) { err = msg(e); }
  }

  load();
  /** Còn khóa thì thử đọc lại (không chờ) trước mỗi thao tác: không bao giờ sửa trên danh sách thiếu. */
  const ensure = (): boolean => { if (locked) load(0); return !locked; };

  const store: ReminderStore = {
    list: () => { ensure(); return items.map(clone); },
    get: (id) => { ensure(); const r = items.find((x) => x.id === id); return r ? clone(r) : undefined; },
    add(r) {
      const s = sanitize(r);
      if (!ensure() || !s || items.some((x) => x.id === s.id)) return false;
      items.push(s);
      persist();
      return true;
    },
    update(id, fn) {
      if (!ensure()) return undefined;
      const i = items.findIndex((x) => x.id === id);
      if (i < 0) return undefined;
      const draft = clone(items[i] as StoredReminder);
      fn(draft);
      const s = sanitize(draft);
      if (!s) return undefined;
      items[i] = s;
      persist();
      return clone(s);
    },
    remove(id) {
      if (!ensure()) return false;
      const n = items.length;
      items = items.filter((x) => x.id !== id);
      if (items.length === n) return false;
      persist();
      return true;
    },
    prune() {
      if (!ensure()) return 0;
      const t = now();
      const keep = (r: StoredReminder) => isPending(r) || (r.firedAt !== undefined && t - r.firedAt <= FIRED_RETENTION_MS);
      let next = items.filter(keep);
      const fired = next.filter((r) => !isPending(r)).sort((a, b) => (b.firedAt ?? 0) - (a.firedAt ?? 0));
      const drop = new Set(fired.slice(MAX_FIRED_HISTORY).map((r) => r.id));
      if (drop.size) next = next.filter((r) => !drop.has(r.id));
      const removed = items.length - next.length;
      if (removed) { items = next; persist(); }
      return removed;
    },
    lastError: () => err,
    blocked: () => !ensure(),
  };
  return store;
}

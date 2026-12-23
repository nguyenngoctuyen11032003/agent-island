/**
 * Dịch vụ "Việc cần làm" phía main (không import electron): lưu cục bộ + thao tác + đồng bộ nguồn ngoài theo yêu cầu/định kỳ.
 *
 * Đồng bộ:
 *  - Chỉ chạy cho nguồn người dùng đã bật (settings.enabled && settings.google|microsoft). Không bật = không timer, không mạng.
 *  - Có token mới gọi mạng (không token → "needs-login", không fetch). Token lấy qua `getTokenFor(source)` do người tích hợp cung cấp.
 *  - Chu kỳ mặc định 10 phút, sàn 5 phút; đồng bộ ngay khi bấm (`sync`) hoặc khi vừa bật nguồn; sửa/đánh dấu xong việc nguồn ngoài thì đẩy sớm.
 *  - Mỗi nguồn một lần đồng bộ tại một thời điểm (đến thêm trong lúc chạy → chạy lại một lần sau đó).
 */
import type { TaskItem, TasksSettings } from "../../core/m8-types";
import { markPushed, mergeSource } from "../../core/task-merge";
import { addTask, createTask, editTask, findTask, linkTask, REMOTE_SOURCES, removeTask, toggleTask, type RemoteSource, type TaskLink } from "../../core/task-model";
import { parseQuickTask } from "../../core/task-quick";
import { sortTasks } from "../../core/task-sort";
import { createGoogleTasksSource } from "./google";
import { createMicrosoftTodoSource } from "./microsoft";
import { createTaskStore, type TaskFile } from "./store";
import type { Failure, FetchLike, RemoteTaskSource, SourceState, SourceStatus } from "./types";

export const MIN_SYNC_INTERVAL_MS = 5 * 60_000;
export const DEFAULT_SYNC_INTERVAL_MS = 10 * 60_000;
export const FIRST_SYNC_DELAY_MS = 3000;

export type TaskError = "invalid" | "full" | "disk" | "disabled" | "not-found";
export type TaskResult = { ok: true; task: TaskItem } | { ok: false; error: TaskError };
export interface AddInput { title: string; due?: number | null; /** true = phân tích "mua sữa ngày mai" thành tiêu đề + hạn. */ quick?: boolean }

export interface Scheduler { set(fn: () => void, ms: number): unknown; clear(h: unknown): void }
const realScheduler: Scheduler = {
  set: (fn, ms) => { const h = setTimeout(fn, ms); h.unref?.(); return h; },
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** Do người tích hợp cung cấp (xem NOTES/tools-tasks.md). */
export interface TaskDeps {
  /** Access token còn hạn của tài khoản đã đăng nhập cho nguồn đó, hoặc null. Tự làm mới nếu cần. Không bao giờ log token. */
  getTokenFor(source: RemoteSource): Promise<string | null>;
  /** `net.fetch` của Electron (dùng proxy hệ thống) hoặc `fetch` của Node. Mặc định: fetch toàn cục. */
  fetch?: FetchLike;
}

export interface ServiceOptions extends TaskDeps {
  /** Đường dẫn tasks.json. */
  path: string;
  settings(): TasksSettings;
  onChange?(info: { reason: "local" | "sync"; count: number }): void;
  log?: (m: string) => void;
  now?: () => number;
  rnd?: () => number;
  scheduler?: Scheduler;
  sleep?: (ms: number) => Promise<void>;
  syncIntervalMs?: number;
  /** Chèn nguồn giả (test). */
  sources?: Partial<Record<RemoteSource, RemoteTaskSource>>;
  baseUrls?: Partial<Record<RemoteSource, string>>;
}

export interface TaskService {
  list(): TaskItem[];
  add(input: AddInput): TaskResult;
  toggle(id: string, done?: boolean): TaskResult;
  edit(id: string, patch: { title?: string; due?: number | null }): TaskResult;
  remove(id: string): { ok: boolean };
  link(id: string, link: TaskLink | null): TaskResult;
  sources(): SourceStatus[];
  /** Đồng bộ ngay (một nguồn hoặc mọi nguồn đang bật) rồi trả trạng thái. */
  sync(source?: RemoteSource): Promise<SourceStatus[]>;
  /** Gọi một lần khi khởi động: nếu có nguồn bật thì hẹn lần đồng bộ đầu sau vài giây (không chặn khởi động). */
  start(): void;
  /** Gọi lại khi cài đặt đổi: bật/tắt timer, đồng bộ ngay khi vừa bật một nguồn. */
  applySettings(): void;
  dispose(): void;
}

interface Live { state: SourceState; syncing: boolean; detail?: string; retryAfterMs?: number; lastSyncAt?: number }

export function createTaskService(o: ServiceOptions): TaskService {
  const now = o.now ?? Date.now;
  const rnd = o.rnd ?? Math.random;
  const log = o.log ?? (() => {});
  const sch = o.scheduler ?? realScheduler;
  const interval = Math.max(MIN_SYNC_INTERVAL_MS, o.syncIntervalMs ?? DEFAULT_SYNC_INTERVAL_MS);
  const store = createTaskStore({ path: o.path, now, log });
  const fetchFn: FetchLike = o.fetch ?? ((url, init) => fetch(url, init));

  const src: Record<RemoteSource, RemoteTaskSource> = {
    google: o.sources?.google ?? createGoogleTasksSource({ fetch: fetchFn, getToken: () => o.getTokenFor("google"), baseUrl: o.baseUrls?.google, sleep: o.sleep, now }),
    microsoft: o.sources?.microsoft ?? createMicrosoftTodoSource({ fetch: fetchFn, getToken: () => o.getTokenFor("microsoft"), baseUrl: o.baseUrls?.microsoft, sleep: o.sleep, now }),
  };
  const live: Record<RemoteSource, Live> = { google: { state: "idle", syncing: false }, microsoft: { state: "idle", syncing: false } };
  for (const s of REMOTE_SOURCES) { const at = store.load().syncedAt[s]; if (at !== undefined) live[s].lastSyncAt = at; }
  const inflight: Partial<Record<RemoteSource, Promise<void>>> = {};
  const rerun: Partial<Record<RemoteSource, boolean>> = {};
  let timer: unknown = null;
  /** Đang chạy một vòng đồng bộ do timer gọi (timer đã nổ, vòng kế sẽ được hẹn khi xong). */
  let cycle = false;
  let disposed = false;
  let prevEnabled: Record<RemoteSource, boolean> = { google: false, microsoft: false };

  const enabled = (s: RemoteSource): boolean => { const c = o.settings(); return c.enabled && c[s]; };
  const anyEnabled = (): boolean => REMOTE_SOURCES.some(enabled);
  const emit = (reason: "local" | "sync"): void => { try { o.onChange?.({ reason, count: store.load().tasks.length }); } catch { /* người nghe lỗi không được làm hỏng dịch vụ */ } };

  const mutate = (fn: (f: TaskFile) => TaskResult, pick?: (r: TaskResult) => RemoteSource | undefined): TaskResult => {
    const f = store.load();
    const r = fn(f);
    if (!r.ok) return r;
    if (!store.save(f)) return { ok: false, error: store.lastError() ?? "disk" };
    emit("local");
    const rs = pick?.(r);
    if (rs && enabled(rs)) void syncSource(rs);
    return r;
  };
  const pushSource = (r: TaskResult): RemoteSource | undefined => (r.ok && r.task.source !== "local" ? r.task.source : undefined);

  // ───────────── thao tác cục bộ ─────────────
  const add: TaskService["add"] = (input) => {
    if (!o.settings().enabled) return { ok: false, error: "disabled" };
    if (!input || typeof input.title !== "string") return { ok: false, error: "invalid" };
    const q = input.quick ? parseQuickTask(input.title, now()) : null;
    const made = createTask({ title: q ? q.title : input.title, due: q ? q.due : input.due }, { now: now(), rnd });
    if (!made) return { ok: false, error: "invalid" };
    return mutate((f) => {
      // Id trùng (cùng mili giây và cùng số ngẫu nhiên: cực hiếm) → thêm hậu tố thay vì từ chối.
      let t = made;
      for (let i = 2; f.tasks.some((x) => x.id === t.id) && i < 50; i++) t = { ...made, id: `${made.id}_${i}` };
      const next = addTask(f.tasks, t);
      if (!next) return { ok: false, error: "full" };
      f.tasks = next;
      return { ok: true, task: t };
    });
  };
  const toggle: TaskService["toggle"] = (id, done) => mutate((f) => {
    const r = toggleTask(f.tasks, id, now(), done);
    if (!r) return { ok: false, error: "not-found" };
    f.tasks = r.tasks;
    return { ok: true, task: r.task };
  }, pushSource);
  const edit: TaskService["edit"] = (id, patch) => mutate((f) => {
    if (!findTask(f.tasks, id)) return { ok: false, error: "not-found" };
    const r = editTask(f.tasks, id, patch, now());
    if (!r) return { ok: false, error: "invalid" };
    f.tasks = r.tasks;
    return { ok: true, task: r.task };
  }, pushSource);
  const link: TaskService["link"] = (id, l) => mutate((f) => {
    if (!findTask(f.tasks, id)) return { ok: false, error: "not-found" };
    const r = linkTask(f.tasks, id, l);
    if (!r) return { ok: false, error: "invalid" };
    f.tasks = r.tasks;
    return { ok: true, task: r.task };
  });
  const remove: TaskService["remove"] = (id) => {
    const f = store.load();
    const r = removeTask(f.tasks, id);
    if (!r) return { ok: false };
    f.tasks = r.tasks;
    delete f.base[id];
    // Việc nguồn ngoài: chỉ xóa bản trên máy này (và nhớ để lần kéo sau không nhập lại). KHÔNG xóa trên Google/Microsoft.
    if (r.removed.source !== "local" && r.removed.remoteId && !f.hidden.includes(id)) f.hidden.push(id);
    if (!store.save(f)) return { ok: false };
    emit("local");
    return { ok: true };
  };

  // ───────────── đồng bộ ─────────────
  const setLive = (s: RemoteSource, p: Partial<Live>): void => { live[s] = { ...live[s], ...p }; if (p.detail === undefined && "detail" in p) delete live[s].detail; };

  async function runSync(s: RemoteSource): Promise<void> {
    setLive(s, { syncing: true });
    try {
      const pull = await src[s].pull();
      if (pull.kind !== "ok") { applyFailure(s, pull); return; }

      const f = store.load();
      const hidden = new Set(f.hidden.filter((h) => h.startsWith(`${s}:`)).map((h) => h.slice(s.length + 1)));
      const m = mergeSource({ source: s, local: f.tasks, remote: pull.tasks, base: f.base, complete: pull.complete, hidden });
      f.tasks = m.tasks;
      f.base = m.base;
      f.syncedAt[s] = now();
      store.save(f);
      setLive(s, { state: "ok", lastSyncAt: now(), detail: undefined, retryAfterMs: undefined });
      if (m.changed) emit("sync");

      for (const snap of m.pushes) {
        if (disposed) break;
        const r = await src[s].push(snap);
        const g = store.load();
        const cur = findTask(g.tasks, snap.id);
        if (r.kind === "ok") {
          if (cur && cur.updatedAt === snap.updatedAt) { const mp = markPushed(g.tasks, g.base, snap.id, r.updatedAt); g.tasks = mp.tasks; g.base = mp.base; }
          else if (cur) g.base[snap.id] = snap.updatedAt;
          store.save(g);
          emit("sync");
        } else if (r.kind === "gone") {
          if (cur) { const { remoteId: _r, ...rest } = cur; g.tasks = g.tasks.map((t) => (t.id === cur.id ? { ...rest, source: "local" as const } : t)); delete g.base[cur.id]; store.save(g); emit("sync"); }
        } else {
          if (r.kind === "forbidden") setLive(s, { state: "read-only", detail: "forbidden" });
          else applyFailure(s, r);
          break;
        }
      }
    } catch {
      log(`tasks: đồng bộ ${s} lỗi không mong đợi`);
      setLive(s, { state: "error", detail: "unexpected" });
    } finally {
      setLive(s, { syncing: false });
    }
  }
  function applyFailure(s: RemoteSource, f: Failure): void {
    if (f.kind === "needs-login") setLive(s, { state: "needs-login", detail: undefined, retryAfterMs: undefined });
    else if (f.kind === "forbidden") setLive(s, { state: "forbidden", detail: "forbidden", retryAfterMs: undefined });
    else if (f.kind === "rate-limited") setLive(s, { state: "rate-limited", retryAfterMs: f.retryAfterMs, detail: "rate-limit" });
    else if (f.kind === "error") setLive(s, { state: "error", detail: f.detail, retryAfterMs: undefined });
  }

  function syncSource(s: RemoteSource): Promise<void> {
    if (!enabled(s) || disposed) return Promise.resolve();
    const cur = inflight[s];
    if (cur) { rerun[s] = true; return cur; }
    const p = (async () => {
      do { rerun[s] = false; await runSync(s); } while (rerun[s] && enabled(s) && !disposed);
    })().finally(() => { delete inflight[s]; });
    inflight[s] = p;
    return p;
  }

  const statuses = (): SourceStatus[] => {
    const tasks = store.load().tasks;
    return REMOTE_SOURCES.map((s) => {
      const on = enabled(s), l = live[s];
      const st: SourceStatus = { source: s, enabled: on, state: on ? l.state : "off", syncing: l.syncing, count: tasks.filter((t) => t.source === s).length };
      if (l.lastSyncAt !== undefined) st.lastSyncAt = l.lastSyncAt;
      if (on && l.detail) st.detail = l.detail;
      if (on && l.retryAfterMs !== undefined) st.retryAfterMs = l.retryAfterMs;
      return st;
    });
  };

  const sync: TaskService["sync"] = async (s) => {
    const list = s ? [s] : REMOTE_SOURCES.filter(enabled);
    await Promise.all(list.map((x) => syncSource(x)));
    return statuses();
  };

  // ───────────── timer: chỉ tồn tại khi có nguồn bật ─────────────
  const stopTimer = (): void => { if (timer !== null) { sch.clear(timer); timer = null; } };
  const arm = (ms: number): void => {
    stopTimer();
    if (disposed || !anyEnabled()) return;
    timer = sch.set(() => {
      timer = null;
      cycle = true;
      void Promise.all(REMOTE_SOURCES.filter(enabled).map(syncSource)).finally(() => { cycle = false; arm(interval); });
    }, ms);
  };
  const applySettings: TaskService["applySettings"] = () => {
    if (disposed) return;
    const cur: Record<RemoteSource, boolean> = { google: enabled("google"), microsoft: enabled("microsoft") };
    const started = REMOTE_SOURCES.filter((s) => cur[s] && !prevEnabled[s]);
    for (const s of REMOTE_SOURCES) if (!cur[s]) setLive(s, { state: "idle", detail: undefined, retryAfterMs: undefined });
    prevEnabled = cur;
    if (!anyEnabled()) { stopTimer(); return; }
    for (const s of started) void syncSource(s);
    if (started.length || (timer === null && !cycle)) arm(interval);
  };

  const start: TaskService["start"] = () => {
    if (disposed) return;
    prevEnabled = { google: enabled("google"), microsoft: enabled("microsoft") };
    if (anyEnabled()) arm(FIRST_SYNC_DELAY_MS); else stopTimer();
  };

  return {
    list: () => sortTasks(store.load().tasks, now()),
    add, toggle, edit, remove, link,
    sources: statuses,
    sync,
    start, applySettings,
    dispose() { disposed = true; stopTimer(); },
  };
}

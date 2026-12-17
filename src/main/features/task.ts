import { join } from "node:path";
import type { TasksSettings } from "../../core/m8-types";
import { REMOTE_SOURCES, TASK_ID_MAX, TASK_LINK_MAX, type RemoteSource, type TaskLink } from "../../core/task-model";
import type { FeatureContext } from "../ipc-registry";
import { DATA_DIR } from "../paths";
import { fragmentOf } from "../settings-fragments";
import tasksFragment from "../settings-fragments/tasks";
import { createTaskService, type TaskDeps, type TaskService } from "../tasks/service";

/**
 * Feature "task" (M8, Prompt 12.2: Việc cần làm). TIỀN TỐ IPC `task:`, nhóm kênh TASK_CHANNELS (core/m8-types.ts).
 *   list → TaskItem[] (đã sắp: quá hạn → hôm nay → sắp tới → không hạn → xong)
 *   add(input) → { ok, task } | { ok:false, error }      input = chuỗi (cú pháp thêm nhanh "mua sữa ngày mai") hoặc { title, due?, quick? }
 *   toggle(id, done?) · edit(id, { title?, due? }) · remove(id) · link(id, { kind: "event"|"focus", id } | null)
 *   sources → SourceStatus[] (Google Tasks / Microsoft To Do: bật?, trạng thái, lần đồng bộ cuối)
 *   sync(source?) → SourceStatus[] sau khi đồng bộ ngay
 * Sự kiện: `task:changed` { reason: "local" | "sync" | "settings", count }.
 * Logic ở tasks/service.ts (không import electron). Token KHÔNG đi qua đây: người tích hợp gọi `configureTasks({ getTokenFor, fetch })`.
 */

const TITLE_IN_MAX = 1000;
const NO_DEPS: TaskDeps = { getTokenFor: async () => null };
let injected: TaskDeps | null = null;

/** Người tích hợp gọi (trước hoặc sau registerFeatures đều được). Chưa gọi → mọi nguồn ngoài báo "cần đăng nhập". */
export function configureTasks(d: TaskDeps): void { injected = d; }

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= TASK_ID_MAX;
const isTs = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 8.64e15;
const isSource = (v: unknown): v is RemoteSource => typeof v === "string" && (REMOTE_SOURCES as readonly string[]).includes(v);
const BAD = { ok: false as const, error: "invalid" as const };

export function parseLink(v: unknown): TaskLink | null | undefined {
  if (v === null) return null;
  const r = rec(v);
  if ((r.kind !== "event" && r.kind !== "focus") || typeof r.id !== "string" || r.id.length === 0 || r.id.length > TASK_LINK_MAX) return undefined;
  return { kind: r.kind, id: r.id };
}

export interface TaskFeatureOptions { path: string; deps?: () => TaskDeps; now?: () => number }

/** Tách ra để thử với ngữ cảnh giả. */
export function registerTasks(f: FeatureContext, opt: TaskFeatureOptions): TaskService {
  const cfg = (): TasksSettings => fragmentOf(f.settings(), tasksFragment);
  const deps = (): TaskDeps => opt.deps?.() ?? injected ?? NO_DEPS;
  const svc = createTaskService({
    path: opt.path,
    settings: cfg,
    getTokenFor: (s) => deps().getTokenFor(s),
    fetch: (url, init) => (deps().fetch ?? fetch)(url, init),
    now: opt.now,
    log: f.log,
    onChange: (i) => f.broadcast("task:changed", i),
  });

  f.handle("task:list", () => svc.list());
  f.handle("task:add", (_e, input) => {
    if (typeof input === "string") return input.length <= TITLE_IN_MAX ? svc.add({ title: input, quick: true }) : BAD;
    const r = rec(input);
    if (typeof r.title !== "string" || r.title.length > TITLE_IN_MAX) return BAD;
    if (r.due !== undefined && r.due !== null && !isTs(r.due)) return BAD;
    if (r.quick !== undefined && typeof r.quick !== "boolean") return BAD;
    return svc.add({ title: r.title, due: r.due as number | null | undefined, quick: r.quick === true });
  });
  f.handle("task:toggle", (_e, id, done) => (isId(id) && (done === undefined || typeof done === "boolean") ? svc.toggle(id, done) : BAD));
  f.handle("task:edit", (_e, id, patch) => {
    const p = rec(patch);
    if (!isId(id) || (p.title !== undefined && (typeof p.title !== "string" || p.title.length > TITLE_IN_MAX))) return BAD;
    if (p.due !== undefined && p.due !== null && !isTs(p.due)) return BAD;
    if (p.title === undefined && p.due === undefined) return BAD;
    return svc.edit(id, { ...(p.title !== undefined ? { title: p.title as string } : {}), ...(p.due !== undefined ? { due: p.due as number | null } : {}) });
  });
  f.handle("task:remove", (_e, id) => (isId(id) ? svc.remove(id) : { ok: false }));
  f.handle("task:link", (_e, id, link) => {
    const l = parseLink(link);
    return isId(id) && l !== undefined ? svc.link(id, l) : BAD;
  });
  f.handle("task:sources", () => svc.sources());
  f.handle("task:sync", async (_e, source) => {
    if (source !== undefined && !isSource(source)) return svc.sources();
    return svc.sync(source);
  });

  let prev = { ...cfg() };
  f.onSettings((next) => {
    const now = fragmentOf(next, tasksFragment);
    if (now.enabled === prev.enabled && now.google === prev.google && now.microsoft === prev.microsoft) return;
    prev = { ...now };
    svc.applySettings();
    f.broadcast("task:changed", { reason: "settings", count: svc.list().length });
  });
  svc.start();
  return svc;
}

let current: TaskService | null = null;
/** Dịch vụ việc đang chạy (cho Launcher và nơi khác trong main). */
export const taskService = (): TaskService | null => current;

export function register(f: FeatureContext): void {
  current = registerTasks(f, { path: join(DATA_DIR, "tasks.json") });
}

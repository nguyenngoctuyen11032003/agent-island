// Client IPC "task" (kênh = TASK_CHANNELS trong core/m8-types.ts). Dùng cầu window.island.task. Thiếu cầu → mọi lời gọi reject (giao diện hiện lỗi).
import type { TaskItem } from "../../core/m8-types";
import { normalizeTask, type TaskLink } from "../../core/task-model";
import { SOURCE_STATES, type SourceState, type SourceStatus } from "../../core/task-source";

export type { SourceStatus, SourceState };
export type TaskAddInput = string | { title: string; due?: number | null; quick?: boolean };
export type TaskReply = { ok: true; task: TaskItem } | { ok: false; error: string };

export interface TaskApi {
  list(): Promise<TaskItem[]>;
  add(input: TaskAddInput): Promise<TaskReply>;
  toggle(id: string, done?: boolean): Promise<TaskReply>;
  edit(id: string, patch: { title?: string; due?: number | null }): Promise<TaskReply>;
  remove(id: string): Promise<boolean>;
  link(id: string, link: TaskLink | null): Promise<TaskReply>;
  sources(): Promise<SourceStatus[]>;
  sync(source?: "google" | "microsoft"): Promise<SourceStatus[]>;
  /** `task:changed`. Trả hàm hủy. */
  onChanged(cb: () => void): () => void;
}

type Bridge = { invoke?: (name: string, ...args: unknown[]) => Promise<unknown>; on?: (event: string, cb: (data: unknown) => void) => () => void };
export function bridge(): Bridge | null {
  const b = (globalThis as unknown as { window?: { island?: { task?: Bridge } } }).window?.island?.task;
  return b && typeof b.invoke === "function" ? b : null;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
export function parseList(v: unknown): TaskItem[] {
  if (!Array.isArray(v)) throw new Error("bad list");
  return v.map(normalizeTask).filter((t): t is TaskItem => t !== null);
}
export function parseReply(v: unknown): TaskReply {
  const r = rec(v);
  if (r.ok === true) { const t = normalizeTask(r.task); if (t) return { ok: true, task: t }; throw new Error("bad reply"); }
  if (r.ok === false) return { ok: false, error: typeof r.error === "string" ? r.error : "error" };
  throw new Error("bad reply");
}
export function parseSources(v: unknown): SourceStatus[] {
  if (!Array.isArray(v)) throw new Error("bad sources");
  const out: SourceStatus[] = [];
  for (const x of v) {
    const r = rec(x);
    if ((r.source !== "google" && r.source !== "microsoft") || typeof r.state !== "string" || !(SOURCE_STATES as readonly string[]).includes(r.state)) continue;
    const s: SourceStatus = { source: r.source, enabled: r.enabled === true, state: r.state as SourceState, syncing: r.syncing === true, count: typeof r.count === "number" ? r.count : 0 };
    if (typeof r.lastSyncAt === "number") s.lastSyncAt = r.lastSyncAt;
    if (typeof r.detail === "string") s.detail = r.detail.slice(0, 40);
    if (typeof r.retryAfterMs === "number") s.retryAfterMs = r.retryAfterMs;
    out.push(s);
  }
  return out;
}

export function createTaskApi(get: () => Bridge | null = bridge): TaskApi {
  const call = (name: string, ...args: unknown[]): Promise<unknown> => {
    const b = get();
    return b?.invoke ? b.invoke(name, ...args) : Promise.reject(new Error("task bridge missing"));
  };
  return {
    list: async () => parseList(await call("list")),
    add: async (i) => parseReply(await call("add", i)),
    toggle: async (id, done) => parseReply(await call("toggle", id, done)),
    edit: async (id, p) => parseReply(await call("edit", id, p)),
    remove: async (id) => rec(await call("remove", id)).ok === true,
    link: async (id, l) => parseReply(await call("link", id, l)),
    sources: async () => parseSources(await call("sources")),
    sync: async (s) => parseSources(await call("sync", s)),
    onChanged: (cb) => { const b = get(); return b?.on ? b.on("changed", () => cb()) : () => {}; },
  };
}

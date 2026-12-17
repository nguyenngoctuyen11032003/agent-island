// Client IPC "focus" (kênh = FOCUS_CHANNELS trong core/m8-types.ts). Dùng cầu window.island.focus trực tiếp, thiếu cầu → mọi lời gọi reject.
import type { FocusPhase, FocusSessionState, FocusStats } from "../../core/m8-types";

export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;
export type Subscribe = (event: string, cb: (data: unknown) => void) => () => void;
export type StartReply = { ok: true; state: FocusSessionState } | { ok: false; error: string };

export interface FocusApi {
  state(): Promise<FocusSessionState>;
  start(i: { task?: string; minutes?: number; taskId?: string; subject?: string }): Promise<StartReply>;
  stop(): Promise<FocusSessionState>;
  setTask(task: string, taskId?: string | null): Promise<FocusSessionState>;
  stats(): Promise<FocusStats>;
  setBlocked(apps: string[]): Promise<string[]>;
  /** Sự kiện `focus:state`. Trả hàm hủy. */
  onState(cb: (s: FocusSessionState) => void): () => void;
}

type Bridge = { invoke?: Invoke; on?: Subscribe };
export function bridge(): Bridge | null {
  const b = (globalThis as unknown as { window?: { island?: { focus?: Bridge } } }).window?.island?.focus;
  return b && typeof b.invoke === "function" ? b : null;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const PHASES: readonly FocusPhase[] = ["idle", "focus", "break"];

export function parseState(v: unknown): FocusSessionState {
  const r = rec(v);
  if (!PHASES.includes(r.phase as FocusPhase) || typeof r.task !== "string" || !num(r.startedAt) || !num(r.endsAt)) throw new Error("bad state");
  return {
    phase: r.phase as FocusPhase, task: r.task, startedAt: r.startedAt, endsAt: r.endsAt,
    ...(typeof r.taskId === "string" ? { taskId: r.taskId } : {}), ...(typeof r.subject === "string" ? { subject: r.subject } : {}),
    blockedApps: Array.isArray(r.blockedApps) ? r.blockedApps.filter((x): x is string => typeof x === "string") : [],
  };
}
export function parseStats(v: unknown): FocusStats {
  const r = rec(v);
  if (!num(r.todayMs) || !num(r.weekMs) || !num(r.sessionsToday) || !Array.isArray(r.last7) || !Array.isArray(r.byTask)) throw new Error("bad stats");
  const l7 = r.last7 as unknown[];
  const days: Record<string, number> = {};
  for (const [k, x] of Object.entries(rec(r.days))) if (num(x)) days[k] = x;
  return {
    days, sessionsToday: r.sessionsToday, todayMs: r.todayMs, weekMs: r.weekMs,
    last7: Array.from({ length: 7 }, (_, i) => { const x = l7[i]; return num(x) ? x : 0; }),
    byTask: (r.byTask as unknown[]).flatMap((x) => { const o = rec(x); return typeof o.task === "string" && num(o.ms) ? [{ task: o.task, ms: o.ms }] : []; }),
  };
}
function parseStartReply(v: unknown): StartReply {
  const r = rec(v);
  if (r.ok === true) return { ok: true, state: parseState(r.state) };
  return { ok: false, error: typeof r.error === "string" ? r.error : "error" };
}

export function createFocusApi(b: Bridge | null = bridge()): FocusApi {
  const call = (name: string, ...args: unknown[]): Promise<unknown> => (b?.invoke ? b.invoke(name, ...args) : Promise.reject(new Error("no bridge")));
  const stateOf = (v: unknown) => parseState(rec(v).state ?? v);
  return {
    state: async () => parseState(await call("state")),
    start: async (i) => parseStartReply(await call("start", i)),
    stop: async () => stateOf(await call("stop")),
    setTask: async (task, taskId) => stateOf(await call("setTask", task, taskId)),
    stats: async () => parseStats(await call("stats")),
    setBlocked: async (apps) => { const r = rec(await call("setBlocked", apps)); return Array.isArray(r.apps) ? r.apps.filter((x): x is string => typeof x === "string") : []; },
    onState: (cb) => (b?.on ? b.on("state", (d) => { try { cb(parseState(d)); } catch { /* gói tin lạ: bỏ */ } }) : () => {}),
  };
}

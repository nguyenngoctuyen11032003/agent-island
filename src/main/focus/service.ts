/**
 * Dịch vụ Focus session (M8, Prompt 12.2). KHÔNG import "electron": thư mục dữ liệu, fs, đồng hồ, timer đều truyền vào.
 * Điều khiển module Pomodoro hiện có (đồng hồ + Không làm phiền + island) qua giao diện FocusRuntime, ghi thống kê theo ngày
 * vào focus.json (lưu gộp, trễ `saveDelayMs`), và quyết định chặn thông báo theo ứng dụng.
 * Ghi nhận thời gian cho môn học (study.recordFocus) vẫn đi qua `pomodoro.setOnFocusDone` như trước: service KHÔNG gọi lại để khỏi tính hai lần.
 * Không có timer nào chạy ngoài timer lưu gộp (chỉ tồn tại khi có dữ liệu chưa lưu) và nhịp của Pomodoro khi đang chạy một pha.
 */
import { normalizeAppList, shouldSuppressNotification } from "../../core/focus-block";
import { addRecord, buildStats, cleanTaskName, countsAsSession } from "../../core/focus-stats";
import { DEFAULT_FOCUS_SETTINGS, type FocusSessionState, type FocusSettings, type FocusStats } from "../../core/m8-types";
import type { PomodoroEvent, PomodoroState } from "../modules/pomodoro";
import { openFocusStore, type FocusFs, type FocusStore } from "./store";

/** Phần của module Pomodoro mà service dùng (để thử bằng bản thật hoặc bản giả). */
export interface FocusRuntime {
  state(): PomodoroState;
  beginFocus(i: { minutes: number; task?: string; taskId?: string; subject?: string }): boolean;
  begin(mode: "focus" | "break" | "timer", minutes: number, label?: string, subject?: string): void;
  cancel(): void;
  retag(patch: { task?: string; taskId?: string | null }): void;
  subscribe(fn: (e: PomodoroEvent) => void): () => void;
}

export interface FocusSettingsView extends FocusSettings { focusMinutes: number; breakMinutes: number }

export interface FocusServiceDeps {
  dir: string;
  /** Lấy runtime (có thể chưa sẵn lúc khởi động: trả undefined, service thử lại ở lần gọi sau). */
  runtime: () => FocusRuntime | undefined;
  settings: () => Partial<FocusSettingsView>;
  now?: () => number;
  fs?: FocusFs;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  saveDelayMs?: number;
  log?: (m: string) => void;
}

export type StartInput = { task?: string; minutes?: number; taskId?: string; subject?: string };
export type StartResult = { ok: true; state: FocusSessionState } | { ok: false; error: "disabled" | "invalid-minutes" | "no-runtime" };

export interface FocusService {
  state(): FocusSessionState;
  start(i: StartInput): StartResult;
  stop(): FocusSessionState;
  setTask(task: string, taskId?: string | null): FocusSessionState;
  stats(): FocusStats;
  /** Đặt danh sách ứng dụng bị chặn THÔNG BÁO cho phiên hiện tại (và các phiên sau cho tới khi phiên kết thúc). Trả danh sách hiệu lực. */
  setBlocked(apps: unknown): string[];
  /** Có nên nuốt thông báo từ ứng dụng này không (một tên hoặc nhiều ứng viên). */
  suppress(app: string | readonly string[] | undefined): boolean;
  /** Gọi khi cài đặt Focus đổi (xóa chỉnh sửa theo phiên, theo dõi danh sách mới). */
  settingsChanged(): void;
  /** Nối vào runtime nếu chưa nối (idempotent). */
  attach(): boolean;
  onState(cb: (s: FocusSessionState) => void): () => void;
  flush(): boolean;
  dispose(): void;
  readonly corruptBackup?: string;
}

export const MAX_FOCUS_MINUTES = 600;

export function createFocusService(deps: FocusServiceDeps): FocusService {
  const now = deps.now ?? Date.now;
  const setT = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearT = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const saveDelay = deps.saveDelayMs ?? 3000;
  const store: FocusStore = openFocusStore(deps.dir, deps.fs, now);
  const cfg = (): FocusSettingsView => ({ ...DEFAULT_FOCUS_SETTINGS, focusMinutes: 25, breakMinutes: 5, ...deps.settings() });

  let unsub: (() => void) | undefined;
  let attachedTo: FocusRuntime | undefined;
  let saveTimer: unknown;
  let dirty = false;
  let sessionBlocked: string[] | null = null;
  let wasFocus = false;
  let lastKey = "";
  const subs = new Set<(s: FocusSessionState) => void>();

  const scheduleSave = () => {
    dirty = true;
    if (saveTimer !== undefined) return;
    saveTimer = setT(() => { saveTimer = undefined; flush(); }, saveDelay);
  };
  function flush(): boolean {
    if (saveTimer !== undefined) { clearT(saveTimer); saveTimer = undefined; }
    if (!dirty) return true;
    const ok = store.save();
    if (ok) dirty = false; else deps.log?.("focus: không ghi được focus.json (giữ trong RAM, thử lại lần sau)");
    return ok;
  }

  const view = (): FocusSessionState => {
    const rt = deps.runtime();
    const p = rt?.state();
    const phase = p?.mode === "focus" || p?.mode === "break" ? p.mode : "idle";
    return {
      phase,
      task: phase === "focus" ? p?.task ?? "" : "",
      ...(phase === "focus" && p?.taskId ? { taskId: p.taskId } : {}),
      ...(phase === "focus" && p?.subject ? { subject: p.subject } : {}),
      startedAt: phase === "idle" ? 0 : p?.startedAt ?? (p ? p.endsAt - p.totalMs : 0),
      endsAt: phase === "idle" ? 0 : p?.endsAt ?? 0,
      blockedApps: phase === "focus" ? (sessionBlocked ?? normalizeAppList(cfg().blockApps)) : [],
    };
  };

  const emitState = () => {
    const s = view();
    lastKey = JSON.stringify(s);
    for (const cb of [...subs]) { try { cb(s); } catch { /* người nghe hỏng */ } }
  };

  const onEvent = (e: PomodoroEvent) => {
    if (e.kind === "record") {
      const r = e.record;
      store.log = addRecord(store.log, { task: r.task, startedAt: r.startedAt, ms: r.ms, counted: countsAsSession(r.completed, r.ms) }, now());
      scheduleSave();
    }
    if (e.kind === "changed") {
      const s = view();
      const isFocus = s.phase === "focus";
      if (wasFocus && !isFocus) sessionBlocked = null; // hết phiên: bỏ chỉnh sửa theo phiên
      wasFocus = isFocus;
      const key = JSON.stringify(s);
      if (key !== lastKey) emitState();
    }
  };

  const attach = (): boolean => {
    const rt = deps.runtime();
    if (!rt) return false;
    if (attachedTo === rt) return true;
    unsub?.();
    attachedTo = rt;
    unsub = rt.subscribe(onEvent);
    return true;
  };
  attach();

  const svc: FocusService = {
    state: () => { attach(); return view(); },
    start(i) {
      if (!attach()) return { ok: false, error: "no-runtime" };
      const c = cfg();
      if (!c.enabled) return { ok: false, error: "disabled" };
      const minutes = i.minutes === undefined ? c.focusMinutes : i.minutes;
      if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 1) return { ok: false, error: "invalid-minutes" };
      const ok = deps.runtime()!.beginFocus({ minutes: Math.min(MAX_FOCUS_MINUTES, Math.round(minutes)), task: cleanTaskName(i.task), taskId: i.taskId, subject: i.subject });
      if (!ok) return { ok: false, error: "invalid-minutes" };
      return { ok: true, state: view() };
    },
    stop() { attach(); deps.runtime()?.cancel(); return view(); },
    setTask(task, taskId) { attach(); deps.runtime()?.retag({ task: cleanTaskName(task), ...(taskId === undefined ? {} : { taskId }) }); return view(); },
    stats: () => buildStats(store.log, now()),
    setBlocked(apps) { const list = normalizeAppList(apps); sessionBlocked = list; emitState(); return list; },
    suppress(app) { attach(); return shouldSuppressNotification(view(), cfg(), app); },
    settingsChanged() { if (sessionBlocked !== null) { sessionBlocked = null; emitState(); } },
    attach,
    onState(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
    flush,
    dispose() { unsub?.(); unsub = undefined; attachedTo = undefined; subs.clear(); flush(); },
    get corruptBackup() { return store.corruptBackup; },
  };
  return svc;
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FocusSessionState, FocusSettings, FocusStats } from "../../core/m8-types";
import { DEFAULT_FOCUS_SETTINGS } from "../../core/m8-types";
import { useKeyboardGrab } from "../keyboard";
import { createFocusApi, type FocusApi } from "./api";
import { FocusView, type FocusSuggestion, type LoadState } from "./FocusView";
import { useFt } from "./i18n";
import { filterSuggestions } from "./model";
import { setVisibleInterval } from "../visible-interval";

export interface FocusPanelProps {
  /** settings.features.focus (đã gộp với mặc định). */
  settings?: FocusSettings;
  /** Việc cần làm gợi ý (do vùng tasks cấp: [{ id, title }]). Chỉ hiện khi settings.askTask. */
  suggestions?: FocusSuggestion[];
  /** Số phút mặc định cho phiên mới (settings.focusMinutes). */
  minutes?: number;
  /** Tiêm cầu IPC (mặc định window.island.focus). */
  api?: FocusApi;
}

const IDLE: FocusSessionState = { phase: "idle", task: "", startedAt: 0, endsAt: 0, blockedApps: [] };

/**
 * Trang Tập trung trong tab Công cụ: tên việc + bắt đầu/dừng, đồng hồ, mục tiêu ngày, thống kê tuần.
 * Chỉ có timer 1 s khi ĐANG chạy một pha (idle = không timer). Thống kê tải lúc mở và sau khi phiên kết thúc.
 */
export function FocusPanel({ settings = DEFAULT_FOCUS_SETTINGS, suggestions = [], minutes: defaultMinutes = 25, api }: FocusPanelProps) {
  const { t, lang } = useFt();
  const a = useMemo(() => api ?? createFocusApi(), [api]);
  const [status, setStatus] = useState<LoadState>("loading");
  const [state, setState] = useState<FocusSessionState>(IDLE);
  const [stats, setStats] = useState<FocusStats | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [task, setTask] = useState("");
  const [taskId, setTaskId] = useState<string | undefined>();
  const [minutes, setMinutes] = useState(defaultMinutes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const lastPhase = useRef<FocusSessionState["phase"]>("idle");
  const inputRef = useRef<HTMLInputElement>(null);
  const grab = useKeyboardGrab(inputRef);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setMinutes(defaultMinutes); }, [defaultMinutes]);

  const loadStats = useCallback(() => { a.stats().then((s) => { if (alive.current) setStats(s); }).catch(() => {}); }, [a]);
  const applyState = useCallback((s: FocusSessionState) => {
    setState(s);
    setNow(Date.now());
    // Đồng bộ ô tên việc khi phiên chạy (bắt đầu từ nơi khác, hoặc bị đổi tên); idle thì để người dùng tự gõ.
    if (s.phase === "focus") { setTask(s.task); setTaskId(s.taskId); }
    if (lastPhase.current !== "idle" && s.phase === "idle") { setTask(""); setTaskId(undefined); loadStats(); }
    lastPhase.current = s.phase;
  }, [loadStats]);

  const load = useCallback(() => {
    setStatus("loading");
    Promise.all([a.state(), a.stats()]).then(([s, st]) => { if (!alive.current) return; applyState(s); setStats(st); setStatus("ready"); }).catch(() => { if (alive.current) setStatus("error"); });
  }, [a, applyState]);
  useEffect(() => { load(); return a.onState((s) => { if (alive.current) applyState(s); }); }, [a, load, applyState]);

  useEffect(() => {
    if (state.phase === "idle") return; // rảnh: không timer
    return setVisibleInterval(() => setNow(Date.now()), 1000);
  }, [state.phase]);

  const start = () => {
    if (busy) return;
    setBusy(true); setError(null);
    a.start({ task: task.trim(), minutes, ...(taskId ? { taskId } : {}) })
      .then((r) => { if (!alive.current) return; if (r.ok) applyState(r.state); else setError(r.error === "disabled" ? t("disabled") : t("startFailed")); })
      .catch(() => { if (alive.current) setError(t("startFailed")); })
      .finally(() => { if (alive.current) setBusy(false); });
  };
  const stop = () => {
    if (busy) return;
    setBusy(true);
    a.stop().then((s) => { if (alive.current) applyState(s); }).catch(() => { if (alive.current) setError(t("startFailed")); }).finally(() => { if (alive.current) { setBusy(false); loadStats(); } });
  };
  const commit = () => { if (state.phase === "focus" && task.trim() !== state.task) void a.setTask(task.trim(), taskId ?? null).then((s) => { if (alive.current) applyState(s); }).catch(() => {}); };
  const pick = (s: FocusSuggestion) => {
    setTask(s.title); setTaskId(s.id);
    if (state.phase === "focus") void a.setTask(s.title, s.id ?? null).then((n) => { if (alive.current) applyState(n); }).catch(() => {});
  };

  return (
    <FocusView t={t} lang={lang} status={status} state={state} stats={stats} now={now} settings={settings}
      suggestions={filterSuggestions(suggestions, task)} task={task} minutes={minutes} error={error} busy={busy}
      taskRef={inputRef} onTaskFocus={grab}
      onTask={(v) => { setTask(v); setTaskId(undefined); }} onTaskCommit={commit} onMinutes={setMinutes}
      onStart={start} onStop={stop} onPick={pick} onRetry={load} />
  );
}

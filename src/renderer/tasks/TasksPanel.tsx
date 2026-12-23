import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { TaskItem } from "../../core/m8-types";
import type { SourceStatus } from "../../core/task-source";
import { LangContext } from "../i18n";
import { createTaskApi, type TaskApi } from "./api";
import { makeTk } from "./i18n";
import { titleOf } from "./model";
import { TasksView, type LoadState } from "./TasksView";

export interface TasksPanelProps {
  /** Bắt đầu phiên tập trung cho việc này (người tích hợp nối với module focus: `focusTarget(task)` cho {task, taskId}). Bỏ trống = không hiện nút. */
  onFocus?(task: TaskItem): unknown;
  /** Tiêm cầu IPC (mặc định window.island.task). */
  api?: TaskApi;
  /** Đồng hồ (test). */
  clock?: () => number;
}

/**
 * Tab/khung "Việc cần làm": thêm nhanh (cú pháp "mua sữa ngày mai", "gửi báo cáo 17h"), danh sách theo nhóm hạn, tích xong,
 * sửa tiêu đề, xóa, "Bắt đầu tập trung". Không timer: nạp lại khi nhận `task:changed`.
 */
export function TasksPanel({ onFocus, api, clock = Date.now }: TasksPanelProps) {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTk(lang), [lang]);
  const a = useMemo(() => api ?? createTaskApi(), [api]);
  const [status, setStatus] = useState<LoadState>("loading");
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [sources, setSources] = useState<SourceStatus[]>([]);
  const [now, setNow] = useState(clock());
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(() => {
    a.list().then((l) => { if (alive.current) { setTasks(l); setNow(clock()); setStatus("ready"); } }).catch(() => { if (alive.current) setStatus("error"); });
    a.sources().then((s) => { if (alive.current) setSources(s); }).catch(() => {});
  }, [a, clock]);
  useEffect(() => { load(); return a.onChanged(load); }, [a, load]);

  const fail = useCallback((code: string) => setMessage({ kind: "error", text: code === "full" || code === "disk" ? t(code) : code === "disabled" ? t("disabled") : t("addFailed") }), [t]);

  const adding = useRef(false);
  const add = (): void => {
    const text = draft.trim();
    if (!text || adding.current) return;
    adding.current = true;
    a.add({ title: text, quick: true }).then((r) => {
      if (!alive.current) return;
      if (r.ok) { setDraft(""); setMessage({ kind: "ok", text: t("added", { title: r.task.title }) }); load(); } else fail(r.error);
    }).catch(() => { if (alive.current) fail("error"); }).finally(() => { adding.current = false; });
  };
  const toggle = (task: TaskItem): void => { a.toggle(task.id, !task.done).then((r) => { if (!alive.current) return; if (!r.ok) fail(r.error); load(); }).catch(() => { if (alive.current) fail("error"); }); };
  const remove = (task: TaskItem): void => { a.remove(task.id).then((ok) => { if (alive.current) setMessage(ok ? { kind: "ok", text: t("removed", { title: titleOf(task, t) }) } : { kind: "error", text: t("removeFailed") }); load(); }).catch(() => { if (alive.current) fail("error"); }); };
  const focus = (task: TaskItem): void => {
    const failed = () => { if (alive.current) setMessage({ kind: "error", text: t("focusFailed") }); };
    void Promise.resolve(onFocus?.(task)).then((r) => { if ((r as { ok?: unknown } | undefined)?.ok === false) failed(); }, failed);
  };
  const saveEdit = (): void => {
    if (!editing) return;
    const text = editing.text.trim();
    if (!text) return;
    a.edit(editing.id, { title: text }).then((r) => { if (!alive.current) return; if (r.ok) { setEditing(null); load(); } else fail(r.error); }).catch(() => { if (alive.current) fail("error"); });
  };
  const sync = (): void => {
    setSources((s) => s.map((x) => (x.enabled ? { ...x, syncing: true } : x)));
    a.sync().then((s) => { if (alive.current) { setSources(s); load(); } }).catch(() => { if (alive.current) load(); });
  };

  return (
    <TasksView t={t} lang={lang} now={now} status={status} tasks={tasks} sources={sources} message={message}
      draft={draft} onDraft={setDraft} onAdd={add}
      editing={editing} onEditStart={(task) => setEditing({ id: task.id, text: task.title })} onEditText={(v) => setEditing((e) => (e ? { ...e, text: v } : e))} onEditSave={saveEdit} onEditCancel={() => setEditing(null)}
      onToggle={toggle} onRemove={remove} onFocus={onFocus ? focus : undefined} onRetry={load} onSync={sync} />
  );
}

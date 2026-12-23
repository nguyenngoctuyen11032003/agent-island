import { useRef, type FormEvent } from "react";
import { ConfirmIcon } from "../ConfirmIcon";
import type { TaskItem } from "../../core/m8-types";
import type { SourceStatus } from "../../core/task-source";
import { bucketOf, groupTasks } from "../../core/task-sort";
import { linkOf } from "../../core/task-model";
import { Button, EmptyState, ErrorState, IconButton, Skeleton, useListMotion } from "../design";
import type { Lang } from "../i18n";
import { Icon } from "../icons";
import type { Tk } from "./i18n";
import { BUCKET_KEY, dueLabel, SOURCE_NAME_KEY, statusLine, titleOf } from "./model";

export type LoadState = "loading" | "ready" | "error";
export interface TasksViewProps {
  t: Tk;
  lang: Lang;
  now: number;
  status: LoadState;
  tasks: readonly TaskItem[];
  sources: readonly SourceStatus[];
  /** Thông báo ngắn sau thao tác (đọc bằng trình đọc màn hình). */
  message?: { kind: "ok" | "error"; text: string } | null;
  draft: string;
  onDraft(v: string): void;
  onAdd(): void;
  editing?: { id: string; text: string } | null;
  onEditStart(task: TaskItem): void;
  onEditText(v: string): void;
  onEditSave(): void;
  onEditCancel(): void;
  onToggle(task: TaskItem): void;
  onRemove(task: TaskItem): void;
  /** Có thì mỗi việc chưa xong có nút "Bắt đầu tập trung". */
  onFocus?(task: TaskItem): void;
  onRetry(): void;
  onSync(): void;
}

/** Danh sách việc theo nhóm hạn + thêm nhanh. Thuần trình bày: trạng thái do TasksPanel giữ (dễ dựng thử bằng react-dom/server). */
export function TasksView(p: TasksViewProps) {
  const { t } = p;
  const groups = groupTasks(p.tasks, p.now);
  const root = useRef<HTMLElement>(null);
  useListMotion(root, groups.map((g) => `#${g.bucket}:${g.tasks.map((x) => x.id).join()}`).join("|"));
  const activeSources = p.sources.filter((s) => s.enabled);
  const syncing = activeSources.some((s) => s.syncing);
  const submit = (e: FormEvent) => { e.preventDefault(); p.onAdd(); };
  const hasRemote = p.tasks.some((x) => x.source !== "local");

  return (
    <section className="tsk" ref={root} aria-label={t("title")}>
      <form className="tsk-add" onSubmit={submit}>
        <input className="tsk-input" type="text" value={p.draft} maxLength={500} autoComplete="off" spellCheck={false}
          aria-label={t("quickLabel")} aria-describedby="tsk-hint" placeholder={t("quickPlaceholder")} onChange={(e) => p.onDraft(e.target.value)} />
        <Button type="submit" variant="primary" size="sm" icon="plus" disabled={p.draft.trim() === ""}>{t("add")}</Button>
      </form>
      <p id="tsk-hint" className="tsk-hint">{t("quickHint")}</p>
      <p className={`tsk-msg${p.message ? ` is-${p.message.kind}` : ""}`} role="status" aria-live="polite">{p.message?.text ?? ""}</p>

      {activeSources.length > 0 && (
        <div className="tsk-sync" aria-label={t("syncStatus")}>
          <ul className="tsk-sync-list">
            {activeSources.map((s) => { const l = statusLine(s, t, p.lang); return <li key={s.source} className={`tsk-sync-item is-${l.tone}`}><span className="tsk-sync-name">{t(SOURCE_NAME_KEY[s.source])}</span> <span>{l.text}</span></li>; })}
          </ul>
          <IconButton icon="history" label={syncing ? t("syncing") : t("syncNow")} size={14} loading={syncing} onClick={p.onSync} />
        </div>
      )}

      {p.status === "loading" && <Skeleton rows={3} label={t("loading")} />}
      {p.status === "error" && <ErrorState title={t("loadError")} retryLabel={t("retry")} onRetry={p.onRetry} />}
      {p.status === "ready" && p.tasks.length === 0 && <EmptyState icon="check" title={t("emptyTitle")} />}
      {p.status === "ready" && p.tasks.length > 0 && (
        <div className="tsk-groups" role="group" aria-label={t("list")}>
          {groups.map((g) => (
            <section key={g.bucket} className={`tsk-group is-${g.bucket}`} aria-labelledby={`tsk-h-${g.bucket}`}>
              <h4 id={`tsk-h-${g.bucket}`} className="tsk-group-title" data-lm={`#${g.bucket}`}>{t(BUCKET_KEY[g.bucket])}<span className="tsk-count"> {g.tasks.length}</span></h4>
              <ul className="tsk-list" role="list">
                {g.tasks.map((task) => <TaskRow key={task.id} p={p} task={task} />)}
              </ul>
            </section>
          ))}
          {hasRemote && <p className="tsk-hint">{t("removedRemoteNote")}</p>}
        </div>
      )}
    </section>
  );
}

function TaskRow({ p, task }: { p: TasksViewProps; task: TaskItem }) {
  const { t } = p;
  const title = titleOf(task, t);
  const due = dueLabel(task.due, p.now, p.lang, t);
  const link = linkOf(task);
  const editing = p.editing?.id === task.id;
  const overdue = bucketOf(task, p.now) === "overdue";
  return (
    <li data-lm={task.id} className={`tsk-row${task.done ? " is-done" : ""}${overdue ? " is-overdue" : ""}`}>
      <button type="button" role="checkbox" aria-checked={task.done} className="tsk-check" aria-label={t(task.done ? "markUndone" : "markDone", { title })} title={t(task.done ? "markUndone" : "markDone", { title })} onClick={() => p.onToggle(task)}>
        <span className="tsk-check-box" aria-hidden="true">{task.done && <Icon name="tick" size={14} />}</span>
      </button>
      <div className="tsk-main">
        {editing ? (
          <form className="tsk-edit" onSubmit={(e) => { e.preventDefault(); p.onEditSave(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); p.onEditCancel(); } }}>
            <input className="tsk-input" type="text" autoFocus value={p.editing!.text} maxLength={500} aria-label={t("editField")} onChange={(e) => p.onEditText(e.target.value)} />
            <Button type="submit" size="sm" variant="primary" disabled={p.editing!.text.trim() === ""}>{t("save")}</Button>
            <Button size="sm" variant="ghost" onClick={p.onEditCancel}>{t("cancel")}</Button>
          </form>
        ) : (
          <>
            <span className="tsk-title sens">{title}</span>
            <span className="tsk-meta">
              {due && <span className={`tsk-due${overdue ? " is-overdue" : ""}`}>{due}</span>}
              {task.source !== "local" && <span className="tsk-badge">{t(SOURCE_NAME_KEY[task.source])}</span>}
              {link && <span className="tsk-badge"><Icon name={link.kind === "focus" ? "focus" : "calendar"} size={12} /> {t(link.kind === "focus" ? "linkedFocus" : "linkedEvent")}</span>}
            </span>
          </>
        )}
      </div>
      {!editing && (
        <div className="tsk-actions">
          {p.onFocus && !task.done && <IconButton icon="timer" label={t("focusFor", { title })} size={16} onClick={() => p.onFocus?.(task)} />}
          <IconButton icon="edit" label={t("edit", { title })} size={16} onClick={() => p.onEditStart(task)} />
          <ConfirmIcon icon="trash" label={t("remove", { title })} confirm={t("removeConfirm")} size={16} onConfirm={() => p.onRemove(task)} />
        </div>
      )}
    </li>
  );
}

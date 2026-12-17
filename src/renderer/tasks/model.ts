import type { TaskItem } from "../../core/m8-types";
import type { RemoteSource } from "../../core/task-model";
import type { SourceStatus } from "../../core/task-source";
import { addDays, hasTimeOfDay, localDayStart, type DueBucket } from "../../core/task-sort";
import type { Lang } from "../i18n";
import type { Tk, TkKey } from "./i18n";

export const BUCKET_KEY: Record<DueBucket, TkKey> = { overdue: "groupOverdue", today: "groupToday", upcoming: "groupUpcoming", none: "groupNone", done: "groupDone" };
export const SOURCE_NAME_KEY: Record<RemoteSource, TkKey> = { google: "sourceGoogle", microsoft: "sourceMicrosoft" };
export const titleOf = (task: Pick<TaskItem, "title">, t: Tk): string => (task.title === "" ? t("untitled") : task.title);

const locale = (lang: Lang): string => (lang === "en" ? "en-US" : "vi-VN");

/** Nhãn hạn ngắn: "Hôm nay 17:00", "Ngày mai", "T2, 21/12", "Hôm qua 09:00". null nếu không có hạn. */
export function dueLabel(due: number | undefined, now: number, lang: Lang, t: Tk): string | null {
  if (due === undefined) return null;
  const today = localDayStart(now), day = localDayStart(due);
  const dayLabel = day === today ? t("dueToday") : day === addDays(today, 1) ? t("dueTomorrow") : day === addDays(today, -1) ? t("dueYesterday")
    : new Intl.DateTimeFormat(locale(lang), { weekday: "short", day: "numeric", month: "numeric", ...(new Date(due).getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) }).format(due);
  if (!hasTimeOfDay(due)) return dayLabel;
  const time = new Intl.DateTimeFormat(locale(lang), { hour: "2-digit", minute: "2-digit", hour12: lang === "en" }).format(due);
  return `${dayLabel} ${time}`;
}

export const timeLabel = (ts: number, lang: Lang): string => new Intl.DateTimeFormat(locale(lang), { hour: "2-digit", minute: "2-digit", hour12: lang === "en" }).format(ts);

const SCOPES: Record<RemoteSource, { read: string; write: string; api: string }> = {
  google: { read: "tasks.readonly", write: "tasks", api: "Google Tasks API" },
  microsoft: { read: "Tasks.Read", write: "Tasks.ReadWrite", api: "Microsoft Graph (To Do)" },
};

export type StatusTone = "neutral" | "ok" | "warn" | "danger";
export interface StatusLine { text: string; /** Chỉ dẫn khắc phục (nếu có). */ fix?: string; tone: StatusTone }

/** Dòng trạng thái + chỉ dẫn đăng nhập/đồng ý quyền cho từng nguồn. */
export function statusLine(s: SourceStatus, t: Tk, lang: Lang): StatusLine {
  const name = t(SOURCE_NAME_KEY[s.source]);
  const sc = SCOPES[s.source];
  switch (s.state) {
    case "off": return { text: t("stOff"), tone: "neutral" };
    case "idle": return { text: s.syncing ? t("syncing") : t("stIdle"), tone: "neutral" };
    case "ok": return { text: `${s.lastSyncAt !== undefined ? t("stOk", { time: timeLabel(s.lastSyncAt, lang) }) : t("stOk", { time: "—" })} · ${t("stOkCount", { n: s.count })}`, tone: "ok" };
    case "needs-login": return { text: t("stNeedsLogin"), fix: t("fixNeedsLogin", { name }), tone: "warn" };
    case "forbidden": return { text: t("stForbidden"), fix: t("fixForbidden", { name, scope: sc.read, api: sc.api }), tone: "warn" };
    case "read-only": return { text: t("stReadOnly"), fix: t("fixReadOnly", { name, scope: sc.write }), tone: "warn" };
    case "rate-limited": return { text: t("stRateLimited", { n: Math.max(1, Math.ceil((s.retryAfterMs ?? 60_000) / 60_000)) }), tone: "warn" };
    case "error": return { text: t("stError", { code: s.detail ?? "?" }), tone: "danger" };
  }
}

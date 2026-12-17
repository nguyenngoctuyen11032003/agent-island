/**
 * Mô hình thuần của giao diện lời nhắc (không React, không IPC): biến kết quả phân tích / lời nhắc thành chữ hiển thị.
 * Đồng hồ và múi giờ được truyền vào để test chạy ổn định.
 */
import { appLabel } from "../../core/rmd-apps";
import type { ParseConfidence, ParseResult } from "../../core/rmd-parse";
import { formatDuration, formatWhen, repeatLabel, type RmdLang, type Zone } from "../../core/rmd-time";
import type { StoredReminder } from "../../core/rmd-types";
import type { Tr } from "./i18n";

export interface PreviewOk {
  ok: true;
  /** "Sẽ nhắc lúc hôm nay 15:00" / "Sẽ nhắc khi bạn mở VS Code". */
  headline: string;
  /** "còn 5 giờ" (chỉ nhắc theo giờ). */
  eta: string;
  content: string;
  confidence: ParseConfidence;
  confidenceLabel: string;
  needsConfirm: boolean;
  notes: string[];
}
export interface PreviewFail { ok: false; title: string; message: string }
export type Preview = PreviewOk | PreviewFail;

export function previewOf(res: ParseResult, now: number, zone: Zone, lang: RmdLang, t: Tr): Preview {
  if (!res.ok) return { ok: false, title: t("parseFailTitle"), message: res.message[lang] };
  let headline: string;
  let eta = "";
  if (res.trigger.kind === "time") {
    const when = formatWhen(res.trigger.at, now, zone, lang);
    headline = res.repeat === "once" ? t("willRemindAt", { when }) : t("willRemindAtRepeat", { when, repeat: repeatLabel(res.repeat, lang) });
    eta = t("inFromNow", { d: formatDuration(res.trigger.at - now, lang) });
  } else headline = t("willRemindOnApp", { app: appLabel(res.trigger.app) });
  return {
    ok: true, headline, eta, content: t("contentIs", { text: res.text }), confidence: res.confidence,
    confidenceLabel: t(res.confidence === "high" ? "confHigh" : res.confidence === "medium" ? "confMedium" : "confLow"),
    needsConfirm: res.needsConfirm, notes: res.notes.map((n) => n[lang]),
  };
}

export interface ReminderRow { id: string; text: string; when: string; eta: string; snoozed: string; app: boolean }

/** Một dòng trong danh sách "Đang chờ" / "Đã nhắc". */
export function rowOf(r: StoredReminder, now: number, zone: Zone, lang: RmdLang, t: Tr): ReminderRow {
  if (r.trigger.kind === "app") {
    return { id: r.id, text: r.text, when: t("onApp", { app: appLabel(r.trigger.app) }), eta: "", snoozed: r.snoozeUntil !== undefined && r.snoozeUntil > now ? t("snoozedUntil", { when: formatWhen(r.snoozeUntil, now, zone, lang) }) : "", app: true };
  }
  const due = r.snoozeUntil !== undefined && r.repeat && r.repeat !== "once" ? Math.min(r.trigger.at, r.snoozeUntil) : r.trigger.at;
  const rep = repeatLabel(r.repeat, lang);
  const when = `${formatWhen(due, now, zone, lang)}${rep ? `, ${rep}` : ""}`;
  return { id: r.id, text: r.text, when, eta: due > now ? t("inFromNow", { d: formatDuration(due - now, lang) }) : "", snoozed: "", app: false };
}

export function firedRowOf(r: StoredReminder, now: number, zone: Zone, lang: RmdLang, t: Tr): ReminderRow {
  const base = rowOf(r, now, zone, lang, t);
  return { ...base, when: r.firedAt !== undefined ? t("firedAt", { when: formatWhen(r.firedAt, now, zone, lang) }) : base.when, eta: "", snoozed: "" };
}

/** Giới hạn số dòng "Đã nhắc" hiển thị trong panel nhỏ. */
export const FIRED_SHOWN = 10;

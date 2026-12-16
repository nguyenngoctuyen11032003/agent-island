import type { CalItem } from "../../core/calendar-model";
import type { MeetingService } from "../../core/meeting-link";
import type { Lang } from "../i18n";

export const SERVICE_LABEL: Record<MeetingService, string> = { teams: "Microsoft Teams", meet: "Google Meet", zoom: "Zoom", webex: "Webex" };

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(lang: Lang, o: Intl.DateTimeFormatOptions, key: string) {
  const k = `${lang}|${key}`;
  let f = fmtCache.get(k);
  if (!f) { f = new Intl.DateTimeFormat(lang === "en" ? "en-US" : "vi-VN", o); fmtCache.set(k, f); }
  return f;
}

export const timeOf = (ms: number, lang: Lang) => fmt(lang, { hour: "2-digit", minute: "2-digit" }, "t").format(ms);
export const dayLabel = (ms: number, lang: Lang) => fmt(lang, { weekday: "long", day: "numeric", month: "numeric" }, "d").format(ms);
export const rangeOf = (x: CalItem, lang: Lang) => `${timeOf(x.start, lang)} – ${timeOf(x.end, lang)}`;
/** Số phút làm tròn lên (≥ 0). */
export const minutesUntil = (ms: number, now: number) => Math.max(0, Math.ceil((ms - now) / 60_000));

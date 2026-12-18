import { calendarWords, type Lang } from "../../../core/inbox-labels";
import type { RawInboxItem, SourceHealth } from "../../../core/inbox-types";
import type { BackoffPolicy, CatchUpResult, Source, SourceContext } from "../source";

/**
 * Nguồn "Lịch": mỗi nhắc lịch (đến hạn nhắc trước giờ họp) được ghi một tin kind "reminder".
 * Dữ liệu đến từ module calendar (iCal) qua calendarTap; độ tin "medium" (iCal cập nhật chậm).
 */
export interface CalendarReminder { key: string; title: string; start: number; end: number; allDay: boolean; location: string; joinable: boolean; at: number }

const BACKOFF: BackoffPolicy = { baseMs: 5_000, capMs: 300_000, jitter: "full", resetAfterSuccess: true, honorRetryAfter: false };

export function reminderToRaw(r: CalendarReminder, lang: Lang = "vi"): RawInboxItem {
  const w = calendarWords(lang);
  const soon = r.start - r.at <= 2 * 60_000;
  return {
    sourceId: "calendar", channel: "ical", routeHint: "ical",
    // Một sự kiện (khóa gồm giờ bắt đầu) chỉ nhắc một lần dù module phát lại khi làm mới.
    externalId: `remind|${r.key}`,
    kind: "reminder", logicalSource: "calendar",
    receivedAt: r.at,
    senderName: w.sender,
    conversationKey: `calendar|${r.key.split("|")[0] ?? ""}`, conversationKind: "calendar", conversationTitle: w.sender,
    title: r.title || w.meeting,
    body: r.location,
    hintPriority: soon ? 4 : 3,
    deepLink: { kind: "none" },
  };
}

export interface CalendarSource extends Source { push(r: CalendarReminder): void }

export function createCalendarSource(lang: () => Lang = () => "vi"): CalendarSource {
  let ctx: SourceContext | undefined;
  let lastEventAt: number | undefined;
  const queue: RawInboxItem[] = [];
  const flush = () => { const c = ctx; if (!c) return; while (queue.length) void c.emit(queue.shift()!); };
  return {
    id: "calendar", type: "ical", channel: "ical", reliability: "medium", backoff: BACKOFF, requiredPermissions: [],
    async start(c) { if (ctx) return; ctx = c; c.touchSuccess(); flush(); },
    async stop() { ctx = undefined; },
    push(r) { lastEventAt = r.at; const raw = reminderToRaw(r, lang()); if (ctx) void ctx.emit(raw); else if (queue.length < 200) queue.push(raw); },
    health(): Omit<SourceHealth, "counters" | "sourceId"> {
      return { status: ctx ? "ok" : "starting", connectionMode: "Lịch iCal", reliability: "medium", lastEventAt, lastSuccessAt: ctx ? ctx.now() : undefined, consecutiveFailures: 0 };
    },
    async catchUp(): Promise<CatchUpResult> { flush(); return { fetched: 0, complete: true }; },
  };
}

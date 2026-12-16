# Lịch iCal — Implementation Plan

> Thực thi: native (executing-plans), TDD cho mọi logic thuần.

**Goal:** module Lịch đọc link iCal bí mật, hiện lịch, nhắc họp + nút Tham gia, cờ đang họp.
**Architecture:** logic thuần ở `src/core/{ical,meeting-link,calendar-model}.ts`; `src/main/modules/calendar.ts` là dịch vụ
(lưu, tải, lịch nhắc) + `MainModule`; `features/calendar.ts` chỉ là lớp IPC mỏng; renderer đọc `snap.data.calendar` + IPC.
**Spec:** `NOTES/calendar-spec.md`.

## Global Constraints
- Không dependency mới; chỉ file mục D của OWNERSHIP.md; IPC `calendar:*`.
- Link iCal không bao giờ log/lưu bản rõ/gửi renderer bản rõ.
- Mặc định: nhắc 5 phút, chu kỳ 15 phút, timeout 15 s, tối đa 5 MB, redirect ≤ 3 (chỉ https).

## Review Focus
1. Sự kiện lặp theo TZID qua ngày đổi giờ (DST) → giờ tường giữ nguyên. Test `ical.rrule` "weekly across DST".
2. Link họp trên domain giả (`meet.google.com.evil.io`, `evil.com/meet.google.com`, `user@`, `http:`) → bị từ chối. Test `meeting-link`.
3. Server trả redirect sang `http:` hoặc body vô hạn → lỗi rõ, cache giữ nguyên. Test `fetch` với server 127.0.0.1.
4. Bỏ qua nhắc rồi sự kiện dời giờ → nhắc lại theo giờ mới; hủy → hoạt động biến mất. Test `calendar-model.reminders`.
5. File `.ics` hỏng (thiếu END, DTSTART sai) → bỏ sự kiện hỏng, giữ phần còn lại. Test `ical.parse`.

---

### Task 1: `src/core/ical.ts` — parser + múi giờ + RRULE
Interfaces (Produces):
- `parseIcs(text: string): { name?: string; events: RawEvent[] }`
- `expand(cal: ParsedCalendar, from: number, to: number, localZone?: string): Occurrence[]` — `Occurrence { uid; start; end; allDay; title; location; url?; conference?; description? }` (ms UTC).
- `zoneOffsetMs(zone: string, utcMs: number): number`, `wallToUtc(wallMs, zone)`, `windowsZoneToIana(name)`.
Tests `tests/calendar/ical.test.ts`, `tests/calendar/rrule.test.ts`, `tests/calendar/tz.test.ts` + fixture `tests/calendar/fixtures/{google,outlook}.ics`.

### Task 2: `src/core/meeting-link.ts`
- `findMeetingLink(texts: Array<string|undefined>): { url: string; service: "teams"|"meet"|"zoom"|"webex" } | undefined`
- `isAllowedMeetingUrl(url: string): MeetingService | undefined`
Test `tests/calendar/meeting-link.test.ts`.

### Task 3: `src/core/calendar-model.ts`
- `normalizeIcalUrl(input): { ok: true; url } | { ok: false; error }` (webcal→https, chỉ https, ≤ 2048, không user:pass)
- `maskUrl(url): string`
- `toItems(occ, calId, color): CalItem` (`key = calId|uid|start`, link họp trích sẵn, không giữ description)
- `reminderState(items, now, remindMin, dismissed: Set<string>): CalItem[]`, `currentMeeting(items, now)`, `dayBuckets(items, now)`
- `nextBackoffMs(failures)`, `applyPrivacy(items, hide)`
Test `tests/calendar/model.test.ts`.

### Task 4: `src/main/modules/calendar.ts` — fetch + store + module
- `fetchIcs(url, opts: { etag?; lastModified?; timeoutMs?; maxBytes?; agent? }): Promise<{ status: 200; body; etag?; lastModified? } | { status: 304 }>`
- `createCalendarService(deps)` với `add/remove/update/list/refresh/join/dismiss/upcoming/snapshot`; `mainModule` id `calendar`.
Test `tests/calendar/fetch.test.ts` (server HTTPS 127.0.0.1, cert tự ký trong fixtures). Phần safeStorage/shell kiểm khi chạy app.

### Task 5: IPC + fragment + types + i18n
`calendar:list|add|remove|update|refresh|join|dismiss|upcoming|status`, sự kiện `calendar:changed`. Fragment: `remindMin`, `refreshMin`,
`hideTitlesPrivate`, `dndInMeeting`, `days`.

### Task 6: UI — tab island + chi tiết + trang Cài đặt + CSS
Trạng thái rỗng/lỗi/đang tải/dữ liệu cũ; sự kiện đang diễn ra nổi bật; i18n vi/en; aria; reduced-motion.

### Task 7: Kiểm thử thật + NOTES/calendar.md + tự review + commit.

// Hành động của giao diện lịch: gọi client, báo lỗi bằng khóa i18n (không ném), tải lại khi cần. Tách khỏi React để test.
import type { SnoozeChoice } from "../../core/calendar-types";
import type { CalendarClient, ConnectOpts, ConnectProvider, ConnectResult } from "./client";
import type { CalKey } from "./i18n";
import { isHttps } from "./m3-model";

export type ToastKey = Extract<CalKey, "joinFailed" | "actionFailed" | "taskFailed" | "linkFailed" | "snoozed" | "notMeetingDone" | "noteSaved" | "taskCreated" | "taskUnsupported">;
export interface ActionsUi { toast(k: ToastKey): void; reload?(): void }

export function createActions(client: CalendarClient, ui: ActionsUi) {
  /** Chạy một lời gọi: ném lỗi hoặc false đều thành false; thất bại báo `failKey`. */
  const run = async (fn: () => Promise<boolean>, failKey: ToastKey | null, okKey: ToastKey | null, reload: boolean): Promise<boolean> => {
    let ok = false;
    try { ok = await fn(); } catch { ok = false; }
    if (ok) { if (okKey) ui.toast(okKey); if (reload) ui.reload?.(); }
    else if (failKey) ui.toast(failKey);
    return ok;
  };
  return {
    join: (key: string) => run(() => client.join(key), "joinFailed", null, false),
    dismiss: (key: string) => run(() => client.dismiss(key), "actionFailed", null, true),
    snooze: (key: string, choice: SnoozeChoice) => run(() => client.snooze(key, choice), "actionFailed", "snoozed", true),
    notMeeting: (key: string) => run(() => client.notMeeting(key), "actionFailed", "notMeetingDone", true),
    dismissMissed: (key: string) => run(() => client.dismissMissed(key), "actionFailed", null, true),
    dismissTz: () => run(() => client.dismissTz(), "actionFailed", null, true),
    completeTask: (accountId: string, id: string) => run(() => client.completeTask(accountId, id), "taskFailed", null, true),
    async openLink(url: string): Promise<boolean> {
      if (!isHttps(url)) { ui.toast("linkFailed"); return false; }
      return run(() => client.openLink(url), "linkFailed", null, false);
    },
    /** "Ghi chú nhanh" sau họp: lưu một file Markdown qua kênh notes:save có sẵn. Nội dung rỗng thì không lưu. */
    async saveMeetingNote(title: string, when: string, body: string): Promise<boolean> {
      const text = body.trim();
      if (!text) return false;
      return run(() => client.saveNote(`# ${title.replace(/[\r\n]+/g, " ").trim()}\n\n${when}\n\n${text}\n`), "actionFailed", "noteSaved", false);
    },
    /** "Tạo việc": thêm vào Việc cần làm; tính năng đang tắt hoặc danh sách đầy thì báo không tạo được. */
    createTask: (title: string) => run(() => client.addTask(title), "taskUnsupported", "taskCreated", true),
    async connect(provider: ConnectProvider, opts?: ConnectOpts): Promise<ConnectResult> {
      let r: ConnectResult;
      try { r = await client.connect(provider, opts); } catch { r = { ok: false, error: "unavailable" }; }
      if (r.ok) ui.reload?.();
      return r;
    },
    disconnect: (accountId: string) => run(() => client.disconnect(accountId), "actionFailed", null, true),
    toggleCalendar: (accountId: string, calendarId: string, enabled: boolean) => run(() => client.toggleCalendar(accountId, calendarId, enabled), "actionFailed", null, true),
  };
}
export type CalendarActions = ReturnType<typeof createActions>;

import { useState } from "react";
import type { Activity } from "../../core/activity";
import { Countdown } from "../Chips";
import { useT } from "../i18n";
import { Icon } from "../icons";
import { api } from "../ipc-ns";
import { calendarClient } from "./client";
import { useTc } from "./i18n";
import { notMeetingTarget } from "./m3-model";
import { SnoozeChoices } from "./SnoozeMenu";
import { useCalendar } from "./useCalendar";

/** Dữ liệu main gắn vào hoạt động nhắc họp (src/main/modules/calendar.ts › publish). */
export interface ReminderData { key: string; join: boolean }

/** Hoạt động là lời nhắc họp của module Lịch? Trả về khóa sự kiện + có link họp hay không. */
export function reminderOf(a?: Activity): ReminderData | undefined {
  if (!a || a.moduleId !== "calendar" || !a.key.startsWith("remind:")) return undefined;
  const d = a.data as Partial<ReminderData> | undefined;
  return typeof d?.key === "string" && d.key ? { key: d.key, join: d.join === true } : undefined;
}

/**
 * Notice nhắc họp trên island: đếm ngược + nút Tham gia bấm được ngay (không phải bung tab Lịch) + Hoãn + Bỏ qua.
 * Từ T-2 phút lời nhắc ở mức 4 nên notice này giữ nguyên tới khi bấm, kể cả khi đang Không làm phiền.
 * Hoãn mở hàng 1/5/10 phút/"khi tôi rảnh" thay cho nội dung notice (island cắt phần tràn nên không dùng menu nổi).
 * "Tôi không họp" chỉ hiện (trong hàng Hoãn) khi main đang đoán là họp. Bấm phần còn lại của notice → mở tab Lịch như cũ.
 */
export function ReminderNotice({ a, now, onOpen }: { a: Activity; now: number; onOpen(): void }) {
  const t = useT();
  const { t: tc } = useTc();
  const r = reminderOf(a);
  const cal = api("calendar");
  const { state } = useCalendar();
  const [snoozing, setSnoozing] = useState(false);
  const guess = r && notMeetingTarget(state) === r.key;
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };
  const done = (p: Promise<boolean>) => { void p.then(() => setSnoozing(false), () => setSnoozing(false)); };
  return (
    <div className="notice cal-remind" onClick={onOpen}>
      <div className="notice-row">
        {!(r && snoozing) && <span className={`gicon ${a.summary.tone ?? ""}`}><Icon name={a.summary.icon} size={18} /></span>}
        {r && snoozing ? (
          <div className="grow" onClick={(e) => e.stopPropagation()}>
            <SnoozeChoices compact onClose={() => setSnoozing(false)} onPick={(c) => done(calendarClient.snooze(r.key, c))}
              extra={guess ? { label: tc("notMeeting"), onPick: () => done(calendarClient.notMeeting(r.key)) } : undefined} />
          </div>
        ) : (
          <>
            <div className="grow">
              <div className="title" title={a.summary.text}>{a.summary.text}</div>
              {a.summary.sub && <div className="sub" title={a.summary.sub}>{a.summary.sub}</div>}
            </div>
            {a.summary.countdownTo && <span className="time"><Countdown to={a.summary.countdownTo} now={now} /></span>}
            {r?.join && (
              <button className="btn primary small" onClick={stop(() => { void cal.join(r.key).then((ok) => { if (!ok) onOpen(); }, onOpen); })}>
                <Icon name="camera" size={13} />{t("calendar.join")}
              </button>
            )}
          </>
        )}
        {r && (
          <button className="icon-btn round" aria-haspopup="menu" aria-expanded={snoozing} title={tc("snooze")} aria-label={tc("snooze")} onClick={stop(() => setSnoozing((s) => !s))}>
            <Icon name="timer" size={13} />
          </button>
        )}
        {r && (
          <button className="icon-btn round" title={t("calendar.dismiss")} aria-label={t("calendar.dismiss")} onClick={stop(() => { void cal.dismiss(r.key).catch(() => {}); })}>
            <Icon name="x" size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

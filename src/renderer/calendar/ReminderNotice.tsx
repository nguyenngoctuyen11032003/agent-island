import { useTq } from "../permq/i18n";
import { useState } from "react";
import type { Activity } from "../../core/activity";
import { Countdown } from "../Chips";
import { Button, IconButton } from "../design";
import { useT } from "../i18n";
import { Icon } from "../icons";
import { api } from "../ipc-ns";
import { arrivalKey, sendAck } from "../Notice";
import { useArrival } from "../arrival";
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
export function ReminderNotice({ a, now, onOpen, detail }: { /** Chuột đang trên thông báo: hiện đủ chữ. */ detail?: boolean; a: Activity; now: number; onOpen(): void }) {
  const t = useT();
  const { t: tc } = useTc();
  const { t: tq } = useTq();
  const r = reminderOf(a);
  const cal = api("calendar");
  const { state } = useCalendar();
  const [snoozing, setSnoozing] = useState(false);
  const fresh = useArrival(arrivalKey(a));
  const guess = r && notMeetingTarget(state) === r.key;
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };
  const done = (p: Promise<boolean>) => { void p.then(() => setSnoozing(false), () => setSnoozing(false)); };
  return (
    <div className={`notice cal-remind${detail ? " nd-open" : ""}${fresh ? " is-new" : ""}`} onClick={() => { sendAck({ kind: "activity", moduleId: a.moduleId, key: a.key, createdAt: a.createdAt, ...(r ? { id: r.key } : {}) }); onOpen(); }}>
      <div className="notice-row">
        {!(r && snoozing) && <span className={`gicon ${a.summary.tone ?? ""}`} data-ic={a.summary.icon}><Icon name={a.summary.icon} size={18} /></span>}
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
              <Button variant="primary" size="sm" icon="camera" onClick={stop(() => { void cal.join(r.key).then((ok) => { if (!ok) onOpen(); }, onOpen); })}>{t("calendar.join")}</Button>
            )}
          </>
        )}
        {r && (
          <IconButton icon="snooze" label={tc("snooze")} aria-haspopup="menu" aria-expanded={snoozing} onClick={stop(() => setSnoozing((s) => !s))} />
        )}
        {r && (
          <IconButton icon="x" label={t("calendar.dismiss")} onClick={stop(() => { void cal.dismiss(r.key).catch(() => {}); })} />
        )}
      </div>
      {detail && <div className="nd"><div className="nd-hint">{tq("ndClickGeneric")}</div></div>}
    </div>
  );
}

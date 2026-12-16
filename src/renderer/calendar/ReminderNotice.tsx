import type { Activity } from "../../core/activity";
import { Countdown } from "../Chips";
import { useT } from "../i18n";
import { Icon } from "../icons";
import { api } from "../ipc-ns";

/** Dữ liệu main gắn vào hoạt động nhắc họp (src/main/modules/calendar.ts › publish). */
export interface ReminderData { key: string; join: boolean }

/** Hoạt động là lời nhắc họp của module Lịch? Trả về khóa sự kiện + có link họp hay không. */
export function reminderOf(a?: Activity): ReminderData | undefined {
  if (!a || a.moduleId !== "calendar" || !a.key.startsWith("remind:")) return undefined;
  const d = a.data as Partial<ReminderData> | undefined;
  return typeof d?.key === "string" && d.key ? { key: d.key, join: d.join === true } : undefined;
}

/**
 * Notice nhắc họp trên island: đếm ngược + nút Tham gia bấm được ngay (không phải bung tab Lịch) + Bỏ qua.
 * Từ T-2 phút lời nhắc ở mức 4 nên notice này giữ nguyên tới khi bấm, kể cả khi đang Không làm phiền.
 * Bấm phần còn lại của notice → mở tab Lịch như cũ.
 */
export function ReminderNotice({ a, now, onOpen }: { a: Activity; now: number; onOpen(): void }) {
  const t = useT();
  const r = reminderOf(a);
  const cal = api("calendar");
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };
  return (
    <div className="notice cal-remind" onClick={onOpen}>
      <div className="notice-row">
        <span className={`gicon ${a.summary.tone ?? ""}`}><Icon name={a.summary.icon} size={18} /></span>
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
        {r && (
          <button className="icon-btn round" title={t("calendar.dismiss")} aria-label={t("calendar.dismiss")} onClick={stop(() => { void cal.dismiss(r.key).catch(() => {}); })}>
            <Icon name="x" size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

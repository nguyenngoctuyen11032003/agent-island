import { useEffect, useState } from "react";
import type { ReminderSettings, WorkHours } from "../../../core/calendar-types";
import { Group, Num, Row, Toggle } from "../../settings-ui";
import type { CalKey, Tc } from "../i18n";
import { addOffset, checkWorkHours, DAY_ORDER, DEFAULT_M3, fmtHHMM, MAX_OFFSETS, MAX_OFFSET_MIN, MAX_TRAVEL_MIN, parseHHMM, removeOffset, toggleDay } from "../settings-model";

export const offsetLabel = (t: Tc, n: number) => (n === 0 ? t("offsetAtStart") : t("offsetBefore", { n }));

/** Mốc nhắc mặc định (chip có nút xóa + ô thêm) và các công tắc quy tắc nhắc (Prompt 7.2). */
export function RemindersSection({ t, value, onChange }: { t: Tc; value: ReminderSettings; onChange(patch: Partial<ReminderSettings>): void }) {
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState(false);
  const add = () => {
    const n = Math.round(Number(draft));
    if (draft.trim() === "" || !Number.isFinite(n) || n < 0 || n > MAX_OFFSET_MIN || value.offsets.length >= MAX_OFFSETS) { setErr(true); return; }
    setErr(false); setDraft("");
    onChange({ offsets: addOffset(value.offsets, n) });
  };
  return (
    <Group title={t("remindersTitle")}>
      <Row title={t("offsetsTitle")} desc={t("offsetsDesc", { max: MAX_OFFSETS })} stack>
        <div className="cal-s-offsets">
          <ul aria-label={t("offsetsTitle")}>
            {value.offsets.length === 0 && <li className="cal-s-none">{t("offsetsNone")}</li>}
            {value.offsets.map((n) => (
              <li key={n}>
                <span>{offsetLabel(t, n)}</span>
                <button type="button" aria-label={t("removeOffset", { label: offsetLabel(t, n) })} title={t("removeOffset", { label: offsetLabel(t, n) })} onClick={() => onChange({ offsets: removeOffset(value.offsets, n) })}>×</button>
              </li>
            ))}
          </ul>
          <form className="cal-s-offadd" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <input type="number" min={0} max={MAX_OFFSET_MIN} inputMode="numeric" value={draft} aria-label={t("addOffsetLabel")} placeholder={t("addOffsetPh")} aria-invalid={err} aria-describedby="cal-s-offerr"
              disabled={value.offsets.length >= MAX_OFFSETS} onChange={(e) => { setDraft(e.target.value); setErr(false); }} />
            <button type="submit" disabled={value.offsets.length >= MAX_OFFSETS}>{t("addOffsetBtn")}</button>
            <button type="button" onClick={() => onChange({ offsets: [...DEFAULT_M3.reminders.offsets] })}>{t("resetOffsets")}</button>
          </form>
          <div id="cal-s-offerr" className="cal-s-err" role="alert">{err ? t("offsetInvalid", { max: MAX_OFFSET_MIN }) : ""}</div>
        </div>
      </Row>
      <Row title={t("respectAlarms")} desc={t("respectAlarmsDesc")}>
        <Toggle on={value.respectAlarms} onChange={(v) => onChange({ respectAlarms: v })} label={t("respectAlarms")} />
      </Row>
      <Row title={t("escalate")} desc={t("escalateDesc")}>
        <Toggle on={value.escalate} onChange={(v) => onChange({ escalate: v })} label={t("escalate")} />
      </Row>
      <Row title={t("breaksProfiles")} desc={t("breaksProfilesDesc")}>
        <Toggle on={value.meetingBreaksProfiles} onChange={(v) => onChange({ meetingBreaksProfiles: v })} label={t("breaksProfiles")} />
      </Row>
      <Row title={t("travelMin")} desc={t("travelMinDesc")}>
        <Num v={value.travelMin} min={0} max={MAX_TRAVEL_MIN} unit={t("minutesUnit")} set={(n) => onChange({ travelMin: n })} />
      </Row>
    </Group>
  );
}

/** Giờ làm việc và ngày làm việc (dùng cho hồ sơ ngữ cảnh). Chỉ lưu khi hợp lệ; sai thì báo ngay dưới. */
export function WorkHoursSection({ t, value, onChange }: { t: Tc; value: WorkHours; onChange(next: WorkHours): void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const err = checkWorkHours(draft);
  const commit = (next: WorkHours) => { setDraft(next); if (!checkWorkHours(next)) onChange(next); };
  const time = (label: string, min: number, set: (n: number) => WorkHours) => (
    <input type="time" aria-label={label} value={fmtHHMM(min)} aria-invalid={!!err} aria-describedby="cal-s-whErr" onChange={(e) => { const m = parseHHMM(e.target.value); if (m !== null) commit(set(m)); }} />
  );
  return (
    <Group title={t("workTitle")}>
      <Row title={t("workDays")} desc={t("workDaysDesc")} stack>
        <div className="cal-s-days" role="group" aria-label={t("workDays")}>
          {DAY_ORDER.map((d) => {
            const on = draft.days.includes(d);
            return <button key={d} type="button" role="checkbox" aria-checked={on} aria-label={t(`dayFull_${d}` as CalKey)} className={`cal-s-day${on ? " on" : ""}`} onClick={() => commit({ ...draft, days: toggleDay(draft.days, d) })}>{t(`day_${d}` as CalKey)}</button>;
          })}
        </div>
      </Row>
      <Row title={t("workHours")} desc={t("workHoursDesc")}>
        <span className="cal-s-times">
          {time(t("workStart"), draft.startMin, (m) => ({ ...draft, startMin: m }))}
          <span aria-hidden="true">–</span>
          {time(t("workEnd"), draft.endMin, (m) => ({ ...draft, endMin: m }))}
        </span>
      </Row>
      <div id="cal-s-whErr" className="cal-s-err" role={err ? "alert" : undefined}>{err ? t(err) : ""}</div>
    </Group>
  );
}

/** Thẻ Chuẩn bị 5 phút trước họp và gợi ý sau họp. */
export function MeetingSection({ t, prepareCard, afterMeetingHints, onChange }: { t: Tc; prepareCard: boolean; afterMeetingHints: boolean; onChange(patch: { prepareCard?: boolean; afterMeetingHints?: boolean }): void }) {
  return (
    <Group title={t("meetingsTitle")}>
      <Row title={t("prepareToggle")} desc={t("prepareToggleDesc")}>
        <Toggle on={prepareCard} onChange={(v) => onChange({ prepareCard: v })} label={t("prepareToggle")} />
      </Row>
      <Row title={t("afterToggle")} desc={t("afterToggleDesc")}>
        <Toggle on={afterMeetingHints} onChange={(v) => onChange({ afterMeetingHints: v })} label={t("afterToggle")} />
      </Row>
    </Group>
  );
}

import { useEffect, useMemo, useState } from "react";
import { addZone, canonicalZone, CLOCKS_MAX, clocksFor, removeZone, type ClockInfo } from "../../core/quick-clocks";
import { Button, IconButton } from "../design";
import { useTq, type Tq } from "./i18n";
import { diffText } from "./model";

export type ZoneError = "invalid" | "duplicate" | "full" | null;

export interface ClocksViewProps {
  t: Tq;
  clocks: ClockInfo[];
  invalid: string[];
  /** Có ô thêm/xóa (khi có hàm lưu cài đặt). */
  editable: boolean;
  /** Danh sách gợi ý cho ô nhập (tên IANA). */
  suggestions: string[];
  draft: string;
  error: ZoneError;
  onDraft(v: string): void;
  onAdd(): void;
  onRemove(zone: string): void;
}

export function ClocksView({ t, clocks, invalid, editable, suggestions, draft, error, onDraft, onAdd, onRemove }: ClocksViewProps) {
  const errMsg = error === "invalid" ? t("zoneBad") : error === "duplicate" ? t("zoneDup") : error === "full" ? t("zoneFull", { n: CLOCKS_MAX }) : "";
  return (
    <div className="qkt-clocks">
      {clocks.length === 0 ? <p className="qkt-note">{t("clocksEmpty")}</p> : (
        <ul className="qkt-clock-list" aria-label={t("tool_clocks")}>
          {clocks.map((c) => (
            <li key={c.zone} className={`qkt-clock ${c.isDay ? "is-day" : "is-night"}`}>
              <div className="qkt-clock-main">
                <span className="qkt-clock-city">{c.city}</span>
                <span className="qkt-clock-time" aria-label={`${c.city} ${c.time}`}>{c.time}</span>
              </div>
              <div className="qkt-clock-meta">
                <span>{c.isDay ? t("day") : t("night")}</span>
                <span>{diffText(t, c.diffMin)}</span>
                {c.dayDelta !== 0 && <span>{c.dayDelta < 0 ? t("dayPrev") : t("dayNext")}</span>}
              </div>
              {editable && <IconButton icon="x" label={t("zoneRemove", { city: c.city })} size={14} onClick={() => onRemove(c.zone)} />}
            </li>
          ))}
        </ul>
      )}
      {invalid.length > 0 && <p className="qkt-note qkt-warn">{t("zoneInvalidStored", { names: invalid.join(", ") })}</p>}
      {editable && (
        <form className="qkt-add" onSubmit={(e) => { e.preventDefault(); onAdd(); }}>
          <label className="qkt-label" htmlFor="qkt-zone-input">{t("addZone")}</label>
          <div className="qkt-add-row">
            <input id="qkt-zone-input" className="qkt-input" list="qkt-zone-list" value={draft} placeholder={t("zonePlaceholder")} autoComplete="off" spellCheck={false}
              aria-invalid={error ? true : undefined} aria-describedby={error ? "qkt-zone-err" : undefined} onChange={(e) => onDraft(e.target.value)} />
            <datalist id="qkt-zone-list">{suggestions.map((z) => <option key={z} value={z} />)}</datalist>
            <Button type="submit" size="sm" icon="plus" disabled={!draft.trim()}>{t("zoneAdd")}</Button>
          </div>
          <p id="qkt-zone-err" className="qkt-note qkt-warn" role="alert">{errMsg}</p>
        </form>
      )}
    </div>
  );
}

/** Giờ hiện tại, cập nhật đúng mốc đầu mỗi phút. Chỉ có hẹn giờ khi thẻ đang mở (gỡ khi thu gọn). */
function useMinuteNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let h: ReturnType<typeof setTimeout>;
    const tick = () => { setNow(Date.now()); h = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50); };
    h = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    return () => clearTimeout(h);
  }, []);
  return now;
}

let zoneList: string[] | null = null;
const allZones = (): string[] => {
  if (!zoneList) { try { zoneList = (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); } catch { zoneList = []; } }
  return zoneList;
};

export interface ClocksProps {
  /** QuickSettings.clocks */
  zones: string[];
  /** Lưu danh sách mới (setFeature("quick", { clocks })). Thiếu = chỉ xem. */
  onZones?(next: string[]): void;
  /** Múi giờ máy (mặc định lấy từ Intl). */
  localZone?: string;
}

export function Clocks({ zones, onZones, localZone }: ClocksProps) {
  const { t } = useTq();
  const now = useMinuteNow();
  const lz = useMemo(() => localZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, [localZone]);
  const { clocks, invalid } = useMemo(() => clocksFor(zones, now, lz), [zones, now, lz]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<ZoneError>(null);
  const add = () => {
    const r = addZone(zones, draft);
    if (!r.ok) { setError(r.error); return; }
    setError(null); setDraft(""); onZones?.(r.zones);
  };
  return <ClocksView t={t} clocks={clocks} invalid={invalid} editable={!!onZones} suggestions={allZones()} draft={draft} error={error}
    onDraft={(v) => { setDraft(v); setError(null); }} onAdd={add} onRemove={(z) => onZones?.(removeZone(zones, canonicalZone(z) ?? z))} />;
}
export default Clocks;

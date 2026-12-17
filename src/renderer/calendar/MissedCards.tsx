import { timeOf } from "./format";
import { agoParts } from "./m3-model";
import { Button, IconButton } from "../design";
import { Icon } from "../icons";
import { useTc, type Tc } from "./i18n";
import type { MissedMeeting } from "../../core/calendar-types";

export function agoText(t: Tc, min: number): string {
  const a = agoParts(min);
  if (a.unit === "now") return t("agoNow");
  if (a.unit === "min") return t("agoMin", { n: a.m });
  return a.m === 0 ? t("agoH", { h: a.h }) : t("agoHm", { h: a.h, m: a.m });
}

/** "Bạn lỡ cuộc họp X lúc 09:00 (12 phút trước)" + Tham gia ngay (chỉ khi còn diễn ra và có link) + bỏ qua. */
export function MissedCards({ items, onJoin, onDismiss }: { items: readonly MissedMeeting[]; onJoin(key: string): void; onDismiss(key: string): void }) {
  const { t, lang } = useTc();
  if (!items.length) return null;
  return (
    <section className="cal-missed-list" aria-label={t("missedTitle")}>
      {items.map((m) => {
        const title = m.title || t("untitled");
        return (
          <div key={m.key} className="cal-missed" role="group" aria-label={title}>
            <span className="cal-ic warn" aria-hidden="true"><Icon name="history" size={16} /></span>
            <p className="cal-missed-tx">{t("missedLine", { title, time: timeOf(m.start, lang), ago: agoText(t, m.minutesAgo) })}</p>
            <div className="cal-missed-acts">
              {m.ongoing && m.joinable && <Button variant="primary" size="sm" icon="camera" onClick={() => onJoin(m.key)}>{t("joinNow")}</Button>}
              <IconButton icon="x" label={`${t("dismiss")}: ${title}`} onClick={() => onDismiss(m.key)} />
            </div>
          </div>
        );
      })}
    </section>
  );
}

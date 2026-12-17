import type { InboxDigest } from "../../core/inbox-ipc";
import { Icon } from "../icons";
import { useTi } from "./i18n";
import { priorityTone } from "./model";

const SHOW_GROUPS = 3;

/** Thẻ "Bạn đã bỏ lỡ": gom theo người/nguồn, xếp theo mức khẩn, kèm Xem tất cả / Đánh dấu đã đọc tất cả / Hoãn 1 giờ. */
export function MissedCard({ digest, onSeeAll, onReadAll, onSnooze, onDismiss }: {
  digest: InboxDigest; onSeeAll(): void; onReadAll(): void; onSnooze(): void; onDismiss(): void;
}) {
  const { t } = useTi();
  const groups = [...digest.groups].sort((a, b) => b.topPriority - a.topPriority || b.count - a.count);
  return (
    <section className="inb-missed" aria-labelledby="inb-missed-h">
      <header className="inb-missed-head">
        <span className="gicon" aria-hidden="true"><Icon name="moon" size={15} /></span>
        <div className="inb-missed-tx">
          <h3 id="inb-missed-h">{t("missedTitle")}</h3>
          <span>{t("missedSummary", { n: digest.total })}</span>
        </div>
        <button type="button" className="icon-btn round" onClick={onDismiss} aria-label={t("missedDismiss")} title={t("missedDismiss")}><Icon name="x" size={13} /></button>
      </header>
      <ul className="inb-missed-groups">
        {groups.slice(0, SHOW_GROUPS).map((g) => (
          <li key={g.key} className={`inb-missed-g ${priorityTone(g.topPriority)}`}>
            <span className="inb-missed-name">{g.label}</span>
            <span className="inb-missed-src">{g.sourceLabel}</span>
            <b>{g.count}</b>
          </li>
        ))}
        {groups.length > SHOW_GROUPS && <li className="inb-missed-more">{t("more", { n: groups.slice(SHOW_GROUPS).reduce((s, g) => s + g.count, 0) })}</li>}
      </ul>
      <div className="inb-missed-acts">
        <button type="button" className="btn small primary" onClick={onSeeAll}>{t("missedSeeAll")}</button>
        <button type="button" className="btn small" onClick={onReadAll}><Icon name="tick" size={12} />{t("missedReadAll")}</button>
        <button type="button" className="btn small" onClick={onSnooze}><Icon name="timer" size={12} />{t("missedSnooze")}</button>
      </div>
    </section>
  );
}

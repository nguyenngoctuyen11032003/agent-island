import type { InboxDigest } from "../../core/inbox-ipc";
import { isBareDomain } from "../../core/web-sites";
import { Button, IconButton } from "../design";
import { Icon } from "../icons";
import { useTi } from "./i18n";
import { MoreMenu } from "./MoreMenu";
import { priorityTone } from "./model";

const SHOW_GROUPS = 3;

/**
 * Thẻ "Bạn đã bỏ lỡ": gom theo người/nguồn, xếp theo mức khẩn. hành động chính của màn hình là nút ở thanh dưới danh sách; ở đây "Xem tất cả" và "Đánh dấu đã đọc tất cả" là nút phụ;
 * "Hoãn 1 giờ" nằm trong menu "…".
 */
export function MissedCard({ digest, onSeeAll, onReadAll, onSnooze, onDismiss }: {
  digest: InboxDigest; onSeeAll(): void; onReadAll(): void; onSnooze(): void; onDismiss(): void;
}) {
  const { t } = useTi();
  const groups = [...digest.groups].sort((a, b) => b.topPriority - a.topPriority || b.count - a.count);
  return (
    <section className="inb-missed" aria-labelledby="inb-missed-h">
      <header className="inb-missed-head">
        <span className="inb-ic" aria-hidden="true"><Icon name="moon" size={16} /></span>
        <div className="inb-missed-tx">
          <h3 id="inb-missed-h">{t("missedTitle")}</h3>
          <span>{t("missedSummary", { n: digest.total })}</span>
        </div>
        <IconButton icon="x" label={t("missedDismiss")} onClick={onDismiss} />
      </header>
      <ul className="inb-missed-groups">
        {groups.slice(0, SHOW_GROUPS).map((g) => (
          <li key={g.key} className={`inb-missed-g ${priorityTone(g.topPriority)}`}>
            <span className={isBareDomain(g.label) ? "inb-missed-name sens" : "inb-missed-name"}>{g.label}</span>
            <span className={isBareDomain(g.sourceLabel) ? "inb-missed-src sens" : "inb-missed-src"}>{g.sourceLabel}</span>
            <b>{g.count}</b>
          </li>
        ))}
        {groups.length > SHOW_GROUPS && <li className="inb-missed-more">{t("more", { n: groups.slice(SHOW_GROUPS).reduce((s, g) => s + g.count, 0) })}</li>}
      </ul>
      <div className="inb-missed-acts">
        <Button size="sm" icon="chev" onClick={onSeeAll}>{t("missedSeeAll")}</Button>
        <Button size="sm" icon="tick" onClick={onReadAll}>{t("missedReadAll")}</Button>
        <MoreMenu label={t("moreActions")} placement="up" items={[{ id: "snooze", label: t("missedSnooze"), icon: "snooze", onSelect: onSnooze }]} />
      </div>
    </section>
  );
}

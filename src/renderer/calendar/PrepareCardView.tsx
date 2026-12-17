import { Icon } from "../icons";
import type { PrepareCard } from "../../core/calendar-types";
import { timeOf } from "./format";
import { useTc } from "./i18n";
import { safeLinks } from "./m3-model";

/**
 * Thẻ Chuẩn bị (5 phút trước họp): người tham dự, tài liệu, gợi ý từ Hộp thư. Dữ liệu chỉ ở máy.
 * Tài liệu hiện nhãn + tên miền; link đầy đủ (có thể chứa token) không bao giờ vào DOM, bấm mở qua main (open:link).
 */
export function PrepareCardView({ card, conflicts, onOpenLink, onDismiss }: { card: PrepareCard; conflicts?: readonly string[]; onOpenLink(url: string): void; onDismiss(): void }) {
  const { t, lang } = useTc();
  const links = safeLinks(card.links);
  const hints = card.inboxHints ?? [];
  const title = card.title || t("untitled");
  return (
    <section className="cal-prep" aria-label={t("prepareFor", { title })}>
      <header className="cal-prep-head">
        <span className="gicon" aria-hidden="true"><Icon name="sparkle" size={15} /></span>
        <div className="cal-prep-tx">
          <h3>{t("prepareTitle")}</h3>
          <span title={title}>{title} · {timeOf(card.start, lang)}</span>
        </div>
        <button type="button" className="icon-btn round" onClick={onDismiss} aria-label={t("dismiss")} title={t("dismiss")}><Icon name="x" size={13} /></button>
      </header>
      {card.attendees > 0 && <p className="cal-prep-line"><Icon name="grid" size={13} />{t("attendeesN", { n: card.attendees })}</p>}
      {!!conflicts?.length && <p className="cal-prep-line warn"><Icon name="warn" size={13} />{t("conflictWith", { name: conflicts.map((c) => c || t("untitled")).join(", ") })}</p>}
      {links.length > 0 && (
        <div className="cal-prep-sec">
          <h4>{t("prepareDocs")}</h4>
          <ul>
            {links.map((l) => (
              <li key={l.url}>
                <button type="button" className="cal-prep-link" onClick={() => onOpenLink(l.url)} aria-label={`${t("openDoc")}: ${l.label}`} title={l.host}>
                  <Icon name="link" size={13} /><span>{l.label}</span><em>{l.host}</em>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {hints.length > 0 && (
        <div className="cal-prep-sec">
          <h4>{t("prepareInbox")}</h4>
          <ul>{hints.map((h) => <li key={h.senderName} className="cal-prep-hint"><b>{h.senderName}</b><span>{t("unreadN", { n: h.unread })}</span></li>)}</ul>
        </div>
      )}
    </section>
  );
}

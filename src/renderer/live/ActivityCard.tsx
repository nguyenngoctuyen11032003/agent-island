import { Icon } from "../icons";
import { Button, IconButton } from "../design";
import { LiveIcon } from "./LiveIcon";
import type { Tl } from "./i18n";
import { formatCountdown, percentOf, remainingMs, TONE_ICON, type LiveCard, type ViewAction } from "./model";

export interface ActivityCardProps {
  t: Tl;
  card: LiveCard;
  now: number;
  onAction?(card: LiveCard, action: ViewAction): void;
  onDismiss?(card: LiveCard): void;
}

/** Nội dung riêng theo loại (progress / timer / status / list / alert). Văn bản thuần: React tự escape, không HTML thô. */
function Body({ t, card, now }: { t: Tl; card: LiveCard; now: number }) {
  const left = remainingMs(card.endsAt, now);
  switch (card.kind) {
    case "progress": {
      const pct = percentOf(card.progress);
      const label = t("progressOf", { title: card.masked ? t("maskedTitle") : card.title });
      return (
        <div className="lva-progress-row">
          <div className="lva-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100}
            {...(pct !== undefined ? { "aria-valuenow": pct, "aria-valuetext": t("pct", { n: pct }) } : { "aria-valuetext": t("progressUnknown") })}>
            <span className={`lva-track${pct === undefined ? " is-indeterminate" : ""}`}>
              {pct === undefined ? <span className="lva-run" /> : <span className="lva-fill" style={{ transform: `scaleX(${pct / 100})` }} />}
            </span>
          </div>
          <span className="lva-pct">{pct !== undefined ? t("pct", { n: pct }) : t("progressUnknown")}</span>
          {left !== undefined && <span className="lva-eta">{left > 0 ? t("timerLeft", { time: formatCountdown(left) }) : t("timerDone")}</span>}
        </div>
      );
    }
    case "timer":
      return left === undefined ? null : (
        <p className={`lva-time${left === 0 ? " is-done" : ""}`} role="timer" aria-label={t("timerFor", { title: card.masked ? t("maskedTitle") : card.title })}>
          {left > 0 ? formatCountdown(left) : t("timerDone")}
        </p>
      );
    case "list":
      return card.items && card.items.length > 0 ? (
        <dl className="lva-items">
          {card.items.map((it, i) => (
            <div key={i} className="lva-item"><dt>{it.label}</dt>{it.value !== undefined && <dd>{it.value}</dd>}</div>
          ))}
        </dl>
      ) : <p className="lva-sub">{t("listEmpty")}</p>;
    default:
      return null; // status, alert: tiêu đề + phụ đề + nhãn tone là đủ
  }
}

/** Một activity. `card` đã qua `maskActivity` (che riêng tư khi chia sẻ màn hình). Tối đa 3 nút hành động. */
export function ActivityCard({ t, card, now, onAction, onDismiss }: ActivityCardProps) {
  const title = card.masked ? t("maskedTitle") : card.title;
  const showTone = card.kind === "alert" || card.tone !== "info";
  return (
    <li className={`lva-card lva-tone-${card.tone} lva-kind-${card.kind}${card.masked ? " is-masked" : ""}`} data-activity={card.id}>
      <div className="lva-head">
        <LiveIcon icon={card.icon} kind={card.kind} />
        <div className="lva-text">
          <p className="lva-title" title={card.masked ? t("maskedTitle") : undefined}>{card.title}</p>
          {card.subtitle && <p className="lva-sub">{card.subtitle}</p>}
        </div>
        {showTone && (
          <span className="lva-tone"><Icon name={TONE_ICON[card.tone]} size={13} /><span>{t(`tone_${card.tone}`)}</span></span>
        )}
        {card.priority === "high" && <span className="lva-prio">{t("prioHigh")}</span>}
        <IconButton icon="x" size={14} label={card.masked ? t("dismissMasked") : t("dismiss", { title })} onClick={() => onDismiss?.(card)} />
      </div>
      <Body t={t} card={card} now={now} />
      <div className="lva-foot">
        {card.actions.length > 0 && (
          <div className="lva-actions" role="group" aria-label={card.masked ? t("actionsLabelMasked") : t("actionsLabel", { title })}>
            {card.actions.slice(0, 3).map((a) => (
              <Button key={a.id} size="sm" disabled={a.disabled} {...(card.masked ? { "aria-label": t("maskedAction") } : {})} onClick={() => onAction?.(card, a)}>{a.label}</Button>
            ))}
          </div>
        )}
        {card.sourceName && <span className="lva-source">{t("source", { name: card.sourceName })}</span>}
      </div>
    </li>
  );
}

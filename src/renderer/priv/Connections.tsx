import { Button, Chip, Section } from "../design";
import { Icon } from "../icons";
import type { NetConnectionViewX } from "../../core/priv-connections";
import { countActiveOutbound } from "../../core/priv-connections";
import type { Tp } from "./i18n";
import { BUCKET_ICON, BUCKET_KEY, BUCKET_TONE, DIRECTION_KEY, connBucket, hostsText, pageKey } from "./model";

export function ConnectionRow({ c, t, onGoto }: { c: NetConnectionViewX; t: Tp; onGoto?: (page: string) => void }) {
  const b = connBucket(c);
  const name = t(c.label);
  const pk = pageKey(c.settingsPage);
  return (
    <li className={`prv-conn prv-conn-${b}`}>
      <div className="prv-conn-head">
        <h4 className="prv-conn-name">{name}</h4>
        <Chip tone={BUCKET_TONE[b]} icon={BUCKET_ICON[b]}>{t(BUCKET_KEY[b])}</Chip>
      </div>
      <dl className="prv-dl">
        <div className="prv-dl-row"><dt>{t("colHosts")}</dt><dd className="prv-host">{hostsText(c, t)} <span className="prv-dir">({t(DIRECTION_KEY[c.direction])})</span></dd></div>
        <div className="prv-dl-row"><dt>{t("colWhy")}</dt><dd>{t(c.purpose)}</dd></div>
        <div className="prv-dl-row"><dt>{t("colSends")}</dt><dd>{t(c.sends)}</dd></div>
      </dl>
      {pk && onGoto && c.settingsPage && (
        <div className="prv-conn-act">
          <Button size="sm" variant="secondary" icon="gear" aria-label={t("goto", { name: t(pk) })} onClick={() => onGoto(c.settingsPage!)}>{t("gotoShort")}</Button>
        </div>
      )}
    </li>
  );
}

/** Danh sách đầy đủ mọi cổng mạng; có chữ + biểu tượng cho trạng thái (không chỉ màu). */
export function ConnectionsSection({ conns, t, onGoto }: { conns: readonly NetConnectionViewX[]; t: Tp; onGoto?: (page: string) => void }) {
  const n = countActiveOutbound(conns);
  return (
    <Section title={t("connTitle")} description={t("connDesc")}>
      <p className="prv-summary" role="status"><Icon name={n > 0 ? "link" : "shield"} size={16} /> <span>{n > 0 ? t("connSummary", { n }) : t("connSummaryNone")}</span></p>
      <ul className="prv-conn-list" role="list" aria-label={t("connTitle")}>
        {conns.map((c) => <ConnectionRow key={c.label} c={c} t={t} {...(onGoto ? { onGoto } : {})} />)}
      </ul>
      <p className="prv-note">{t("ipNote")}</p>
    </Section>
  );
}

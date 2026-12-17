import { Button, Chip, Section } from "../design";
import type { DataSourceView } from "../../core/priv-sources";
import type { Tp } from "./i18n";
import { keepKey, pageKey } from "./model";

export function SourceRow({ s, t, onGoto }: { s: DataSourceView; t: Tp; onGoto?: (page: string) => void }) {
  const keep = t(keepKey(s.keep.kind, s.keep.max != null), { n: s.keep.n ?? 0, max: s.keep.max ?? 0 });
  const pk = pageKey(s.settingsPage);
  return (
    <li className="prv-src">
      <div className="prv-conn-head">
        <h4 className="prv-conn-name">{t(`src_${s.id}`)}</h4>
        <span className="prv-chips">
          <Chip tone={s.enabled ? "accent" : "neutral"} icon={s.enabled ? "check" : "pause"}>{s.enabled ? t("srcOn") : t("srcOff")}</Chip>
          <Chip>{s.defaultOn ? t("srcDefaultOn") : t("srcDefaultOff")}</Chip>
        </span>
      </div>
      <dl className="prv-dl">
        <div className="prv-dl-row"><dt>{t("colReads")}</dt><dd>{t(`src_${s.id}_r`)}</dd></div>
        <div className="prv-dl-row"><dt>{t("colStores")}</dt><dd>{t(s.variant ? `src_${s.id}_w_${s.variant}` : `src_${s.id}_w`)}</dd></div>
        <div className="prv-dl-row"><dt>{t("colKeep")}</dt><dd>{keep}</dd></div>
      </dl>
      {pk && onGoto && (
        <div className="prv-conn-act">
          <Button size="sm" variant="secondary" icon="gear" aria-label={t("goto", { name: t(pk) })} onClick={() => onGoto(s.settingsPage)}>{t("gotoShort")}</Button>
        </div>
      )}
    </li>
  );
}

export function SourcesSection({ sources, t, onGoto }: { sources: readonly DataSourceView[]; t: Tp; onGoto?: (page: string) => void }) {
  return (
    <Section title={t("srcTitle")} description={t("srcDesc")}>
      <ul className="prv-conn-list" role="list" aria-label={t("srcTitle")}>
        {sources.map((s) => <SourceRow key={s.id} s={s} t={t} {...(onGoto ? { onGoto } : {})} />)}
      </ul>
    </Section>
  );
}

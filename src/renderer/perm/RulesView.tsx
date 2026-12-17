import type { PermRule, RuleExpiry } from "../../core/agent-types";
import { EmptyState, ErrorState, Skeleton } from "../design";
import { Group, Row } from "../settings-ui";
import type { Tp } from "./i18n";
import { describeRule, expiryChoices, expiryOptionKey, expiryText, FOREVER_REMIND_DAYS, isDueForReview, ruleName, sortRules, usesText } from "./model";
import type { Notice, Status } from "./store";

export interface RulesViewProps {
  t: Tp;
  now: number;
  status: Status;
  rules: readonly PermRule[];
  /** id quy tắc đang được xử lý (khóa nút để không bấm đúp). */
  busy: string | null;
  notice: Notice | null;
  onRevoke(id: string): void;
  onExpiry(id: string, e: RuleExpiry): void;
  onRemind(id: string): void;
  onRetry(): void;
}

export function NoticeLine({ t, notice }: { t: Tp; notice: Notice | null }) {
  if (!notice) return null;
  return <p className={`perm-note ${notice.tone === "error" ? "perm-err" : "perm-ok"}`} role={notice.tone === "error" ? "alert" : "status"}>{t(notice.key, notice.vars)}</p>;
}

/** Banner nhắc xem lại quy tắc vĩnh viễn đến hạn. */
export function ReviewBanner({ t, due, busy, onRemind, onRevoke }: { t: Tp; due: readonly PermRule[]; busy: string | null; onRemind(id: string): void; onRevoke(id: string): void }) {
  if (due.length === 0) return null;
  return (
    <div className="perm-banner" role="region" aria-label={t("reviewTitle", { n: due.length })}>
      <b className="perm-banner-t">{t("reviewTitle", { n: due.length })}</b>
      <p className="perm-banner-d">{t("reviewBody", { days: FOREVER_REMIND_DAYS })}</p>
      <ul className="perm-banner-l">
        {due.map((r) => {
          const d = describeRule(r, t);
          const name = `${ruleName(r)} — ${d.scope}`;
          return (
            <li key={r.id} className="perm-banner-i">
              <span className="perm-clip" title={name}>{ruleName(r)}</span>
              <button type="button" className="perm-btn" disabled={busy !== null} aria-label={t("reviewKeepAria", { days: FOREVER_REMIND_DAYS, desc: name })} onClick={() => onRemind(r.id)}>{t("reviewKeep", { days: FOREVER_REMIND_DAYS })}</button>
              <button type="button" className="perm-btn perm-btn-danger" disabled={busy !== null} aria-label={t("revokeAria", { desc: name })} onClick={() => onRevoke(r.id)}>{t("revoke")}</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Một quy tắc: công cụ, phạm vi, thư mục, agent, số lần dùng, hạn (đổi được) và nút thu hồi. */
export function RuleItem({ t, now, rule, busy, onRevoke, onExpiry }: { t: Tp; now: number; rule: PermRule; busy: string | null; onRevoke(id: string): void; onExpiry(id: string, e: RuleExpiry): void }) {
  const d = describeRule(rule, t);
  const name = `${ruleName(rule)} — ${d.scope}`;
  const due = isDueForReview(rule, now);
  const off = busy !== null;
  return (
    <li className={`perm-rule${due ? " perm-rule-due" : ""}`} aria-busy={busy === rule.id || undefined}>
      <div className="perm-rule-h">
        <span className="perm-tag">{rule.scope.tool}</span>
        <span className="perm-rule-s">{d.scope}</span>
        {due && <span className="perm-tag perm-tag-warn">{t("reviewDue")}</span>}
      </div>
      <div className="perm-meta">
        <span className="perm-clip" title={rule.scope.dir}>{d.dir}</span>
        <span>{d.agent}</span>
        <span>{usesText(rule, now, t)}</span>
        <span>{expiryText(rule, now, t)}</span>
      </div>
      <div className="perm-actions">
        <label className="perm-sel">
          <span>{t("expiryLabel")}</span>
          <select className="perm-select" value={rule.expiry} disabled={off} aria-label={t("expiryAria", { desc: name })} onChange={(e) => onExpiry(rule.id, e.target.value as RuleExpiry)}>
            {expiryChoices(rule).map((e) => <option key={e} value={e}>{t(expiryOptionKey(e))}</option>)}
            {!expiryChoices(rule).includes(rule.expiry) && <option value={rule.expiry}>{t(expiryOptionKey(rule.expiry))}</option>}
          </select>
        </label>
        <button type="button" className="perm-btn perm-btn-danger" disabled={off} aria-label={t("revokeAria", { desc: name })} onClick={() => onRevoke(rule.id)}>{t("revoke")}</button>
      </div>
    </li>
  );
}

/** Phần quy tắc: giới thiệu, banner xem lại, danh sách (thuần: không hook, test được bằng cách gọi trực tiếp). */
export function RulesView(p: RulesViewProps) {
  const { t, now } = p;
  const sorted = sortRules(p.rules, now);
  const due = sorted.filter((r) => isDueForReview(r, now));
  return (
    <Group title={t("rulesTitle")}>
      <Row title={t("rulesIntro")} note />
      <div className="perm-body">
        <NoticeLine t={t} notice={p.notice} />
        {p.status === "loading" && <div className="perm-state"><Skeleton rows={3} label={t("loading")} /></div>}
        {p.status === "error" && <div className="perm-state"><ErrorState title={t("loadError")} fix={t("loadErrorFix")} retryLabel={t("retry")} onRetry={p.onRetry} /></div>}
        {p.status === "ready" && (
          <>
            <ReviewBanner t={t} due={due} busy={p.busy} onRemind={p.onRemind} onRevoke={p.onRevoke} />
            {sorted.length === 0 ? <div className="perm-state"><EmptyState icon="shield" title={t("rulesEmptyTitle")} hint={t("rulesEmptyHint")} /></div> : (
              <ul className="perm-list" aria-label={t("rulesList")}>
                {sorted.map((r) => <RuleItem key={r.id} t={t} now={now} rule={r} busy={p.busy} onRevoke={p.onRevoke} onExpiry={p.onExpiry} />)}
              </ul>
            )}
          </>
        )}
      </div>
    </Group>
  );
}

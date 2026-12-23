import { useState } from "react";
import type { InboxHealthView } from "../../core/inbox-ipc";
import { Button } from "../design";
import { inbox } from "./client";
import { healthProblems, type HealthProblem } from "./health";
import { useTi } from "./i18n";

const MAX_LINES = 3;

/**
 * Dải Source Health: chấm cảnh báo + một dòng cho mỗi nguồn hỏng ("Gmail: chưa đồng bộ được 40 phút, đăng nhập lại").
 * Liên kết "Sửa ngay" CHỈ khi fixUri là ms-settings: hoặc https; bấm thì gửi "fix:<sourceId>" để MAIN mở URI nó đang giữ
 * (renderer không chuyển URI cho main mở). Kèm nút "Gửi thông báo thử".
 */
export function HealthStrip({ health, now, quiet = false, onToast }: { health: InboxHealthView[]; now: number; /** Đã có tin và mọi nguồn ổn: ẩn cả dải (không cần nút gửi thử). */ quiet?: boolean; onToast(m: string): void }) {
  const { t, maybe } = useTi();
  const [testing, setTesting] = useState(false);
  const list = healthProblems(health, now);
  const worst = list[0]?.tone;

  const line = (p: HealthProblem) => {
    const parts: string[] = [];
    if (p.staleMin !== undefined) parts.push(t("healthStale", { n: p.staleMin }));
    else parts.push((p.reason && maybe(`hr_${p.reason}`)) || p.message || maybe(`st_${p.status}`) || p.status);
    if (p.action) parts.push(t(`fix_${p.action}`));
    return parts.join(", ");
  };
  const fix = (p: HealthProblem) => void inbox.open(`fix:${p.sourceId}`).then((ok) => { if (!ok) onToast(t("actionFailed")); }, () => onToast(t("actionFailed")));
  const selfTest = () => {
    setTesting(true);
    inbox.selfTest().then((r) => {
      onToast(r?.ok ? (typeof r.latencyMs === "number" ? t("selfTestOk", { n: Math.round(r.latencyMs) }) : t("selfTestOkNoTime")) : t("selfTestFail"));
    }, () => onToast(t("selfTestFail"))).finally(() => setTesting(false));
  };

  if (quiet && list.length === 0 && !testing) return null;
  return (
    <section className={`inb-health${worst ? ` ${worst}` : " is-ok"}`} aria-label={t("healthLabel")}>
      {list.length > 0 && (
        <div className="inb-health-list" role="status">
          {list.slice(0, MAX_LINES).map((p) => (
            <p key={p.sourceId} className={`inb-health-row ${p.tone}`}>
              <i className="inb-dot" aria-hidden="true" />
              <span><b>{p.label}</b>: {line(p)}</span>
              {p.fixable && <Button size="sm" icon="link" onClick={() => fix(p)}>{t("fixNow")}</Button>}
            </p>
          ))}
          {list.length > MAX_LINES && <p className="inb-health-more">{t("healthIssues", { n: list.length })}</p>}
        </div>
      )}
      <Button size="sm" icon="bell" className="inb-selftest" onClick={selfTest} loading={testing}>{testing ? t("selfTesting") : t("selfTest")}</Button>
    </section>
  );
}

import { useId, type FormEvent } from "react";
import { ConfirmText } from "../ConfirmIcon";
import type { RmdListResult } from "../../core/rmd-types";
import type { RmdLang, Zone } from "../../core/rmd-time";
import { Banner, Button, Chip, EmptyState, Skeleton } from "../design";
import type { Tr } from "./i18n";
import { FIRED_SHOWN, firedRowOf, rowOf, type Preview } from "./model";

export type LoadState = "loading" | "ready" | "error";

export interface RemindersViewProps {
  t: Tr;
  lang: RmdLang;
  now: number;
  zone: Zone;
  status: LoadState;
  list: RmdListResult | null;
  text: string;
  /** null = ô nhập đang trống; "loading" = đang phân tích. */
  preview: Preview | "loading" | null;
  busy: boolean;
  message: { kind: "ok" | "error"; text: string } | null;
  onText(v: string): void;
  onSubmit(): void;
  onCancel(id: string): void;
  onSnooze(id: string, minutes: number): void;
  onRetry(): void;
}

/**
 * Giao diện thuần của "Lời nhắc": ô gõ câu tự nhiên + xem trước "Sẽ nhắc lúc …" + xác nhận, danh sách chờ / đã nhắc, hoãn, hủy.
 * Toàn bộ trạng thái và IPC ở RemindersPanel; file này chỉ vẽ (render tĩnh được, dễ test).
 */
export function RemindersView(p: RemindersViewProps) {
  const { t } = p;
  const id = useId();
  const inputId = `${id}-in`, previewId = `${id}-pv`;
  const pv = p.preview !== null && p.preview !== "loading" ? p.preview : null;
  const needsConfirm = pv?.ok === true && pv.needsConfirm;
  const canSubmit = p.text.trim().length > 0 && !p.busy && (pv === null ? true : pv.ok);
  const submit = (e: FormEvent) => { e.preventDefault(); if (canSubmit) p.onSubmit(); };

  return (
    <section className="rmd-panel" aria-label={t("title")}>
      <h3 className="rmd-title">{t("title")}</h3>
      <p className="rmd-intro">{t("intro")}</p>

      {p.list && !p.list.enabled && <Banner tone="warning">{t("disabledBanner")}</Banner>}
      {p.list && p.list.enabled && !p.list.appsEnabled && <Banner tone="info">{t("appsDisabledBanner")}</Banner>}

      <form className="rmd-form" onSubmit={submit}>
        <label className="rmd-label" htmlFor={inputId}>{t("inputLabel")}</label>
        <div className="rmd-form-row">
          <input id={inputId} className="rmd-input" type="text" value={p.text} maxLength={500} autoComplete="off"
            placeholder={t("inputPlaceholder")} aria-describedby={previewId} onChange={(e) => p.onText(e.currentTarget.value)} />
          <Button type="submit" variant={needsConfirm ? "primary" : "secondary"} disabled={!canSubmit} loading={p.busy}>
            {p.busy ? t("adding") : needsConfirm ? t("confirmAdd") : t("add")}
          </Button>
        </div>

        <div id={previewId} className="rmd-preview" aria-live="polite" aria-atomic="true">
          {p.preview === null && <p className="rmd-hint">{t("typeToPreview")}</p>}
          {p.preview === "loading" && <p className="rmd-hint">{t("loading")}</p>}
          {pv?.ok === true && (
            <div className={`rmd-pv rmd-pv-${pv.confidence}`} aria-label={t("previewLabel")}>
              <p className="rmd-pv-head">
                <span className="rmd-pv-when">{pv.headline}</span>
                {pv.eta && <span className="rmd-pv-eta"> ({pv.eta})</span>}
              </p>
              <p className="rmd-pv-text">{pv.content}</p>
              <p className="rmd-pv-conf"><Chip tone={pv.confidence === "high" ? "success" : pv.confidence === "medium" ? "warning" : "danger"}>{pv.confidenceLabel}</Chip></p>
              {pv.notes.length > 0 && (
                <ul className="rmd-notes" aria-label={t("notesLabel")}>{pv.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              )}
              {pv.needsConfirm && <p className="rmd-check">{t("checkHint")}</p>}
            </div>
          )}
          {pv?.ok === false && (
            <div className="rmd-pv rmd-pv-fail" role="alert">
              <p className="rmd-pv-head">{pv.title}</p>
              <p className="rmd-pv-text">{pv.message}</p>
            </div>
          )}
        </div>
        {p.message && <p className={`rmd-msg rmd-msg-${p.message.kind}`} role={p.message.kind === "error" ? "alert" : "status"}>{p.message.text}</p>}
      </form>
      <p className="rmd-privacy">{t("privacy")}</p>

      {p.status === "loading" && <Skeleton rows={2} label={t("loading")} />}
      {p.status === "error" && (
        <Banner tone="danger" title={t("loadError")} action={{ label: t("retry"), onClick: p.onRetry }} />
      )}
      {p.status === "ready" && p.list && (
        <>
          <section className="rmd-block" aria-labelledby={`${id}-wait`}>
            <h4 id={`${id}-wait`} className="rmd-sub">{t("pending")}</h4>
            {p.list.pending.length === 0 ? <EmptyState icon="bell" title={t("pendingEmpty")} /> : (
              <ul className="rmd-list" role="list">
                {p.list.pending.map((r) => {
                  const row = rowOf(r, p.now, p.zone, p.lang, t);
                  return (
                    <li key={r.id} className="rmd-item">
                      <div className="rmd-item-main">
                        <p className="rmd-item-text">{row.text}</p>
                        <p className="rmd-item-sub">
                          <span>{row.when}</span>
                          {row.eta && <span> · {row.eta}</span>}
                          {row.snoozed && <span> · {row.snoozed}</span>}
                        </p>
                      </div>
                      <div className="rmd-item-act">
                        <Button size="sm" variant="ghost" aria-label={t("snoozeAria", { text: row.text, what: t("snooze10") })} onClick={() => p.onSnooze(r.id, 10)}>{t("snooze10")}</Button>
                        <Button size="sm" variant="ghost" aria-label={t("snoozeAria", { text: row.text, what: t("snooze60") })} onClick={() => p.onSnooze(r.id, 60)}>{t("snooze60")}</Button>
                        <ConfirmText variant="danger" text={t("cancel")} confirm={t("cancelConfirm")} label={t("cancelAria", { text: row.text })} onConfirm={() => p.onCancel(r.id)} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rmd-block" aria-labelledby={`${id}-done`}>
            <h4 id={`${id}-done`} className="rmd-sub">{t("fired")}</h4>
            {p.list.fired.length === 0 ? <p className="rmd-hint">{t("firedEmpty")}</p> : (
              <ul className="rmd-list" role="list">
                {p.list.fired.slice(0, FIRED_SHOWN).map((r) => {
                  const row = firedRowOf(r, p.now, p.zone, p.lang, t);
                  return (
                    <li key={r.id} className="rmd-item rmd-item-done">
                      <div className="rmd-item-main">
                        <p className="rmd-item-text">{row.text}</p>
                        <p className="rmd-item-sub">{row.when}</p>
                      </div>
                      <div className="rmd-item-act">
                        <Button size="sm" variant="ghost" aria-label={t("remindAgainAria", { text: row.text })} onClick={() => p.onSnooze(r.id, 10)}>{t("remindAgain")}</Button>
                        <ConfirmText text={t("remove")} confirm={t("removeConfirm")} label={t("removeAria", { text: row.text })} onConfirm={() => p.onCancel(r.id)} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </section>
  );
}

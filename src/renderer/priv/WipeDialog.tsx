import { Banner, Button, Sheet } from "../design";
import type { PrivWipeResult } from "../../core/m10-types";
import type { PrivDataItemX } from "../../core/priv-data";
import type { Load } from "./DataPanel";
import { ItemFlags } from "./DataPanel";
import type { Tp } from "./i18n";
import { confirmMatches, formatBytes, noteKey, splitByAction, totalBytes, wipeErrKey } from "./model";
import { isRealKey } from "../i18n/ime";

export type WipePhase = "closed" | "review" | "confirm" | "running" | "done";
export interface WipeDialogProps {
  t: Tp;
  phase: WipePhase;
  preview: Load<PrivDataItemX[]>;
  typed: string;
  result?: PrivWipeResult | null;
  onTyped(v: string): void;
  onNext(): void;
  onBack(): void;
  onCancel(): void;
  onConfirm(): void;
  onRetry(): void;
}

function ItemList({ items, t, label }: { items: readonly PrivDataItemX[]; t: Tp; label: string }) {
  return (
    <ul className="prv-wipe-list" role="list" aria-label={label}>
      {items.map((it, i) => {
        const nk = noteKey(it.note);
        return (
          <li key={`${it.path}-${i}`} className="prv-wipe-item">
            <span className="prv-path">{it.path}</span>
            {it.action === "elsewhere" ? (nk ? <span className="prv-sub">{t(nk)}</span> : null) : <span className="prv-sub prv-num">{formatBytes(it.bytes, t)}</span>}
            {it.action === "keep" && <ItemFlags it={it} t={t} />}
          </li>
        );
      })}
    </ul>
  );
}

/** Hộp thoại xóa 2 bước: (1) xem lại danh sách sẽ xóa, (2) gõ từ xác nhận. Nút mặc định là Hủy. Không hoàn tác. */
export function WipeDialog(p: WipeDialogProps) {
  const { t } = p;
  const open = p.phase !== "closed";
  const word = t("wipeWord");
  if (!open) return null;

  if (p.phase === "done" && p.result) {
    return (
      <Sheet open title={t("wipeTitle")} closeLabel={t("close")} onClose={p.onCancel}
        footer={<Button variant="secondary" data-autofocus onClick={p.onCancel}>{t("close")}</Button>}>
        <div role="status" aria-live="polite">
          {p.result.ok
            ? <Banner tone="info">{t("wipeDone", { n: p.result.removed })}</Banner>
            : p.result.error === "partial"
              ? <Banner tone="warning">{t("wipePartial", { n: p.result.removed })}</Banner>
              : <Banner tone="danger">{t(wipeErrKey(p.result.error))}</Banner>}
        </div>
      </Sheet>
    );
  }

  const parts = p.preview.state === "ok" ? splitByAction(p.preview.data) : { del: [], keep: [], elsewhere: [] };
  const running = p.phase === "running";
  const step1 = p.phase === "review";
  const matches = confirmMatches(p.typed, word);

  return (
    <Sheet open title={t("wipeTitle")} closeLabel={t("close")} onClose={running ? () => undefined : p.onCancel}
      footer={step1 ? (
        <>
          <Button variant="secondary" data-autofocus onClick={p.onCancel}>{t("wipeCancel")}</Button>
          <Button variant="danger" disabled={p.preview.state !== "ok"} onClick={p.onNext}>{t("wipeNext")}</Button>
        </>
      ) : (
        <>
          <Button variant="secondary" disabled={running} onClick={p.onBack}>{t("wipeBack")}</Button>
          <Button variant="secondary" disabled={running} onClick={p.onCancel}>{t("wipeCancel")}</Button>
          <Button variant="danger" icon="trash" disabled={!matches} loading={running} onClick={p.onConfirm}>{running ? t("wiping") : t("wipeConfirm")}</Button>
        </>
      )}>
      <p className="prv-step">{step1 ? t("wipeStep1") : t("wipeStep2")}</p>
      {step1 && p.preview.state === "loading" && <p role="status">{t("loading")}</p>}
      {step1 && p.preview.state === "error" && <Banner tone="danger" action={{ label: t("retry"), onClick: p.onRetry }}>{t("loadError")}</Banner>}
      {step1 && p.preview.state === "ok" && (
        <>
          <p>{t("wipeLead", { n: parts.del.length, size: formatBytes(totalBytes(parts.del), t) })}</p>
          <h3 className="prv-h4">{t("wipeWillDelete")}</h3>
          <ItemList items={parts.del} t={t} label={t("wipeWillDelete")} />
          {parts.keep.length > 0 && (<><h3 className="prv-h4">{t("wipeKept")}</h3><ItemList items={parts.keep} t={t} label={t("wipeKept")} /></>)}
          {parts.elsewhere.length > 0 && (<><h3 className="prv-h4">{t("wipeElsewhere")}</h3><p className="prv-hint">{t("wipeElsewhereHint")}</p><ItemList items={parts.elsewhere} t={t} label={t("wipeElsewhere")} /></>)}
        </>
      )}
      {!step1 && (
        <>
          <Banner tone="danger">{t("wipeIrreversible")}</Banner>
          <label className="prv-field">
            <span>{t("wipeTypeLabel", { word })}</span>
            <input className="prv-input" type="text" autoComplete="off" spellCheck={false} aria-label={t("wipeTypeField", { word })} data-autofocus
              value={p.typed} disabled={running} onChange={(e) => p.onTyped(e.currentTarget.value)}
              onKeyDown={(e) => { if (isRealKey(e) && matches && !running) { e.preventDefault(); p.onConfirm(); } }} />
          </label>
        </>
      )}
    </Sheet>
  );
}

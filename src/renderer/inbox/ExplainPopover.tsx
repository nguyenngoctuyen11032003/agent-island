import { useEffect, useRef, useState } from "react";
import type { InboxExplain } from "../../core/inbox-ipc";
import type { DecisionReason } from "../../core/inbox-types";
import { Button, IconButton } from "../design";
import { Icon } from "../icons";
import { inbox } from "./client";
import { useTi } from "./i18n";

type Load = { s: "loading" } | { s: "error" } | { s: "ok"; x: InboxExplain };

/**
 * Popover "Vì sao tôi thấy điều này": điểm, mức, quyết định và lý do (câu chữ theo mã lý do, không lộ nội dung tin),
 * kèm "Luôn coi là quan trọng" / "Không hiện loại này nữa". Esc hoặc nút Đóng để đóng; focus trả về chỗ mở.
 */
export function ExplainPopover({ id, muteScope, onClose, onToast }: { id: string; /** InboxView.muteScope: tắt tiếng áp rộng hơn tên đang hiện. */ muteScope?: string; onClose(): void; onToast(m: string): void }) {
  const { t, maybe } = useTi();
  const [load, setLoad] = useState<Load>({ s: "loading" });
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    setLoad({ s: "loading" });
    inbox.explain(id).then((x) => { if (live) setLoad(x ? { s: "ok", x } : { s: "error" }); }, () => { if (live) setLoad({ s: "error" }); });
    return () => { live = false; };
  }, [id]);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => { back?.focus?.({ preventScroll: true }); };
  }, []);

  const reason = (r: DecisionReason) => maybe(`r_${r.code}`) ?? r.code;
  const verdict = (v: string) => maybe(`v_${v}`) ?? v;
  const rule = (action: "always-important" | "never-show-kind") =>
    void inbox.mark(id, action).then((ok) => { onToast(t(ok ? "ruleSaved" : "actionFailed")); if (ok) onClose(); }, () => onToast(t("actionFailed")));

  return (
    <div ref={box} className="inb-explain" role="dialog" aria-modal="false" aria-labelledby="inb-explain-h" tabIndex={-1}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <header className="inb-explain-head">
        <h3 id="inb-explain-h">{t("explainTitle")}</h3>
        <IconButton icon="x" label={t("close")} onClick={onClose} />
      </header>
      {load.s === "loading" && <p className="inb-explain-note" role="status" aria-busy="true"><Icon name="history" size={12} />{t("explainLoading")}</p>}
      {load.s === "error" && <p className="inb-explain-note warn" role="alert"><Icon name="warn" size={12} />{t("explainFail")}</p>}
      {load.s === "ok" && (
        <>
          <p className="inb-explain-score">
            <b>{verdict(load.x.verdict)}</b>
            <span>{t("explainScore", { score: Math.round(load.x.score * 10) / 10, p: load.x.priority })}</span>
          </p>
          <ul className="inb-explain-reasons">
            {load.x.reasons.map((r, i) => (
              <li key={`${r.code}-${i}`}>
                <span>{reason(r)}</span>
                {typeof r.weight === "number" && r.weight !== 0 && <em className={r.weight > 0 ? "up" : "down"}>{r.weight > 0 ? `+${r.weight}` : r.weight}</em>}
              </li>
            ))}
          </ul>
          {load.x.steps.length > 1 && (
            <details className="inb-explain-steps">
              <summary>{t("explainHistory")}</summary>
              <ol>{load.x.steps.map((s, i) => <li key={i}><b>{verdict(s.verdict)}</b>: {s.reasons.map(reason).join(", ")}</li>)}</ol>
            </details>
          )}
        </>
      )}
      <div className="inb-explain-acts">
        <Button size="sm" variant="primary" onClick={() => rule("always-important")}>{t("alwaysImportant")}</Button>
        <Button size="sm" onClick={() => rule("never-show-kind")}>{muteScope ? t("neverShowKindIn", { source: muteScope }) : t("neverShowKind")}</Button>
      </div>
    </div>
  );
}

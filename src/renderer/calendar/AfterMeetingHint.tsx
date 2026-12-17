import { useState } from "react";
import { Icon } from "../icons";
import { useTc } from "./i18n";

/** Sau họp: gợi ý "Ghi chú nhanh" (ô nhập ngay tại chỗ, lưu bằng notes:save) và "Tạo việc". */
export function AfterMeetingHint({ title, onSaveNote, onCreateTask, onDismiss, defaultComposing = false }: {
  title: string; onSaveNote(text: string): Promise<boolean>; onCreateTask(): Promise<boolean>; onDismiss(): void; defaultComposing?: boolean;
}) {
  const { t } = useTc();
  const [composing, setComposing] = useState(defaultComposing);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try { if (await onSaveNote(text)) onDismiss(); } finally { setBusy(false); }
  };
  return (
    <section className="cal-after" aria-label={t("afterTitle", { title })}>
      <div className="cal-after-top">
        <span className="gicon" aria-hidden="true"><Icon name="note" size={15} /></span>
        <p className="cal-after-tx">{t("afterTitle", { title })}</p>
        <button type="button" className="icon-btn round" onClick={onDismiss} aria-label={t("dismiss")} title={t("dismiss")}><Icon name="x" size={13} /></button>
      </div>
      {composing ? (
        <form className="cal-after-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <textarea value={text} rows={3} maxLength={4000} aria-label={t("noteLabel")} placeholder={t("notePh")} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setComposing(false); } }} />
          <div className="cal-after-acts">
            <button type="submit" className="btn primary small" disabled={busy || !text.trim()}>{t("save")}</button>
            <button type="button" className="btn small" onClick={() => { setComposing(false); setText(""); }}>{t("cancel")}</button>
          </div>
        </form>
      ) : (
        <div className="cal-after-acts">
          <button type="button" className="btn small" onClick={() => setComposing(true)}><Icon name="compose" size={13} />{t("quickNote")}</button>
          <button type="button" className="btn small" onClick={() => void onCreateTask()}><Icon name="tick" size={13} />{t("createTask")}</button>
        </div>
      )}
    </section>
  );
}

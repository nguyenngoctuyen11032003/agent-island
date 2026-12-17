import { useState } from "react";
import { Button, IconButton } from "../design";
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
        <span className="cal-ic" aria-hidden="true"><Icon name="note" size={16} /></span>
        <p className="cal-after-tx">{t("afterTitle", { title })}</p>
        <IconButton icon="x" label={t("dismiss")} onClick={onDismiss} />
      </div>
      {composing ? (
        <form className="cal-after-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <textarea value={text} rows={3} maxLength={4000} aria-label={t("noteLabel")} placeholder={t("notePh")} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setComposing(false); } }} />
          <div className="cal-after-acts">
            <Button type="submit" variant="primary" size="sm" loading={busy} disabled={!text.trim()}>{t("save")}</Button>
            <Button size="sm" onClick={() => { setComposing(false); setText(""); }}>{t("cancel")}</Button>
          </div>
        </form>
      ) : (
        <div className="cal-after-acts">
          <Button size="sm" icon="compose" onClick={() => setComposing(true)}>{t("quickNote")}</Button>
          <Button size="sm" icon="tick" onClick={() => void onCreateTask()}>{t("createTask")}</Button>
        </div>
      )}
    </section>
  );
}

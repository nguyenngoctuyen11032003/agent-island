import { useEffect, useRef, useState } from "react";
import { Button } from "../design";
import type { QuickApi } from "./api";
import { useTq, type Tq } from "./i18n";
import { errorText } from "./model";

export interface ShotViewProps {
  t: Tq;
  busy: boolean;
  /** Thư mục lưu đang dùng ("" = mặc định). */
  folder: string;
  result: { ok: boolean; text: string } | null;
  onCapture(): void;
}

export function ScreenshotView({ t, busy, folder, result, onCapture }: ShotViewProps) {
  return (
    <div className="qkt-shot">
      <Button variant="primary" size="sm" icon="camera" loading={busy} onClick={onCapture}>{busy ? t("shotBusy") : t("shot")}</Button>
      <p className={`qkt-result${result && !result.ok ? " qkt-warn" : ""}`} role="status" aria-live="polite">{result ? result.text : ""}</p>
      <p className="qkt-note"><strong>{t("shotFolder")}:</strong> <span className="qkt-path">{folder || t("shotFolderDefault")}</span></p>
      <p className="qkt-note">{t("shotReveal")} {t("shotNoPrivacy")}</p>
    </div>
  );
}

/** Chụp màn hình đang có con trỏ, lưu PNG vào thư mục đã chọn. Chỉ khi bấm; không gửi đi đâu. */
export function Screenshot({ api, folder }: { api: QuickApi; folder: string }) {
  const { t } = useTq();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ShotViewProps["result"]>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const go = async () => {
    if (busy) return;
    setBusy(true); setResult(null);
    try {
      const r = await api.capture();
      if (!alive.current) return;
      setResult(r.ok && r.path ? { ok: true, text: t("shotSaved", { path: r.path }) } : { ok: false, text: t("shotFailed", { reason: errorText(t, r.code, r.message) ?? t("errGeneric") }) });
    } catch { if (alive.current) setResult({ ok: false, text: t("shotFailed", { reason: t("errGeneric") }) }); }
    finally { if (alive.current) setBusy(false); }
  };
  return <ScreenshotView t={t} busy={busy} folder={folder} result={result} onCapture={() => void go()} />;
}
export default Screenshot;

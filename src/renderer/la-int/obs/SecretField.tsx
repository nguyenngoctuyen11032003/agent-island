import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "../../design";
import type { SecretApi } from "./secret-api";

export interface SecretLabels {
  label: string;
  hint: string;
  save: string;
  clear: string;
  saved: string;
  notSaved: string;
  failed: string;
}

export interface SecretFieldViewProps {
  labels: SecretLabels;
  /** null = đang kiểm tra. */
  has: boolean | null;
  value: string;
  busy: boolean;
  error: boolean;
  disabled?: boolean;
  onValue(v: string): void;
  onSave(): void;
  onClear(): void;
}

/** Thuần (test bằng renderToStaticMarkup). KHÔNG BAO GIỜ nhận hay hiện giá trị đã lưu: chỉ trạng thái "đã lưu/chưa lưu". */
export function SecretFieldView({ labels, has, value, busy, error, disabled, onValue, onSave, onClear }: SecretFieldViewProps) {
  const id = useId();
  const status = has === null ? "" : has ? labels.saved : labels.notSaved;
  return (
    <div className="lio-secret">
      <div className="lio-secret-row">
        <input id={`${id}-in`} aria-label={labels.label} aria-describedby={`${id}-st`} className="lio-input lio-secret-in" type="password" value={value} autoComplete="off" spellCheck={false} disabled={disabled || busy}
          onChange={(e) => onValue(e.target.value)} />
        <Button variant="primary" size="sm" disabled={disabled || busy || value.length === 0} onClick={onSave}>{labels.save}</Button>
        <Button variant="ghost" size="sm" disabled={disabled || busy || has !== true} onClick={onClear}>{labels.clear}</Button>
      </div>
      <span id={`${id}-st`} className={`lio-note${has ? " is-ok" : ""}`} role="status">{status}</span>
      {error && <span className="lio-err" role="alert">{labels.failed}</span>}
      <span className="lio-note">{labels.hint}</span>
    </div>
  );
}

/** Ô nhập bí mật: lưu qua IPC rồi XÓA ngay ô nhập; trạng thái lấy từ `hasSecret`. */
export function SecretField({ labels, api, disabled }: { labels: SecretLabels; api: SecretApi; disabled?: boolean }) {
  const [has, setHas] = useState<boolean | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { api.has().then((h) => { if (alive.current) setHas(h); }).catch(() => { if (alive.current) setHas(false); }); }, [api]);

  const run = useCallback(async (fn: () => Promise<void>, next: boolean) => {
    setBusy(true); setError(false);
    try { await fn(); if (alive.current) { setHas(next); setValue(""); } }
    catch { if (alive.current) setError(true); }
    finally { if (alive.current) setBusy(false); }
  }, []);

  return <SecretFieldView labels={labels} has={has} value={value} busy={busy} error={error} disabled={disabled}
    onValue={setValue} onSave={() => { void run(() => api.set(value), true); }} onClear={() => { void run(() => api.clear(), false); }} />;
}

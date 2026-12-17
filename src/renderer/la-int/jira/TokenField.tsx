import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../design";
import type { SecretApi } from "./api";

export type TokenStatus = "unknown" | "saved" | "none";
export interface TokenFieldLabels {
  label: string; description: string; placeholder: string; save: string; clear: string;
  saved: string; none: string; checking: string; error: string | null;
}
export interface TokenFieldProps {
  labels: TokenFieldLabels;
  status: TokenStatus;
  disabled?: boolean;
  busy?: boolean;
  /** Trả true khi lưu thành công (ô nhập được xóa sạch). */
  onSave(value: string): Promise<boolean>;
  onClear(): void;
}

/**
 * Ô nhập bí mật dùng chung cho Jira/Linear. Giá trị chỉ nằm trong state cục bộ tới khi lưu rồi bị xóa; KHÔNG bao giờ hiện lại giá trị đã lưu,
 * chỉ hiện trạng thái "đã lưu / chưa có".
 */
export function TokenField({ labels, status, disabled, busy, onSave, onClear }: TokenFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const statusText = status === "unknown" ? labels.checking : status === "saved" ? labels.saved : labels.none;
  return (
    <div className="lij-token">
      <label className="lij-label" htmlFor={id}>{labels.label}</label>
      <span className="lij-note">{labels.description}</span>
      <div className="lij-token-row">
        <input id={id} aria-label={labels.label} className="lij-input" type="password" autoComplete="off" spellCheck={false} value={draft} placeholder={labels.placeholder} disabled={disabled}
          onChange={(e) => setDraft(e.target.value)} />
        <Button variant="primary" size="sm" loading={busy} disabled={disabled || draft.trim() === ""}
          onClick={() => { const v = draft.trim(); if (v) void onSave(v).then((ok) => { if (ok) setDraft(""); }); }}>{labels.save}</Button>
        <Button variant="secondary" size="sm" disabled={disabled || busy || status !== "saved"} onClick={onClear}>{labels.clear}</Button>
      </div>
      <span className="lij-status" role="status">{statusText}</span>
      {labels.error && <span className="lij-err" role="alert">{labels.error}</span>}
    </div>
  );
}

/** Trạng thái + thao tác bí mật cho một connector. Hook ở wrapper (View thuần để test được bằng renderToStaticMarkup). */
export function useSecret(api: SecretApi) {
  const [status, setStatus] = useState<TokenStatus>("unknown");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"save" | "clear" | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    api.has().then((h) => { if (alive.current) setStatus(h ? "saved" : "none"); }).catch(() => { if (alive.current) setStatus("none"); });
    return () => { alive.current = false; };
  }, [api]);
  const save = async (value: string): Promise<boolean> => {
    setBusy(true); setError(null);
    try { await api.set(value); if (alive.current) setStatus("saved"); return true; }
    catch { if (alive.current) setError("save"); return false; }
    finally { if (alive.current) setBusy(false); }
  };
  const clear = (): void => {
    setBusy(true); setError(null);
    api.clear().then(() => { if (alive.current) setStatus("none"); }).catch(() => { if (alive.current) setError("clear"); }).finally(() => { if (alive.current) setBusy(false); });
  };
  return { status, busy, error, save, clear };
}

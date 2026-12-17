import { useEffect, useRef, useState } from "react";
import { Button } from "../design";
import type { QuickApi } from "./api";
import { useTq, type Tq } from "./i18n";

export interface UnitViewProps {
  t: Tq;
  query: string;
  busy: boolean;
  /** Kết quả (đã định dạng) hoặc lỗi. */
  result: { ok: boolean; text: string } | null;
  onQuery(v: string): void;
  onSubmit(): void;
}

export function UnitConverterView({ t, query, busy, result, onQuery, onSubmit }: UnitViewProps) {
  return (
    <form className="qkt-units" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <label className="qkt-label" htmlFor="qkt-unit-input">{t("unitLabel")}</label>
      <div className="qkt-add-row">
        <input id="qkt-unit-input" className="qkt-input" value={query} placeholder={t("unitPlaceholder")} autoComplete="off" spellCheck={false} maxLength={500}
          aria-invalid={result && !result.ok ? true : undefined} aria-describedby="qkt-unit-out" onChange={(e) => onQuery(e.target.value)} />
        <Button type="submit" size="sm" icon="tools" loading={busy} disabled={!query.trim()}>{busy ? t("unitBusy") : t("unitGo")}</Button>
      </div>
      <p id="qkt-unit-out" className={`qkt-result${result && !result.ok ? " qkt-warn" : ""}`} role="status" aria-live="polite">{result ? result.text : ""}</p>
    </form>
  );
}

/** Phần TÍNH do main (QuickDeps.convert, nối với bộ đổi đơn vị của Launcher); ở đây chỉ nhập và hiển thị. Chỉ chạy khi bấm Đổi/Enter. */
export function UnitConverter({ api }: { api: QuickApi }) {
  const { t } = useTq();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UnitViewProps["result"]>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const submit = async () => {
    const q = query.trim();
    if (!q || busy) return;
    setBusy(true);
    try {
      const r = await api.convert(q);
      if (alive.current) setResult(r.ok && r.text ? { ok: true, text: r.text } : { ok: false, text: t("unitFailed", { reason: r.error ?? t("errGeneric") }) });
    } catch { if (alive.current) setResult({ ok: false, text: t("unitFailed", { reason: t("errGeneric") }) }); }
    finally { if (alive.current) setBusy(false); }
  };
  return <UnitConverterView t={t} query={query} busy={busy} result={result} onQuery={(v) => { setQuery(v); setResult(null); }} onSubmit={() => void submit()} />;
}
export default UnitConverter;

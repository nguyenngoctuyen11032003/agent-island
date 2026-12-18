import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_LA_SETTINGS, LA_DEFAULT_PORT, LA_HOST, type LaSettings, type LaStatus } from "../../core/m9-types";
import { Banner, Button, Section, SettingRow, Toggle } from "../design";
import { Icon } from "../icons";
import { createLaBridge, type LaBridge } from "./bridge";
import { langOf, makeTl, type Tl } from "./i18n";
import { parsePort } from "./model";
import { isRealKey } from "../i18n/ime";

export type StatusState = { kind: "loading" } | { kind: "unknown" } | { kind: "ok"; status: LaStatus };

export interface LiveSettingsViewProps {
  t: Tl;
  settings: LaSettings;
  status: StatusState;
  portDraft: string;
  portError: boolean;
  portNotice: string;
  onEnabled(v: boolean): void;
  onProtocol(v: boolean): void;
  onPortDraft(v: string): void;
  onPortCommit(): void;
  onRefresh(): void;
}

/** Dòng trạng thái: icon + chữ (không chỉ màu). */
export function statusLine(t: Tl, settings: LaSettings, s: StatusState): { icon: string; text: string; tone: "ok" | "bad" | "idle" } {
  if (s.kind === "loading") return { icon: "history", text: t("s_statusLoading"), tone: "idle" };
  if (s.kind === "unknown") return { icon: "warn", text: settings.enabled ? t("s_statusUnknown") : t("s_statusOff"), tone: settings.enabled ? "bad" : "idle" };
  const st = s.status;
  if (!st.enabled && !settings.enabled) return { icon: "stop", text: t("s_statusOff"), tone: "idle" };
  if (st.error) return { icon: "warn", text: t("s_statusError", { error: st.error }), tone: "bad" };
  if (st.listening) return { icon: "check", text: `${t("s_statusListening", { port: st.port ?? settings.port })}. ${t("s_statusCounts", { a: st.activityCount, p: st.pluginCount })}`, tone: "ok" };
  return { icon: "warn", text: t("s_statusNotListening"), tone: "bad" };
}

export function LiveSettingsView({ t, settings, status, portDraft, portError, portNotice, onEnabled, onProtocol, onPortDraft, onPortCommit, onRefresh }: LiveSettingsViewProps) {
  const line = statusLine(t, settings, status);
  return (
    <div className="lva-settings">
      <h3 className="lva-s-title">{t("s_title")}</h3>
      <p className="lva-note">{t("s_intro")}</p>
      <Banner tone="info">{t("s_localOnly")}</Banner>

      <Section title={t("s_gate")}>
        <SettingRow label={t("s_enable")} description={t("s_enableDesc")}
          control={<Toggle checked={settings.enabled} label={t("s_enable")} onChange={onEnabled} />} />
        <SettingRow label={t("s_port")} description={t("s_portDesc", { def: LA_DEFAULT_PORT })} controlId="lva-port"
          control={
            <span className="lva-port">
              <span className="lva-host" aria-hidden="true">{LA_HOST}:</span>
              <input id="lva-port" className="lva-input lva-input-port" aria-label={t("s_port")} inputMode="numeric" autoComplete="off" spellCheck={false} maxLength={5} value={portDraft}
                aria-invalid={portError || undefined} aria-describedby="lva-port-msg"
                onChange={(e) => onPortDraft(e.target.value)} onBlur={onPortCommit} onKeyDown={(e) => { if (isRealKey(e)) onPortCommit(); }} />
            </span>
          } />
        <p id="lva-port-msg" className={`lva-note${portError ? " lva-bad" : ""}`} role="status" aria-live="polite">{portError ? t("s_portBad") : portNotice}</p>
        <SettingRow label={t("s_protocol")} description={t("s_protocolDesc")}
          control={<Toggle checked={settings.protocol} label={t("s_protocol")} onChange={onProtocol} />} />
      </Section>

      <Section title={t("s_status")} actions={<Button size="sm" variant="ghost" icon="history" onClick={onRefresh}>{t("s_statusRefresh")}</Button>}>
        <p className={`lva-status lva-status-${line.tone}`} role="status" aria-live="polite"><Icon name={line.icon} size={14} /><span>{line.text}</span></p>
      </Section>
    </div>
  );
}

export interface LiveSettingsProps {
  vi: boolean;
  /** settings.features.la (đã gộp mặc định). */
  settings: LaSettings;
  /** Lưu: setFeature("la", next). Luôn nhận bản đầy đủ. */
  onSettings(next: LaSettings): void;
  /** Tiêm cầu IPC (mặc định window.island.la). */
  bridge?: LaBridge;
}

/** Cài đặt › Live Activity: bật cổng (mặc định tắt, chỉ 127.0.0.1), cổng, đăng ký island://, trạng thái nghe/lỗi (la:status). */
export function LiveSettings({ vi, settings, onSettings, bridge }: LiveSettingsProps) {
  const t = useMemo(() => makeTl(langOf(vi)), [vi]);
  const b = useMemo(() => bridge ?? createLaBridge(), [bridge]);
  const base = settings ?? DEFAULT_LA_SETTINGS;
  const [status, setStatus] = useState<StatusState>({ kind: "loading" });
  const [portDraft, setPortDraft] = useState(String(base.port));
  const [portError, setPortError] = useState(false);
  const [portNotice, setPortNotice] = useState("");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setPortDraft(String(base.port)); setPortError(false); }, [base.port]);

  const load = useCallback(() => {
    setStatus((s) => (s.kind === "ok" ? s : { kind: "loading" }));
    void b.status().then((r) => { if (alive.current) setStatus(r.ok ? { kind: "ok", status: r.value } : { kind: "unknown" }); });
  }, [b]);
  // Đọc lúc mở, và một lần (không phải poll) sau mỗi lần đổi bật/cổng để main kịp áp dụng.
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const h = setTimeout(load, 500); return () => clearTimeout(h); }, [base.enabled, base.port, load]);

  const commitPort = () => {
    const n = parsePort(portDraft);
    if (n === null) { setPortError(true); setPortNotice(""); return; }
    setPortError(false);
    if (n !== base.port) { onSettings({ ...base, port: n }); setPortNotice(t("s_portSaved", { port: n })); }
  };
  return (
    <LiveSettingsView t={t} settings={base} status={status} portDraft={portDraft} portError={portError} portNotice={portNotice}
      onEnabled={(v) => onSettings({ ...base, enabled: v })} onProtocol={(v) => onSettings({ ...base, protocol: v })}
      onPortDraft={(v) => { setPortDraft(v); setPortError(false); setPortNotice(""); }} onPortCommit={commitPort} onRefresh={load} />
  );
}
export default LiveSettings;

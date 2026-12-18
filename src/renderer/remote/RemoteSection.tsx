import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { RemoteEnv, RemoteKind } from "../../core/agent-types";
import { MAX_REMOTE_ENVS } from "../../core/agent-types";
import type { ListenerStatus, RemoteStatus, WslNetworking } from "../../core/remote-env";
import { EmptyState, ErrorState, Skeleton } from "../design";
import type { Lang } from "../i18n";
import { ConfirmButton, Group, Row, Toggle } from "../settings-ui";
import { remoteClient, type RemoteClient } from "./client";
import { makeTr, type Tr } from "./i18n";
import { createRemoteStore, lastSeenKey, type CreatedSecret, type RemoteUiState } from "./store";
import "./remote.css";
import { setVisibleInterval } from "../visible-interval";

export interface RemoteSettingsValue { enabled: boolean; wslMode: "auto" | "mirrored" | "nat" }

const KINDS: RemoteKind[] = ["wsl", "ssh", "container"];
const KIND_KEY = { wsl: "kind_wsl", ssh: "kind_ssh", container: "kind_container" } as const;
const MODE_NAME = { nat: "modeName_nat", mirrored: "modeName_mirrored", bridged: "modeName_bridged", consomme: "modeName_consomme", none: "modeName_none" } as const;

export function listenerText(t: Tr, l: ListenerStatus): string {
  if (l.state === "listening") return t("listenerListening", { addr: l.address ?? "", port: l.port ?? 0, iface: l.iface ?? "" });
  if (l.state === "unavailable") return l.reason === "no-address" ? t("listenerNoAddr") : t("listenerError", { error: l.error ?? "?" });
  if (l.reason === "not-needed") return t("listenerOff_notNeeded");
  if (l.reason === "unsupported-mode") return t("listenerOff_unsupported");
  return t("listenerOff_disabled");
}

export function createErrorText(t: Tr, code: string): string {
  if (code === "limit") return t("limitReached", { n: MAX_REMOTE_ENVS });
  if (code === "kind") return t("errKind");
  if (code === "wsl-unsupported") return t("errWslUnsupported");
  return t("errGeneric");
}

function CopyBtn({ text, label, onCopy, t }: { text: string; label: string; onCopy(text: string): Promise<boolean>; t: Tr }) {
  const [st, setSt] = useState<"idle" | "ok" | "fail">("idle");
  return (
    <>
      <button type="button" className="rmt-b" aria-label={label} onClick={() => { void onCopy(text).then((ok) => setSt(ok ? "ok" : "fail"), () => setSt("fail")); }}>{st === "ok" ? t("copied") : t("copy")}</button>
      <span className="rmt-sr" role="status" aria-live="polite">{st === "ok" ? t("copied") : st === "fail" ? t("copyFail") : ""}</span>
      {st === "fail" && <span className="rmt-err" aria-hidden="true">{t("copyFail")}</span>}
    </>
  );
}

/** Khung hiện bí mật MỘT lần. Không đóng bằng Esc/bấm ngoài để tránh lỡ tay mất token. */
export function SecretPanel({ lang, secret, onCopy, onClose }: { lang: Lang; secret: CreatedSecret; onCopy(text: string): Promise<boolean>; onClose(): void }) {
  const t = useMemo(() => makeTr(lang), [lang]);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <section ref={ref} tabIndex={-1} className="rmt-secret" role="region" aria-labelledby="rmt-secret-h">
      <h4 id="rmt-secret-h">{t("onceTitle")}</h4>
      <p className="rmt-warn">{t("onceWarn", { name: secret.env.label })}</p>
      {secret.sshCommand && (
        <div className="rmt-field">
          <label htmlFor="rmt-ssh">{t("sshLabel")}</label>
          <input id="rmt-ssh" className="rmt-mono" readOnly value={secret.sshCommand} onFocus={(e) => e.currentTarget.select()} />
          <CopyBtn text={secret.sshCommand} label={`${t("copy")}: ${t("sshLabel")}`} onCopy={onCopy} t={t} />
        </div>
      )}
      <div className="rmt-field">
        <label htmlFor="rmt-script">{t("scriptLabel")}</label>
        <textarea id="rmt-script" className="rmt-pre" readOnly rows={10} value={secret.script} spellCheck={false} onFocus={(e) => e.currentTarget.select()} />
        <CopyBtn text={secret.script} label={`${t("copy")}: ${t("scriptLabel")}`} onCopy={onCopy} t={t} />
      </div>
      <div className="rmt-field">
        <label htmlFor="rmt-token">{t("tokenLabel")}</label>
        <input id="rmt-token" className="rmt-mono" readOnly value={secret.token} spellCheck={false} onFocus={(e) => e.currentTarget.select()} />
        <CopyBtn text={secret.token} label={`${t("copy")}: ${t("tokenLabel")}`} onCopy={onCopy} t={t} />
      </div>
      {secret.firewallCommand && (
        <div className="rmt-field">
          <label htmlFor="rmt-fw-created">{t("firewallTitle")}</label>
          <p className="rmt-hint">{t("firewallHint")}</p>
          <input id="rmt-fw-created" className="rmt-mono" readOnly value={secret.firewallCommand} onFocus={(e) => e.currentTarget.select()} />
          <CopyBtn text={secret.firewallCommand} label={`${t("copy")}: ${t("firewallTitle")}`} onCopy={onCopy} t={t} />
        </div>
      )}
      <p className="rmt-hint">{t("scriptNote")}</p>
      <button type="button" className="rmt-b rmt-b-ok" onClick={onClose}>{t("savedClose")}</button>
    </section>
  );
}

function EnvRow({ env, t, now, onRevoke }: { env: RemoteEnv; t: Tr; now: number; onRevoke(id: string): unknown }) {
  const seen = lastSeenKey(env.lastSeenAt, now);
  return (
    <li className={`rmt-env${env.revoked ? " rmt-env-off" : ""}`}>
      <span className="rmt-env-main">
        <b className="rmt-env-name">{env.label}</b>
        <span className="rmt-tag">{t(KIND_KEY[env.kind])}</span>
        {env.revoked && <span className="rmt-tag rmt-tag-off">{t("revokedTag")}</span>}
      </span>
      <span className="rmt-env-seen">{t(seen.key, seen.n !== undefined ? { n: seen.n } : undefined)}</span>
      {!env.revoked && <ConfirmButton className="rmt-b rmt-b-danger" label={t("revoke")} confirm={t("revokeConfirm")} onConfirm={() => onRevoke(env.id)} />}
    </li>
  );
}

function NewEnv({ t, busy, error, onCreate }: { t: Tr; busy: boolean; error: string | null; onCreate(kind: RemoteKind, label: string): unknown }) {
  const [kind, setKind] = useState<RemoteKind>("wsl");
  const [label, setLabel] = useState("");
  return (
    <form className="rmt-new" onSubmit={(e) => { e.preventDefault(); if (!busy) void onCreate(kind, label); }}>
      <div className="rmt-new-row">
        <label className="rmt-lab">{t("newKind")}
          <select value={kind} onChange={(e) => setKind(e.target.value as RemoteKind)}>
            {KINDS.map((k) => <option key={k} value={k}>{t(KIND_KEY[k])}</option>)}
          </select>
        </label>
        <label className="rmt-lab rmt-grow">{t("newLabel")}
          <input value={label} maxLength={40} placeholder={t("newLabelPh")} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <button type="submit" className="rmt-b rmt-b-ok" disabled={busy} aria-busy={busy || undefined}>{busy ? t("newCreating") : t("newCreate")}</button>
      </div>
      {error && <p className="rmt-err" role="alert">{createErrorText(t, error)}</p>}
    </form>
  );
}

export interface RemoteSectionViewProps {
  lang: Lang;
  settings: RemoteSettingsValue;
  onSettings(patch: Partial<RemoteSettingsValue>): void;
  ui: RemoteUiState;
  now: number;
  onRefresh(): void;
  onCreate(kind: RemoteKind, label: string): unknown;
  onRevoke(id: string): unknown;
  onDismissCreated(): void;
  onCopy(text: string): Promise<boolean>;
}

function WslInfo({ t, st }: { t: Tr; st: RemoteStatus }) {
  const name = t(MODE_NAME[st.wsl.detected as WslNetworking] ?? "modeName_nat");
  return (
    <>
      <p className="rmt-hint">{st.wsl.configFound ? t("detected", { mode: name }) : t("detectedNoFile")}</p>
      {st.wsl.mode === "unsupported" && <p className="rmt-err" role="alert">{t("modeUnsupported")}</p>}
      {st.wsl.mismatch && <p className="rmt-warn">{t("modeMismatch", { mode: name })}</p>}
    </>
  );
}

/** Phần giao diện thuần (test bằng react-dom/server). Bốn Group chuẩn của trang Cài đặt: bật/chế độ, trình nghe, danh sách, thêm mới. */
export function RemoteSectionView(p: RemoteSectionViewProps) {
  const t = useMemo(() => makeTr(p.lang), [p.lang]);
  const { ui } = p;
  return (
    <div className="rmt-root" aria-labelledby="rmt-title" role="group">
      <Group title={t("title")}>
        <Row title={t("enable")} desc={t("enableD")}>
          <Toggle on={p.settings.enabled} onChange={(v) => p.onSettings({ enabled: v })} label={t("enable")} />
        </Row>
        <Row title={t("wslMode")} desc={t("wslModeD")}>
          <select aria-label={t("wslMode")} value={p.settings.wslMode} onChange={(e) => p.onSettings({ wslMode: e.target.value as RemoteSettingsValue["wslMode"] })}>
            <option value="auto">{t("modeAuto")}</option>
            <option value="mirrored">{t("modeMirrored")}</option>
            <option value="nat">{t("modeNat")}</option>
          </select>
        </Row>
        <div className="rmt-body">
          <p className="rmt-hint" id="rmt-title">{t("intro")}</p>
          {ui.load === "loading" && <div className="rmt-state"><Skeleton rows={3} label={t("loading")} /></div>}
          {ui.load === "error" && <div className="rmt-state"><ErrorState title={t("loadError")} fix={t("loadErrorFix")} retryLabel={t("retry")} onRetry={p.onRefresh} /></div>}
          {ui.status && <WslInfo t={t} st={ui.status} />}
        </div>
      </Group>
      {ui.status && (
        <Group title={t("listenerTitle")}>
          <div className="rmt-body">
            <p className="rmt-hint" role="status">{listenerText(t, ui.status.listener)}</p>
            {ui.status.firewallCommand && ui.status.listener.state === "listening" && (
              <div className="rmt-field">
                <label htmlFor="rmt-fw">{t("firewallTitle")}</label>
                <p className="rmt-hint">{t("firewallHint")}</p>
                <input id="rmt-fw" className="rmt-mono" readOnly value={ui.status.firewallCommand} onFocus={(e) => e.currentTarget.select()} />
              </div>
            )}
          </div>
        </Group>
      )}
      <Group title={t("envsTitle")}>
        <div className="rmt-body">
          {ui.created && <SecretPanel lang={p.lang} secret={ui.created} onCopy={p.onCopy} onClose={p.onDismissCreated} />}
          {ui.envs.length === 0 ? <div className="rmt-state"><EmptyState icon="link" title={t("envsEmpty")} hint={t("envsEmptyHint")} /></div> : (
            <ul className="rmt-list" aria-label={t("envsTitle")}>
              {ui.envs.map((e) => <EnvRow key={e.id} env={e} t={t} now={p.now} onRevoke={p.onRevoke} />)}
            </ul>
          )}
          <p className="rmt-hint">{t("privacyNote")}</p>
        </div>
      </Group>
      <Group title={t("newTitle")}>
        <div className="rmt-body"><NewEnv t={t} busy={ui.busy} error={ui.createError} onCreate={p.onCreate} /></div>
      </Group>
    </div>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    const nav = (globalThis as unknown as { navigator?: { clipboard?: { writeText(s: string): Promise<void> } } }).navigator;
    if (!nav?.clipboard) return false;
    await nav.clipboard.writeText(text);
    return true;
  } catch { return false; }
}

/** Phần có trạng thái: nối client IPC. `settings`/`save` do trang Cài đặt › Agent cấp (settings.features.agents.remote). */
export function RemoteSection({ lang, settings, save, client = remoteClient }: { lang: Lang; settings: RemoteSettingsValue; save(patch: Partial<RemoteSettingsValue>): void; client?: RemoteClient }) {
  const store = useMemo(() => createRemoteStore(client), [client]);
  const ui = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // Cài đặt đổi: main đồng bộ listener (async) nên làm mới sau một nhịp; làm mới định kỳ để "thấy lần cuối" và địa chỉ vEthernet không cũ.
    void store.refresh();
    const first = setTimeout(() => { void store.refresh(); }, 800);
    const stop = setVisibleInterval(() => { setNow(Date.now()); void store.refresh(); }, 30_000);
    return () => { clearTimeout(first); stop(); };
  }, [store, settings.enabled, settings.wslMode]);
  return (
    <RemoteSectionView
      lang={lang} settings={settings} onSettings={save} ui={ui} now={now}
      onRefresh={() => { void store.refresh(); }}
      onCreate={(k, l) => store.create(k, l)}
      onRevoke={(id) => store.revoke(id)}
      onDismissCreated={store.dismissCreated}
      onCopy={copyText}
    />
  );
}

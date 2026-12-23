import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { PairingLogEntry, PairingSettings, PhoneDevice } from "../../core/m7-types";
import { Button, Card, Chip, EmptyState, ErrorState, IconButton, Skeleton, Toggle } from "../design";
import type { Lang } from "../i18n";
import { Icon } from "../icons";
import { acceptConfirm, Group, Row } from "../settings-ui";
import { makeTr, trMaybe, type PhoneKey, type Tr } from "./i18n";
import {
  DEVICE_NAME_MAX, LOG_GROUPS, deriveView, describeLog, filterLog, fingerprintRows, formatClock, formatCode, formatCountdown, formatWhen, fullFingerprint, ifaceKind,
  keepDaysOptions, relativeTime, shortFingerprint, spokenCode, withinKeepDays, type CountdownBucket, type LogGroup, type NameError, type PhoneViewModel,
} from "./model";
import { qrForUrl } from "./qr";
import type { ErrorCode, Notice, PhoneUiState } from "./store";
import "../design/tokens.css";
import "../design/components.css";
import "./phone.css";

const LOG_PAGE = 20;
const ERROR_KEY: Record<ErrorCode, PhoneKey> = {
  start: "errStart", cancel: "errCancel", rename: "errRename", revoke: "errRevoke", revokeAll: "errRevokeAll", revokeSave: "errRevokeSave", iface: "errIface", logClear: "errLogClear", settings: "errSettings", refresh: "errRefresh",
};
const BUCKET_KEY: Record<CountdownBucket, PhoneKey | null> = { gt1m: null, lt1m: "liveLt1m", lt30s: "liveLt30s", lt10s: "liveLt10s", expired: "liveExpired" };
const NOTICE_KEY: Record<Notice["kind"], PhoneKey> = { paired: "livePaired", renamed: "liveRenamed", revoked: "liveRevoked", revokedAll: "liveRevokedAll", cancelled: "liveCancelled", logCleared: "liveLogCleared" };

/** Văn bản cho vùng aria-live. Chuỗi CHỈ đổi ở các mốc (tạo mã, dưới 1 phút, 30 s, 10 s, hết hạn) nên trình đọc không đọc từng giây. */
export function liveText(t: Tr, vm: PhoneViewModel): string {
  const p = vm.pair;
  if (p.state === "active") { const k = BUCKET_KEY[p.bucket]; return k ? t(k) : t("liveCode", { digits: spokenCode(p.code) }); }
  if (p.state === "expired") return t("liveExpired");
  return "";
}
export const noticeText = (t: Tr, n: Notice | null): string => (n ? t(NOTICE_KEY[n.kind], { name: n.name ?? t("unnamed") }) : "");

/** Nút hai bước cho hành động khó hoàn tác: bấm lần đầu đổi nhãn, bấm lần hai mới chạy; tự trở lại sau 4 s hoặc khi mất focus. */
export function ConfirmButton({ label, confirm, ariaLabel, onConfirm, disabled, loading, size = "sm" }: { label: string; confirm: string; ariaLabel?: string; onConfirm(): void; disabled?: boolean; loading?: boolean; size?: "sm" | "md" }) {
  const [arm, setArm] = useState(false);
  const armedAt = useRef(0);
  useEffect(() => { if (!arm) return; const id = setTimeout(() => setArm(false), 4000); return () => clearTimeout(id); }, [arm]);
  return (
    <Button variant="danger" size={size} disabled={disabled} loading={loading} className={arm ? "phs-armed" : undefined} aria-label={arm ? confirm : ariaLabel}
      onClick={(e?: { detail?: number }) => { if (!arm) { armedAt.current = Date.now(); setArm(true); return; } if (!acceptConfirm(armedAt.current, Date.now(), e?.detail)) return; setArm(false); onConfirm(); }} onBlur={() => setArm(false)}>
      {arm ? confirm : label}
    </Button>
  );
}

function CopyButton({ text, t, onCopy }: { text: string; t: Tr; onCopy(text: string): Promise<boolean> }) {
  const [st, setSt] = useState<"idle" | "ok" | "fail">("idle");
  useEffect(() => { if (st === "idle") return; const id = setTimeout(() => setSt("idle"), 3000); return () => clearTimeout(id); }, [st]);
  return (
    <>
      <Button variant="secondary" size="sm" icon={st === "ok" ? "tick" : "clip"} aria-label={t("codeCopyAria")} onClick={() => { void onCopy(text).then((ok) => setSt(ok ? "ok" : "fail"), () => setSt("fail")); }}>
        {st === "ok" ? t("codeCopied") : t("codeCopy")}
      </Button>
      <span className="ai-sr" role="status" aria-live="polite">{st === "ok" ? t("codeCopied") : st === "fail" ? t("codeCopyFail") : ""}</span>
      {st === "fail" && <span className="phs-bad" aria-hidden="true">{t("codeCopyFail")}</span>}
    </>
  );
}

/** Mã QR: một <path> SVG. Mô-đun tối = currentColor; nền do CSS (luôn tối-trên-sáng để máy quét đọc được). */
export function QrCode({ url, label }: { url: string; label: string }) {
  const shape = useMemo(() => qrForUrl(url), [url]);
  if (!shape) return null;
  return (
    <span className="phs-qr">
      <svg viewBox={shape.viewBox} role="img" aria-label={label} shapeRendering="crispEdges" focusable="false"><path d={shape.d} fill="currentColor" /></svg>
    </span>
  );
}

function PairPanel({ vm, t, busy, onStart, onCancel, onCopy }: { vm: PhoneViewModel; t: Tr; busy: string | null; onStart(): void; onCancel(): void; onCopy(text: string): Promise<boolean> }) {
  const p = vm.pair;
  if (p.state === "blocked" && p.block) {
    return (
      <div className="phs-pair-idle">
        <p className="phs-hint">{t(`pairBlock_${p.block.replace("-", "_")}` as PhoneKey)}</p>
        <Button variant="primary" icon="plus" disabled>{t("pairBtn")}</Button>
      </div>
    );
  }
  if (p.state === "idle" || p.state === "locked") {
    return (
      <div className="phs-pair-idle">
        {p.state === "locked" && <p className="phs-warn" role="alert"><Icon name="warn" size={14} /> {t("pairLocked", { time: formatClock(p.lockedUntil ?? 0) })}</p>}
        <Button variant="primary" icon="plus" disabled={p.state === "locked"} loading={busy === "start"} onClick={onStart}>{t("pairBtn")}</Button>
      </div>
    );
  }
  if (p.state === "expired") {
    return (
      <div className="phs-pair-idle">
        <p className="phs-warn" role="status"><Icon name="warn" size={14} /> {t("expired")}</p>
        <div className="phs-actions">
          <Button variant="primary" icon="plus" loading={busy === "start"} onClick={onStart}>{t("pairAgain")}</Button>
          <Button variant="ghost" loading={busy === "cancel"} onClick={onCancel}>{t("pairCancel")}</Button>
        </div>
      </div>
    );
  }
  const rows = fingerprintRows(p.certFingerprint);
  return (
    <section className="phs-pair" aria-label={t("pairTitle")}>
      <div className="phs-codebox">
        <span className="phs-label" id="phs-code-l">{t("codeLabel")}</span>
        <div className="phs-code ai-num" role="img" aria-label={t("codeAria", { digits: spokenCode(p.code) })}>{formatCode(p.code)}</div>
        <div className="phs-actions"><CopyButton text={p.code ?? ""} t={t} onCopy={onCopy} /></div>
        <p className="phs-count ai-num" aria-hidden="true">{t("countdown", { time: formatCountdown(p.remainingMs) })}</p>
        <div className="phs-bar" aria-hidden="true"><i style={{ transform: `scaleX(${p.fraction})` }} /></div>
        <p className="phs-hint">{t("codeHint")}</p>
      </div>
      <div className="phs-verify">
        {p.httpsUrl ? <QrCode url={p.httpsUrl} label={t("qrLabel", { url: p.httpsUrl })} /> : null}
        {p.httpsUrl && !qrForUrl(p.httpsUrl) && <p className="phs-hint">{t("qrNone")}</p>}
        <p className="phs-hint">{t("qrHint")}</p>
        {p.httpsUrl && <p className="phs-field"><span className="phs-label">{t("urlLabel")}</span><code className="phs-mono">{p.httpsUrl}</code></p>}
        <div className="phs-field">
          <span className="phs-label">{t("fpLabel")}</span>
          {rows.length > 0 ? (
            <div className="phs-fp" role="group" aria-label={`${t("fpLabel")}: ${fullFingerprint(p.certFingerprint)}`}>
              {rows.map((r, i) => <span key={i} className="phs-fp-row phs-mono" aria-hidden="true">{r.map((g, j) => <span key={j} className="phs-fp-g">{g}</span>)}</span>)}
            </div>
          ) : <p className="phs-warn"><Icon name="warn" size={14} /> {t("fpMissing")}</p>}
          <p className="phs-hint">{t("fpHint")}</p>
        </div>
      </div>
      <div className="phs-actions phs-full"><Button variant="secondary" loading={busy === "cancel"} onClick={onCancel}>{t("pairCancel")}</Button></div>
    </section>
  );
}

function DeviceRow({ d, t, lang, now, busy, onRename, onRevoke }: {
  d: PhoneDevice; t: Tr; lang: Lang; now: number; busy: string | null;
  onRename(id: string, name: string): Promise<{ ok: true } | { ok: false; reason: NameError | "failed" }>; onRevoke(id: string): void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(d.name);
  const [err, setErr] = useState<NameError | "failed" | null>(null);
  const renameBtn = useRef<HTMLButtonElement>(null);
  const was = useRef(false);
  useEffect(() => { if (was.current && !editing) renameBtn.current?.focus(); was.current = editing; }, [editing]);
  const seen = relativeTime(d.lastSeenAt, now);
  const seenText = seen.key === "never" ? t("devNever") : t(seen.key, { n: seen.n ?? 0 });
  const fp = shortFingerprint(d.keyFingerprint);
  const commit = async () => {
    const r = await onRename(d.id, draft);
    if (r.ok) { setEditing(false); setErr(null); } else setErr(r.reason);
  };
  const cancel = () => { setEditing(false); setErr(null); setDraft(d.name); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); cancel(); } };
  return (
    <li className="phs-dev">
      <div className="phs-dev-main">
        {editing ? (
          <form className="phs-edit" onSubmit={(e) => { e.preventDefault(); void commit(); }} onKeyDown={key}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) cancel(); }}>
            <label className="ai-sr" htmlFor={`phs-n-${d.id}`}>{t("renameField")}</label>
            <input id={`phs-n-${d.id}`} className="phs-input" value={draft} maxLength={DEVICE_NAME_MAX * 2} autoFocus spellCheck={false} aria-invalid={err ? true : undefined}
              aria-describedby={err ? `phs-ne-${d.id}` : undefined} onChange={(e) => { setDraft(e.target.value); setErr(null); }} />
            <IconButton icon="tick" label={t("renameSave")} tone="accent" type="submit" loading={busy === `rename:${d.id}`} />
            <IconButton icon="x" label={t("renameCancel")} onClick={cancel} />
            {err && <p className="phs-bad" id={`phs-ne-${d.id}`} role="alert">{t(`nameErr_${err}` as PhoneKey, { n: DEVICE_NAME_MAX })}</p>}
          </form>
        ) : (
          <>
            <b className="phs-dev-name">{d.name}</b>
            <IconButton ref={renameBtn} icon="compose" label={t("renameAria", { name: d.name })} onClick={() => { setDraft(d.name); setEditing(true); }} />
          </>
        )}
      </div>
      <p className="phs-meta">
        <span>{t("devPaired", { time: formatWhen(d.pairedAt, lang) })}</span>
        <span>{t("devSeen", { when: seenText })}</span>
        {fp && <span className="phs-mono" title={t("devKeyTitle", { fp: fullFingerprint(d.keyFingerprint) })}>{t("devKey", { fp })}</span>}
      </p>
      <div className="phs-dev-act">
        <ConfirmButton label={t("revoke")} confirm={t("revokeConfirm")} ariaLabel={t("revokeAria", { name: d.name })} loading={busy === `revoke:${d.id}`} onConfirm={() => onRevoke(d.id)} />
      </div>
    </li>
  );
}

function LogList({ entries, t, lang, now, keepDays }: { entries: readonly PairingLogEntry[]; t: Tr; lang: Lang; now: number; keepDays: number }) {
  const [group, setGroup] = useState<LogGroup>("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(LOG_PAGE);
  const rows = useMemo(() => filterLog(withinKeepDays(entries, keepDays, now), { group, query }), [entries, keepDays, now, group, query]);
  const shown = rows.slice(0, limit);
  return (
    <>
      <div className="phs-filters">
        <select className="phs-select" aria-label={t("logFilter")} value={group} onChange={(e) => { setGroup(e.target.value as LogGroup); setLimit(LOG_PAGE); }}>
          {LOG_GROUPS.map((g) => <option key={g} value={g}>{t(`logF_${g}` as PhoneKey)}</option>)}
        </select>
        <input className="phs-input phs-grow" type="search" aria-label={t("logSearch")} placeholder={t("logSearch")} value={query} maxLength={60} onChange={(e) => { setQuery(e.target.value); setLimit(LOG_PAGE); }} />
      </div>
      {rows.length === 0 ? (
        <p className="phs-hint" role="status">{entries.length === 0 ? t("logEmpty") : t("logEmptyFiltered")}</p>
      ) : (
        <ul className="phs-log" aria-label={t("logTitle")}>
          {shown.map((e, i) => {
            const d = describeLog(e);
            const line = trMaybe(lang, d.key, { name: d.name || t("unnamed") }) ?? d.key;
            return (
              <li key={`${e.at}-${i}`} className={`phs-log-i phs-log-${e.kind}`}>
                <time className="phs-log-t ai-num" dateTime={new Date(e.at).toISOString()}>{formatWhen(e.at, lang)}</time>
                <span className="phs-log-x">
                  <span className="phs-log-l">{line}</span>
                  {(d.remote || d.detail) && <span className="phs-log-d">{[d.remote ? t("logFrom", { remote: d.remote }) : "", d.detail].filter(Boolean).join(" · ")}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > shown.length && <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + LOG_PAGE)}>{t("logMore", { n: rows.length - shown.length })}</Button>}
    </>
  );
}

export interface PhoneSectionViewProps {
  lang: Lang;
  ui: PhoneUiState;
  settings: PairingSettings;
  /** Tính năng "Allow / Deny trên island" đang bật (điều kiện để ghép). */
  permEnabled: boolean;
  now: number;
  onSettings(patch: Partial<PairingSettings>): void;
  onRefresh(): void;
  onStart(): void;
  onCancel(): void;
  onRename(id: string, name: string): Promise<{ ok: true } | { ok: false; reason: NameError | "failed" }>;
  onRevoke(id: string): void;
  onRevokeAll(): void;
  onSetIface(value: string): void;
  onLoadLog(): void;
  onClearLog(): void;
  onDismissError(): void;
  onCopy(text: string): Promise<boolean>;
}

/** Phần giao diện thuần (test bằng react-dom/server): mọi trạng thái đi qua props, trạng thái cục bộ chỉ cho ô sửa/xác nhận/lọc. */
export function PhoneSectionView(p: PhoneSectionViewProps) {
  const t = useMemo(() => makeTr(p.lang), [p.lang]);
  const { ui, settings } = p;
  const vm = useMemo(() => deriveView({ load: ui.load, status: ui.status, settings, ifaces: ui.ifaces, devices: ui.devices, permEnabled: p.permEnabled, now: p.now }), [ui.load, ui.status, settings, ui.ifaces, ui.devices, p.permEnabled, p.now]);
  const [armDanger, setArmDanger] = useState(false);
  const live = liveText(t, vm);
  const notice = noticeText(t, ui.notice);
  const ifaceKindText = vm.iface.kind === "wsl" ? t("netWsl") : vm.iface.kind === "virtual" ? t("netVirtual") : "";

  let body: ReactNode;
  if (vm.mode === "loading") body = <Skeleton rows={5} label={t("loading")} />;
  else if (vm.mode === "error") body = <ErrorState title={t("loadError")} fix={t("loadErrorFix")} retryLabel={t("retry")} onRetry={p.onRefresh} />;
  else body = (
    <>
      {ui.error && (
        <div className="phs-banner" role="alert">
          <Icon name="warn" size={16} /><span className="phs-banner-x">{t(ERROR_KEY[ui.error])}</span>
          <IconButton icon="x" label={t("dismiss")} onClick={p.onDismissError} />
        </div>
      )}
      {vm.tlsError && <ErrorState title={t("tlsTitle")} detail={t("tlsDetail")} fix={t("tlsFix")} retryLabel={t("retry")} onRetry={p.onRefresh} />}
      {vm.publicWarning && (
        <Card tone="warning" className="phs-public" role="alert">
          <span className="phs-public-h"><Icon name="warn" size={18} /><b>{t("publicTitle")}</b><Chip tone="warning">{t("publicTag")}</Chip></span>
          <p>{t("publicBody")}</p>
        </Card>
      )}
      {!vm.tlsError && (
        <Group title={t("netTitle")}>
          <Row title={t("netPick")} desc={t("netHint")}>
            <select className="phs-select" aria-label={t("netPick")} value={vm.iface.value} onChange={(e) => p.onSetIface(e.target.value)} disabled={ui.busy === "iface"}>
              <option value="">{t("netNone")}</option>
              {vm.iface.options.map((o) => (
                <option key={`${o.iface.name}-${o.value}`} value={o.value}>
                  {`${o.iface.name} (${o.value})${o.kind === "wsl" ? ` · ${t("netWsl")}` : o.kind === "virtual" ? ` · ${t("netVirtual")}` : ""}`}
                </option>
              ))}
            </select>
          </Row>
          <div className="phs-body">
            {vm.iface.kind && vm.iface.kind !== "real" && <p className="phs-warn" role="status"><Icon name="warn" size={14} /> {ifaceKindText}: {t("netVirtualWarn")}</p>}
            {vm.iface.missing && <p className="phs-warn" role="alert"><Icon name="warn" size={14} /> {t("netMissing", { name: settings.iface })}</p>}
            {vm.iface.noneAvailable && !ui.ifacesError && (
              <p className="phs-hint phs-inline">{t("netEmpty")} <IconButton icon="refresh" label={t("netRefresh")} onClick={p.onRefresh} /></p>
            )}
            {ui.ifacesError && <p className="phs-bad" role="alert">{t("netLoadError")} <Button variant="ghost" size="sm" onClick={p.onRefresh}>{t("retry")}</Button></p>}
            <p className="phs-hint" role="status">{vm.listen.listening ? t("listenOn", { url: vm.listen.url ?? "" }) : t("listenOff")}</p>
          </div>
        </Group>
      )}
      {!vm.tlsError && (
        <Group title={t("pairTitle")}>
          <div className="phs-body"><PairPanel vm={vm} t={t} busy={ui.busy} onStart={p.onStart} onCancel={p.onCancel} onCopy={p.onCopy} /></div>
        </Group>
      )}
      <Group title={t("devTitle")}>
        <div className="phs-body">
          {ui.devicesError && ui.devices.length === 0 ? (
            <ErrorState title={t("devLoadError")} retryLabel={t("retry")} onRetry={p.onRefresh} />
          ) : vm.devicesView === "empty" ? (
            <EmptyState icon="phone" title={t("devEmpty")} hint={vm.pair.state === "blocked" ? t("devEmptyHintOff") : t("devEmptyHint")} action={vm.pair.state === "idle" ? { label: t("pairBtn"), onClick: p.onStart } : undefined} />
          ) : (
            <>
              <ul className="phs-devs" aria-label={t("devTitle")}>
                {vm.devices.map((d) => <DeviceRow key={d.id} d={d} t={t} lang={p.lang} now={p.now} busy={ui.busy} onRename={p.onRename} onRevoke={p.onRevoke} />)}
              </ul>
              <p className="phs-hint">{t("revokeHint")}</p>
              {vm.devices.length > 1 && <div className="phs-actions"><ConfirmButton label={t("revokeAll")} confirm={t("revokeAllConfirm")} loading={ui.busy === "revokeAll"} onConfirm={p.onRevokeAll} /></div>}
            </>
          )}
        </div>
      </Group>
      <Group>
        <Row title={t("dangerTitle")} desc={t("dangerD")}>
          <Toggle checked={settings.allowDanger} label={t("dangerTitle")} onChange={(v) => { if (v) setArmDanger(true); else { setArmDanger(false); p.onSettings({ allowDanger: false }); } }} />
        </Row>
        {armDanger && !settings.allowDanger && (
          <div className="phs-body">
            <Card tone="warning" role="alertdialog" aria-label={t("dangerTitle")}>
              <p className="phs-warn"><Icon name="warn" size={14} /> {t("dangerWarn")}</p>
              <div className="phs-actions">
                <Button variant="danger" onClick={() => { setArmDanger(false); p.onSettings({ allowDanger: true }); }}>{t("dangerOn")}</Button>
                <Button variant="secondary" data-autofocus onClick={() => setArmDanger(false)}>{t("dangerKeepOff")}</Button>
              </div>
            </Card>
          </div>
        )}
      </Group>
      <Group title={t("logTitle")}>
        <div className="phs-body">
          <p className="phs-hint">{t("logIntro")}</p>
          <div className="phs-filters">
            <label className="phs-lab">{t("logKeep")}
              <select className="phs-select" value={settings.logKeepDays} onChange={(e) => p.onSettings({ logKeepDays: Number(e.target.value) })}>
                {keepDaysOptions(settings.logKeepDays).map((n) => <option key={n} value={n}>{t("logKeepDays", { n })}</option>)}
              </select>
            </label>
            <ConfirmButton label={t("logClear")} confirm={t("logClearConfirm")} disabled={ui.log.length === 0} loading={ui.busy === "logClear"} onConfirm={p.onClearLog} />
          </div>
          {ui.logLoad === "idle" || ui.logLoad === "loading" ? <Skeleton rows={3} label={t("logLoading")} />
            : ui.logLoad === "error" ? <ErrorState title={t("logLoadError")} retryLabel={t("retry")} onRetry={p.onLoadLog} />
            : <LogList entries={ui.log} t={t} lang={p.lang} now={p.now} keepDays={settings.logKeepDays} />}
        </div>
      </Group>
    </>
  );

  return (
    <div className="phs-root" role="group" aria-labelledby="phs-title">
      <div className="ai-sr" role="status" aria-live="polite" aria-atomic="true">{live}</div>
      <div className="ai-sr" role="status" aria-live="polite" aria-atomic="true">{notice}</div>
      <Group title={t("title")}>
        <Row title={t("enable")} desc={t("enableD")}>
          <Toggle checked={vm.enabled} label={t("enable")} disabled={vm.toggleDisabled || vm.mode !== "ready"} onChange={(v) => p.onSettings({ enabled: v })} />
        </Row>
        <div className="phs-body">
          <p className="phs-hint" id="phs-title">{t("intro")}</p>
          {!p.permEnabled && <p className="phs-warn" role="status"><Icon name="warn" size={14} /> {t("needPerm")}</p>}
          <Card tone="neutral" className="phs-threat" as="section" aria-label={t("threatTitle")}>
            <h4><Icon name="shield" size={16} /> {t("threatTitle")}</h4>
            <p><b className="phs-yes">{t("threatInLabel")}</b> {t("threatIn")}</p>
            <p><b className="phs-no">{t("threatOutLabel")}</b> {t("threatOut")}</p>
            <p className="phs-hint">{t("threatNote")}</p>
          </Card>
        </div>
      </Group>
      {body}
    </div>
  );
}

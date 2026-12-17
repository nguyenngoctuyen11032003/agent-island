import { useEffect, type ReactNode } from "react";
import { Button, Card, Chip, ErrorState, Skeleton, Toggle } from "../design";
import { Icon } from "../icons";
import type { StepCtx } from "./ctx";
import type { ConnectId, ConnectState } from "./model";
import type { CodexView, NotifAccess } from "./onbApi";
import { ActionButton, CallStatus, InfoBlock, TryButton } from "./parts";
import { useCall } from "./useCall";

/** Khung một mục kết nối: tiêu đề, chip trạng thái, nút "Để sau" (bỏ qua từng cái), nội dung. */
function ConnectCard({ ctx, id, icon, title, on, children }: { ctx: StepCtx; id: ConnectId; icon: string; title: string; on: boolean; children: ReactNode }) {
  const { t, state, dispatch } = ctx;
  const cur: ConnectState = on ? "on" : state.connect[id];
  const later = cur === "skipped";
  return (
    <Card as="section" className="ob-card" aria-label={title}>
      <header className="ob-card-head">
        <span className="ob-card-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
        <h3 className="ob-h3">{title}</h3>
        {on ? <Chip tone="success" icon="tick">{t("stOn")}</Chip> : later ? <Chip>{t("stLater")}</Chip> : <Chip>{t("stOff")}</Chip>}
      </header>
      {children}
      {!on && !later && <div className="ob-actions"><Button variant="ghost" size="sm" onClick={() => dispatch({ type: "setConnect", id, value: "skipped" })}>{t("later")}</Button></div>}
    </Card>
  );
}

// ------------------------------------------------------------- Thông báo Windows

function AccessCheck({ ctx, active }: { ctx: StepCtx; active: boolean }) {
  const { t, api } = ctx;
  const check = useCall<[], NotifAccess>(() => api.checkNotifAccess(), { fallback: t("nCheckErr") });
  const { run, reset } = check;
  useEffect(() => { if (active) void run(); else reset(); }, [active, run, reset]);
  if (!active) return null;
  const s = check.state;
  if (s.status === "idle" || s.status === "loading") return <Skeleton rows={1} label={t("nChecking")} />;
  if (s.status === "error") return <ErrorState title={t("nCheckErr")} detail={s.message} retryLabel={t("retry")} onRetry={() => void run()} />;
  const a = s.value;
  return (
    <div className="ob-access" role="status">
      {a.level === "allowed" && <p className="ob-msg ob-msg-ok"><Icon name="tick" size={14} /><span>{t("nAllowed")}</span></p>}
      {a.level === "denied" && (
        <>
          <p className="ob-msg ob-msg-err"><Icon name="warn" size={14} /><span>{t("nDenied")} {t("nDeniedFix")}</span></p>
          <div className="ob-actions"><Button size="sm" onClick={() => void api.openWindowsNotifSettings().catch(() => undefined)}>{t("nOpenWin")}</Button><Button size="sm" variant="ghost" icon="history" onClick={() => void run()}>{t("retry")}</Button></div>
        </>
      )}
      {a.level === "unsupported" && <p className="ob-msg ob-msg-warn"><Icon name="warn" size={14} /><span>{t("nUnsupported")}</span></p>}
      {a.level === "unknown" && <p className="ob-msg ob-msg-warn"><Icon name="warn" size={14} /><span>{t("nUnknown")}</span></p>}
      {a.blockedApps.length > 0 && <p className="ob-msg ob-msg-warn"><Icon name="warn" size={14} /><span>{t("nBlocked", { apps: a.blockedApps.join(", ") })}</span></p>}
    </div>
  );
}

function NotifCard({ ctx }: { ctx: StepCtx }) {
  const { t, view, dispatch, save } = ctx;
  const toggle = useCall(async (on: boolean) => {
    await save(on
      ? { modules: { notifications: true }, features: { notifications: { mirrorConsent: true, mirrorWindows: true } } }
      : { modules: { notifications: false }, features: { notifications: { mirrorConsent: false, mirrorWindows: false } } });
    dispatch({ type: "setConnect", id: "notif", value: on ? "on" : "unset" });
  }, { fallback: t("nSaveErr") });
  return (
    <ConnectCard ctx={ctx} id="notif" icon="bell" title={t("nTitle")} on={view.notifOn}>
      <InfoBlock ctx={ctx} reads={t("nReads")} stores={t("nStores")} note={t("nNeeds")} />
      <div className="ob-row">
        <span className="ob-row-label">{t("nToggle")}</span>
        <Toggle checked={view.notifOn} label={t("nToggle")} disabled={toggle.state.status === "loading"} onChange={(v) => void toggle.run(v)} />
      </div>
      <CallStatus state={toggle.state} />
      <AccessCheck ctx={ctx} active={view.notifOn} />
      {view.notifOn && <TryButton ctx={ctx} fn={() => ctx.api.tryNotification()} />}
    </ConnectCard>
  );
}

// ------------------------------------------------------------- Claude Code

function ClaudeCard({ ctx }: { ctx: StepCtx }) {
  const { t, view, dispatch, api } = ctx;
  const install = useCall(async () => { const r = await api.installClaudeHook(); dispatch({ type: "setConnect", id: "claude", value: "on" }); ctx.reload(); return r; }, { fallback: t("kErr") });
  const installed = view.claudeHookInstalled;
  return (
    <ConnectCard ctx={ctx} id="claude" icon="agent" title={t("kTitle")} on={installed || ctx.state.connect.claude === "on"}>
      <InfoBlock ctx={ctx} reads={t("kReads")} stores={t("kStores")} note={t("kRestart")} />
      <div className="ob-actions">
        <ActionButton state={install.state} variant={installed ? "secondary" : "primary"} busyLabel={t("kInstalling")} icon="download" onClick={() => void install.run()}>
          {installed ? t("kReinstall") : t("kInstall")}
        </ActionButton>
      </div>
      <CallStatus state={install.state} okText={t("kInstalled")} />
    </ConnectCard>
  );
}

// ------------------------------------------------------------- Codex

function CodexCard({ ctx }: { ctx: StepCtx }) {
  const { t, dispatch, api } = ctx;
  const status = useCall<[], CodexView>(() => api.codexStatus(), { fallback: t("xErr") });
  const { run } = status;
  useEffect(() => { void run(); }, [run]);
  const install = useCall(async () => {
    const r = await api.installCodexHook();
    if (r.message === "nodeMissing") throw new Error(t("xNodeMissing"));
    dispatch({ type: "setConnect", id: "codex", value: "on" });
    await run();
  }, { fallback: t("xInstallErr") });
  const test = useCall(async () => {
    const r = await api.testCodex();
    if (!r.ok) throw new Error(t("xTestFail", { steps: r.failed.join(", ") || "?" }));
  }, { fallback: t("xTestErr") });

  const s = status.state;
  const view = s.status === "ok" ? s.value : null;
  const installed = view?.installed === true;
  return (
    <ConnectCard ctx={ctx} id="codex" icon="agent" title={t("xTitle")} on={installed}>
      <InfoBlock ctx={ctx} reads={t("xReads")} stores={t("xStores")} />
      {(s.status === "idle" || s.status === "loading") && <Skeleton rows={1} label={t("xChecking")} />}
      {s.status === "error" && <ErrorState title={t("xErr")} detail={s.message} retryLabel={t("retry")} onRetry={() => void run()} />}
      {view && !view.found && <p className="ob-msg ob-msg-warn" role="status"><Icon name="warn" size={14} /><span>{t("xNotFound")}</span></p>}
      {view?.found && (
        <>
          <div className="ob-actions">
            <ActionButton state={install.state} variant={installed ? "secondary" : "primary"} busyLabel={t("kInstalling")} icon="download" onClick={() => void install.run()}>
              {installed ? t("kReinstall") : t("xInstall")}
            </ActionButton>
            {installed && <ActionButton state={test.state} busyLabel={t("trying")} icon="play" onClick={() => void test.run()}>{t("tryNow")}</ActionButton>}
          </div>
          <CallStatus state={install.state} okText={t("xInstalled")} />
          <CallStatus state={test.state} okText={t("xTestOk")} />
        </>
      )}
    </ConnectCard>
  );
}

/** Bước 3: kết nối. Mỗi mục bỏ qua được riêng ("Để sau"); nguồn chưa có thật thì ghi "Sắp có", không dựng nút giả. */
export function StepConnect({ ctx }: { ctx: StepCtx }) {
  const { t } = ctx;
  return (
    <div className="ob-stack">
      <p className="ob-lead">{t("cLead")}</p>
      <NotifCard ctx={ctx} />
      <ClaudeCard ctx={ctx} />
      <CodexCard ctx={ctx} />
      <Card as="section" className="ob-card" aria-label={t("soonTitle")}>
        <h3 className="ob-h3">{t("soonTitle")}</h3>
        <p className="ob-note">{t("soonLead")}</p>
        <ul className="ob-soon">
          {(["soonGoogle", "soonMicrosoft", "soonTelegram", "soonBrowser"] as const).map((k) => (
            <li key={k}><span>{t(k)}</span><Chip>{t("soonChip")}</Chip></li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import type { Key } from "../i18n";
import { Icon } from "../icons";
import { api, onEvent } from "../ipc-ns";
import { Group, Num, Row, Toggle } from "../settings-ui";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/**
 * Trang Cài đặt › Codex — Agent C. Trạng thái Codex + hook, Cài/Gỡ, hướng dẫn /hooks, Kiểm tra kết nối, giới hạn dùng.
 * Chỉ dùng lớp CSS có sẵn của trang Cài đặt (ok/err/muted/kbd/inline/spin/msg) để khớp 6 theme.
 */

type T = (k: Key) => string;
interface CodexPrefs { readUsage: boolean; quietMin: number; permissions: boolean }
const codex = api("codex");

const STATE_KEY: Record<CodexHookState, Key> = { on: "codex.stOn", off: "codex.stOff", partial: "codex.stPartial", missing: "codex.stMissing", unreadable: "codex.stUnreadable" };
const STEP_KEY = { codex: "codex.stepCodex", hooks: "codex.stepHooks", node: "codex.stepNode", deliver: "codex.stepDeliver" } as const;

function Mark({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <span className={ok ? "ok" : "err"}><Icon name={ok ? "tick" : "warn"} size={12} />{children}</span>;
}

function actionMessage(r: CodexActionResult, t: T, install: boolean): string {
  if (!r.ok) {
    const k: Record<typeof r.error, Key> = { "no-codex": "codex.errNoCodex", "bad-json": "codex.errBadJson", busy: "codex.errBusy", failed: "codex.errFailed" };
    return r.error === "failed" ? `${t(k.failed)} ${r.message}` : t(k[r.error]);
  }
  const head = install ? t(r.changed ? "codex.installed" : "codex.unchanged") : t(r.changed ? "codex.removed" : "codex.nothingToRemove");
  return [head, r.backup ? `${t("codex.backup")} ${r.backup}` : "", r.nodeMissing ? t("codex.nodeMissing") : ""].filter(Boolean).join(" ");
}

const duration = (min: number, t: T) => (min >= 90 ? `${Math.round(min / 6) / 10} ${t("codex.hour")}` : `${min} ${t("codex.min")}`);
const clock = (ms: number, lang: string) => new Date(ms).toLocaleString(lang === "vi" ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

function UsageList({ u, t, lang }: { u: CodexUsageView; t: T; lang: string }) {
  if (u.disabled) return <span className="muted">{t("codex.usageOff")}</span>;
  if (!u.windows.length) return <span className="muted" role="status">{t("codex.usageEmpty")}</span>;
  return (
    <div role="list" style={{ display: "grid", gap: 8 }}>
      {u.windows.map((w) => {
        const name = w.minutes === 300 ? t("codex.w5h") : w.minutes === 10080 ? t("codex.wWeek") : duration(w.minutes, t);
        const used = Math.round(w.used);
        return (
          <div role="listitem" key={w.minutes}>
            <div className="inline" style={{ justifyContent: "space-between" }}>
              <b>{name}</b>
              <span>{used}% {t("codex.used")}{w.resetsAt ? ` · ${t("codex.resets")} ${clock(w.resetsAt * 1000, lang)}` : ""}{w.fullIn !== undefined ? ` · ${t("codex.fullIn")}${duration(w.fullIn, t)}` : ""}</span>
            </div>
            <progress max={100} value={Math.min(100, used)} aria-label={`${name}: ${used}%`} style={{ width: "100%" }} />
          </div>
        );
      })}
      {u.context !== undefined && <small className="muted">{t("codex.context")}: {Math.round(u.context)}%</small>}
      <small className="muted">{u.at ? `${t("codex.asOf")} ${clock(u.at, lang)} · ` : ""}{u.codexRunning === undefined ? "" : t(u.codexRunning ? "codex.running" : "codex.notRunning")}</small>
    </div>
  );
}

function CodexSettings({ settings, t, lang, setFeature, setMsg }: SettingsTabProps) {
  const prefs = { readUsage: true, quietMin: 30, permissions: true, ...(settings.features.codex as Partial<CodexPrefs> | undefined) };
  const [st, setSt] = useState<CodexStatusView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<"install" | "uninstall" | "test" | null>(null);
  const [test, setTest] = useState<CodexTestResult | null>(null);
  const [usage, setUsage] = useState<CodexUsageView | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try { setSt(await codex.status()); } catch (e) { setErr((e as Error).message); }
    try { setUsage(await codex.usage()); } catch { setUsage(null); }
  }, []);
  useEffect(() => { void load(); return onEvent("codex", "changed", () => void load()); }, [load]);

  if (!st && err) return <div className="eb" role="alert"><b>{t("codex.loadError")}</b><small>{err}</small><button onClick={() => void load()}>{t("codex.retry")}</button></div>;
  if (!st) return <div className="inline" role="status" aria-busy="true" style={{ justifyContent: "flex-start", padding: 12 }}><span className="spin" aria-hidden="true" />{t("codex.loading")}</div>;

  const noCodex = !st.dirExists && !st.cliVersion;
  const h = st.hooks;
  const run = async (kind: "install" | "uninstall") => {
    setBusy(kind);
    try { setMsg(actionMessage(kind === "install" ? await codex["hooks-install"](prefs.permissions) : await codex["hooks-uninstall"](), t, kind === "install")); }
    catch (e) { setMsg(`${t("codex.errFailed")} ${(e as Error).message}`); }
    finally { setBusy(null); void load(); }
  };
  const runTest = async () => {
    setBusy("test"); setTest(null);
    try { setTest(await codex.test()); } catch (e) { setMsg(`${t("codex.errFailed")} ${(e as Error).message}`); } finally { setBusy(null); }
  };

  return (
    <>
      <Group title={t("codex.gInstall")}>
        {noCodex && <Row title={t("codex.notInstalledTitle")} desc={t("codex.notInstalledDesc")} />}
        <Row title={t("codex.cli")}>{st.cliVersion ? <Mark ok>{st.cliVersion}</Mark> : <span className="muted">{t("codex.cliMissing")}</span>}</Row>
        <Row title={t("codex.folder")} desc={st.dirExists ? <span className="kbd">{st.codexDir}</span> : t("codex.folderMissing")}>{st.dirExists ? <Mark ok>{t("codex.stOn")}</Mark> : null}</Row>
        <Row title={t("codex.node")}>{st.node ? <Mark ok>{t("codex.nodeOk")}</Mark> : <Mark ok={false}>{t("codex.nodeMissing")}</Mark>}</Row>
      </Group>

      <Group title={t("codex.gHooks")}>
        <Row title={t("codex.status")} desc={h.error ?? t("codex.statusDesc")}>
          {h.outdated ? <Mark ok={false}>{t("codex.stOutdated")}</Mark> : h.state === "on" ? <Mark ok>{t("codex.stOnTrust")}</Mark> : h.state === "off" || h.state === "missing" ? <span className="muted">{t(STATE_KEY[h.state])}</span> : <Mark ok={false}>{t(STATE_KEY[h.state])}</Mark>}
        </Row>
        <Row title={t("codex.permissions")} desc={<>{t("codex.permissionsDesc")}{prefs.permissions && !st.approveFromIsland && <><br /><span className="err">{t("codex.approveOff")}</span></>}</>}>
          <Toggle on={prefs.permissions} onChange={(v) => void setFeature("codex", { permissions: v })} label={t("codex.permissions")} />
        </Row>
        <Row title={t("codex.manage")}>
          <div className="inline">
            <button className="pri" disabled={!!busy || noCodex || h.state === "unreadable"} onClick={() => void run("install")}>{busy === "install" ? t("codex.working") : h.state === "on" || h.state === "partial" ? t("codex.reinstall") : t("codex.install")}</button>
            <button disabled={!!busy || h.state === "off" || h.state === "missing" || h.state === "unreadable"} onClick={() => void run("uninstall")}>{busy === "uninstall" ? t("codex.working") : t("codex.uninstall")}</button>
          </div>
        </Row>
        <Row title={t("codex.trustTitle")} desc={t("codex.trustDesc")}><span className="kbd">/hooks</span></Row>
      </Group>

      <Group title={t("codex.gTest")}>
        <Row title={t("codex.gTest")} desc={t("codex.testDesc")}>
          <button disabled={!!busy} aria-busy={busy === "test"} onClick={() => void runTest()}>{busy === "test" ? t("codex.testRunning") : t("codex.testRun")}</button>
        </Row>
        {test && (
          <div className="srow stack" role="status" aria-live="polite">
            <div className="stx">
              <div className="st">{test.ok ? <Mark ok>{t("codex.testOk")}</Mark> : <Mark ok={false}>{t("codex.testFail")}</Mark>}</div>
              <ul className="srcs">
                {test.steps.map((s) => <li key={s.id}><Mark ok={s.ok}>{t(STEP_KEY[s.id])}</Mark>{s.detail === "spool" ? ` — ${t("codex.stepSpool")}` : s.detail ? ` — ${s.detail}` : ""}</li>)}
              </ul>
            </div>
          </div>
        )}
      </Group>

      <Group title={t("codex.gUsage")}>
        <Row title={t("codex.readUsage")} desc={t("codex.readUsageDesc")}><Toggle on={prefs.readUsage} onChange={(v) => void setFeature("codex", { readUsage: v }).then(load)} label={t("codex.readUsage")} /></Row>
        <Row title={t("codex.gUsage")} stack>
          <div style={{ display: "grid", gap: 8 }}>
            {usage ? <UsageList u={usage} t={t} lang={lang} /> : <span className="muted">{t("codex.usageEmpty")}</span>}
            <div className="inline"><button onClick={() => void load()}>{t("codex.refresh")}</button></div>
          </div>
        </Row>
      </Group>

      <Group title={t("codex.gSessions")}>
        <Row title={t("codex.quiet")} desc={t("codex.quietDesc")}><Num v={prefs.quietMin} min={5} max={1440} unit={t("codex.minutes")} set={(n) => void setFeature("codex", { quietMin: n })} /></Row>
      </Group>
    </>
  );
}

export const tab: SettingsTabDef = { id: "codex", label: "codex.tab", icon: "agent", c1: "#a5b4c8", c2: "#56627a", Component: CodexSettings };

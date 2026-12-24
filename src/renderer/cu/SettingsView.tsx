// Trang Cài đặt "Điều khiển máy" — thành phần THUẦN (props → giao diện). `CuSettingsView` là HÀM thường (không hook) để
// tab gọi trực tiếp và `index()` dùng lại đúng cây hàng cho tìm kiếm. Trạng thái nằm ở CuSettingsPage (SettingsPage.tsx).
import type { ReactNode } from "react";
import type { CuAuditRecord, CuSessionView, CuStatusView, SessionLevel } from "../../core/cu/types";
import { Button, Chip } from "../design";
import { HotkeyInput } from "../HotkeyInput";
import { ConfirmButton, Group, Num, Row, Toggle } from "../settings-ui";
import type { CuT } from "./i18n";
import { actionKey, decisionKey, fill, fmtClock, remainingOf, riskKey, riskTone, startFailKey, stopKey } from "./model";

export interface CuConfig { enabled: boolean; level: SessionLevel; maxMinutes: number; hotkey: string; maxActionsPerMin: number; showPointer: boolean; autoStart: boolean }
export const CU_DEFAULTS: CuConfig = { enabled: false, level: "ask-high", maxMinutes: 30, hotkey: "Ctrl+Alt+Shift+S", maxActionsPerMin: 90, showPointer: true, autoStart: true };

export interface CuSettingsViewProps {
  t: CuT;
  lang: "vi" | "en";
  status: CuStatusView | null;
  cfg: CuConfig;
  now: number;
  /** Đang hiện bước xác nhận 2 nhịp trước khi bật. */
  confirmingEnable: boolean;
  startLevel: SessionLevel;
  startMinutes: number;
  starting: boolean;
  /** Khóa i18n của lỗi bắt đầu phiên (null = không lỗi). */
  startError: string | null;
  audit: CuAuditRecord[] | null;
  auditError: boolean;
  /** Phím tắt khác của app (để HotkeyInput báo trùng). */
  otherHotkeys: Array<{ label: string; v: string }>;
  on: {
    toggleEnable(v: boolean): void;
    confirmEnable(): void;
    cancelEnable(): void;
    setCfg(patch: Partial<CuConfig>): void;
    setStartLevel(l: SessionLevel): void;
    setStartMinutes(n: number): void;
    start(): void;
    stop(): void;
    extend(): void;
    reloadAudit(): void;
    clearAudit(): void | Promise<void>;
  };
}

const LEVELS: ReadonlyArray<{ id: SessionLevel; t: string; d: string }> = [
  { id: "ask-high", t: "cu.levelAskHigh", d: "cu.levelAskHighDesc" },
  { id: "ask-medium", t: "cu.levelAskMedium", d: "cu.levelAskMediumDesc" },
];

/** Hai mức phiên dạng radiogroup (mỗi mức kèm mô tả). Mũi tên chuyển mức. */
export function LevelPicker({ t, value, onChange, label, disabled }: { t: CuT; value: SessionLevel; onChange(l: SessionLevel): void; label: string; disabled?: boolean }) {
  return (
    <div className="cu-levels" role="radiogroup" aria-label={label} aria-disabled={disabled || undefined}
      onKeyDown={(e) => {
        if (disabled) return;
        const i = LEVELS.findIndex((l) => l.id === value);
        const d = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
        if (d) { e.preventDefault(); const n = LEVELS[(i + d + LEVELS.length) % LEVELS.length]; if (n) onChange(n.id); }
      }}>
      {LEVELS.map((l) => (
        <button key={l.id} type="button" role="radio" aria-checked={value === l.id} tabIndex={value === l.id ? 0 : -1} disabled={disabled} className={`cu-level${value === l.id ? " on" : ""}`} onClick={() => onChange(l.id)}>
          <span className="cu-level-t">{t(l.t)}</span>
          <span className="cu-level-d">{t(l.d)}</span>
        </button>
      ))}
    </div>
  );
}

function stateKey(s: CuSessionView): string {
  return s.state === "armed" ? "cu.stateArmed" : s.state === "running" ? "cu.stateRunning" : s.state === "paused" ? "cu.statePaused" : "cu.stateStopped";
}

function fmtTime(ts: number, lang: string): string {
  try { return new Date(ts).toLocaleTimeString(lang === "en" ? "en-GB" : "vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }); } catch { return ""; }
}

function AuditRow({ r, t, lang }: { r: CuAuditRecord; t: CuT; lang: string }) {
  return (
    <li className="cu-log-row">
      <div className="cu-log-head">
        <time className="cu-log-time" dateTime={new Date(r.ts).toISOString()}>{fmtTime(r.ts, lang)}</time>
        <span className="cu-log-act">{t(actionKey(r.type))}</span>
        <Chip tone={riskTone(r.risk)}>{t(riskKey(r.risk))}</Chip>
        <span className={`cu-log-dec${r.ok ? "" : " bad"}`}>{t(decisionKey(r.decision))}</span>
      </div>
      <div className="cu-log-sum">
        {r.summary}
        {r.textLength !== undefined && <span className="cu-log-len"> ({fill(t("cu.auditChars"), { n: r.textLength })}{r.sensitive ? `, ${t("cu.auditSensitive")}` : ""})</span>}
      </div>
    </li>
  );
}

/** Cây hàng của trang. KHÔNG hook: gọi như hàm. Thứ tự và tiêu đề hàng phải khớp `index()` ở settings-tabs/cu.tsx. */
export function CuSettingsView(p: CuSettingsViewProps): ReactNode {
  const { t, lang, status, cfg, on } = p;
  const supported = status ? status.supported : true;
  const session = status?.session ?? null;
  const live = session && session.state !== "stopped" ? session : null;
  const lastStop = status?.lastStop ?? null;
  return (
    <>
      <Group title={t("cu.introTitle")}>
        <div className="cu-intro">
          <p>{t("cu.intro1")}</p>
          <p>{t("cu.intro2")}</p>
          <ul>
            <li>{t("cu.introBullet1")}</li>
            <li>{t("cu.introBullet2")}</li>
            <li>{t("cu.introBullet3")}</li>
            <li>{t("cu.introBullet4")}</li>
          </ul>
          {!supported && <p className="cu-unsupported" role="status">{t("cu.unsupported")}</p>}
        </div>
      </Group>
      {supported && (
        <Group>
          <Row title={t("cu.enableTitle")} desc={t("cu.enableDesc")}>
            <Toggle on={cfg.enabled || p.confirmingEnable} onChange={on.toggleEnable} label={t("cu.enableTitle")} />
          </Row>
          {p.confirmingEnable && !cfg.enabled && (
            <Row title={t("cu.enableConfirmTitle")} desc={t("cu.enableConfirmBody")} stack>
              <div className="cu-actions" role="group" aria-label={t("cu.enableConfirmTitle")}>
                <Button size="sm" variant="secondary" autoFocus onClick={on.cancelEnable}>{t("cu.enableConfirmNo")}</Button>
                <Button size="sm" variant="primary" onClick={on.confirmEnable}>{t("cu.enableConfirmYes")}</Button>
              </div>
            </Row>
          )}
        </Group>
      )}
      {supported && cfg.enabled && (
        <>
          <Group title={t("cu.levelGroup")}>
            <Row title={t("cu.autoStartTitle")} desc={t("cu.autoStartDesc")}>
              <Toggle on={cfg.autoStart} onChange={(v) => on.setCfg({ autoStart: v })} label={t("cu.autoStartTitle")} />
            </Row>
            <Row title={t("cu.levelTitle")} desc={t("cu.levelDesc")} stack>
              <LevelPicker t={t} value={cfg.level} onChange={(l) => on.setCfg({ level: l })} label={t("cu.levelTitle")} />
            </Row>
            <Row title={t("cu.levelNote")} note />
            <Row title={t("cu.maxMinutesTitle")} desc={t("cu.maxMinutesDesc")}>
              <Num v={cfg.maxMinutes} min={1} max={120} unit={t("cu.minutesUnit")} set={(n) => on.setCfg({ maxMinutes: n })} />
            </Row>
            <Row title={t("cu.hotkeyTitle")} desc={t("cu.hotkeyDesc")}>
              <HotkeyInput v={cfg.hotkey} vi={lang === "vi"} others={p.otherHotkeys} onChange={(v) => on.setCfg({ hotkey: v })} />
            </Row>
            <Row title={t("cu.maxActionsTitle")} desc={t("cu.maxActionsDesc")}>
              <Num v={cfg.maxActionsPerMin} min={1} max={120} unit={t("cu.actionsUnit")} set={(n) => on.setCfg({ maxActionsPerMin: n })} />
            </Row>
            <Row title={t("cu.pointerTitle")} desc={t("cu.pointerDesc")}>
              <Toggle on={cfg.showPointer} onChange={(v) => on.setCfg({ showPointer: v })} label={t("cu.pointerTitle")} />
            </Row>
          </Group>
          <Group title={t("cu.sessionGroup")}>
            {live ? (
              <>
                <Row title={t(stateKey(live))} desc={live.state === "paused" ? t("cu.pausedHint") : undefined}>
                  <span className="cu-state" data-state={live.state} />
                </Row>
                <Row title={t("cu.sessionLeft")}><span className="cu-num" role="timer" aria-live="off">{fmtClock(remainingOf(live, p.now))}</span></Row>
                <Row title={t("cu.sessionActions")}><span className="cu-num">{live.actionCount}</span></Row>
                <Row title={t("cu.sessionCurrent")} stack><span className="cu-cur">{live.current ?? t("cu.sessionNone")}</span></Row>
                <Row title={t("cu.stopButton")}>
                  <span className="cu-actions">
                    <Button size="sm" variant="secondary" onClick={on.extend}>{t("cu.extendButton")}</Button>
                    <Button size="sm" variant="danger" icon="stop" onClick={on.stop}>{t("cu.stopButton")}</Button>
                  </span>
                </Row>
              </>
            ) : status?.canStart ? (
              <>
                <Row title={t("cu.startLevel")} stack>
                  <LevelPicker t={t} value={p.startLevel} onChange={on.setStartLevel} label={t("cu.startLevel")} disabled={p.starting} />
                </Row>
                <Row title={t("cu.startMinutes")}>
                  <Num v={p.startMinutes} min={1} max={cfg.maxMinutes} unit={t("cu.minutesUnit")} set={on.setStartMinutes} />
                </Row>
                <Row title={t("cu.startTitle")} desc={t("cu.startDesc")}>
                  <Button size="sm" variant="primary" icon="play" loading={p.starting} onClick={on.start}>{p.starting ? t("cu.starting") : t("cu.startButton")}</Button>
                </Row>
              </>
            ) : !status ? (
              <Row title={t("cu.auditLoading")} note />
            ) : (
              <Row title={t(startFailKey(status.blocker ?? "disabled"))} note />
            )}
            {p.startError && <Row title={t(p.startError)} note />}
            {!live && lastStop && (
              <Row title={t("cu.lastStopTitle")} desc={`${t(stopKey(lastStop.reason))} ${fill(t("cu.lastStopAt"), { t: fmtTime(lastStop.at, lang) })}`} />
            )}
          </Group>
          <Group title={t("cu.auditGroup")}>
            <Row title={t("cu.auditDesc")} note />
            <Row title={t("cu.auditReload")}>
              <span className="cu-actions">
                <Button size="sm" variant="secondary" icon="refresh" onClick={on.reloadAudit}>{t("cu.auditReload")}</Button>
                <ClearAudit t={t} onClear={on.clearAudit} disabled={!p.audit || p.audit.length === 0} />
              </span>
            </Row>
            {p.auditError ? <Row title={t("cu.auditError")} note />
              : p.audit === null ? <Row title={t("cu.auditLoading")} note />
              : p.audit.length === 0 ? <Row title={t("cu.auditEmpty")} note />
              : <ul className="cu-log" aria-label={t("cu.auditGroup")}>{p.audit.map((r, i) => <AuditRow key={`${r.sid}-${r.seq}-${i}`} r={r} t={t} lang={lang} />)}</ul>}
          </Group>
        </>
      )}
    </>
  );
}

/** Nút xóa nhật ký: bấm hai lần (ConfirmButton: xác nhận nội tuyến, tự hoàn tác sau 4 giây). */
function ClearAudit({ t, onClear, disabled }: { t: CuT; onClear(): void | Promise<void>; disabled: boolean }) {
  return <ConfirmButton label={t("cu.auditClear")} confirm={t("cu.auditClearConfirm")} onConfirm={onClear} disabled={disabled} className="danger" />;
}

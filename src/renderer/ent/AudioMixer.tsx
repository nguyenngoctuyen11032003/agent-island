import { useEffect, useRef, useState } from "react";
import type { AudioApp, AudioDevice, AudioState } from "../../core/ent-types";
import { audio } from "./client";
import { batteryDevices, fromPercent, recoveringOf, toPercent, trackActivity, unavailableReason, visibleApps } from "./audio-model";
import { clipText } from "./format";
import { useAudio, useEntSettings, useMasterPeak, useNow, useReducedMotion, type LoadStatus } from "./hooks";
import { useTe } from "./i18n";
import { PeakWave } from "./MediaParts";
import { ErrorState, Skeleton } from "../design";
import { Icon } from "../icons";

export interface AudioActions {
  setVolume(id: string, volume: number): Promise<boolean>;
  setMute(id: string, muted: boolean): Promise<boolean>;
  setDevice(id: string): Promise<{ ok: boolean; error?: string }>;
}

const SpeakerIcon = ({ muted }: { muted: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" />
    {muted ? <path d="m16 9.5 5 5m0-5-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />}
  </svg>
);

/** Thanh trượt âm lượng: kéo thì xem trước ngay, gửi tối đa ~12 lần/giây trong lúc kéo và một lần cuối khi thả. Phím mũi tên/Home/End dùng của <input range>. */
export function VolumeSlider({ value, label, disabled, onCommit }: { value: number; label: string; disabled?: boolean; onCommit(v: number): void }) {
  const [x, setX] = useState<number | null>(null);
  const [drag, setDrag] = useState(false);
  const last = useRef(0);
  const sent = useRef<number | null>(null);
  useEffect(() => { if (!drag) setX(null); }, [value, drag]);
  // Nếu main không đẩy giá trị mới (bị từ chối), quay về giá trị thật sau 1,5 s.
  useEffect(() => { if (drag || x === null) return; const id = setTimeout(() => setX(null), 1500); return () => clearTimeout(id); }, [drag, x]);
  const pct = x ?? toPercent(value);
  const send = (p: number) => { if (sent.current !== p) { sent.current = p; onCommit(fromPercent(p)); } };
  const end = () => { if (drag && x !== null) send(x); setDrag(false); };
  return (
    <input type="range" className="ent-range" min={0} max={100} step={1} value={pct} disabled={disabled} aria-label={label} aria-valuetext={`${pct}%`} style={{ ["--p" as string]: `${pct}%` }}
      onChange={(e) => { const p = +e.target.value; setDrag(true); setX(p); const n = Date.now(); if (n - last.current > 80) { last.current = n; send(p); } }}
      onPointerUp={end} onKeyUp={end} onBlur={end} />
  );
}

export function VolumeRow({ name, volume, muted, master, disabled, onVolume, onMute }: { name: string; volume: number; muted: boolean; master?: boolean; disabled?: boolean; onVolume(v: number): void; onMute(m: boolean): void }) {
  const { t } = useTe();
  const shown = clipText(name, 28);
  return (
    <div className={`ent-vol${master ? " master" : ""}${muted ? " muted" : ""}`}>
      <span className="ent-vol-n" title={name}>{shown}</span>
      <VolumeSlider value={volume} label={t("volumeOf", { name })} disabled={disabled} onCommit={onVolume} />
      <output className="ent-vol-v" aria-hidden="true">{toPercent(volume)}%</output>
      <button type="button" className="ent-b ent-b-sq ent-mute" aria-pressed={muted} aria-label={t(muted ? "unmuteOf" : "muteOf", { name })} title={t(muted ? "unmuteOf" : "muteOf", { name })} disabled={disabled} onClick={() => onMute(!muted)}><SpeakerIcon muted={muted} /></button>
    </div>
  );
}

export interface AudioMixerViewProps {
  status: LoadStatus;
  state: AudioState | null;
  now: number;
  /** Lần cuối từng ứng dụng còn phát (ms), để ẩn hàng im lặng quá lâu. */
  lastActive?: Readonly<Record<string, number>>;
  /** Hiện tất cả ứng dụng (bỏ giới hạn thu gọn). */
  showAll?: boolean;
  /** Hiện visualizer (người dùng bật). */
  visualizer?: boolean;
  peak?: number;
  reduced?: boolean;
  deviceError?: string | null;
  actionError?: boolean;
  actions: AudioActions;
  onRetry?(): void;
  onToggleAll?(): void;
}

function DeviceItem({ d, canSwitch, onPick }: { d: AudioDevice; canSwitch: boolean; onPick(id: string): void }) {
  const { t } = useTe();
  return (
    <li className={d.isDefault ? "on" : ""}>
      <span className="ent-dev-n" title={d.name}>{clipText(d.name, 34)}</span>
      {d.isDefault && <span className="ent-tag on">{t("deviceDefault")}</span>}
      {d.bluetooth && <span className="ent-tag">{t("deviceBt")}</span>}
      {typeof d.battery === "number" && <span className={`ent-tag${d.battery <= 20 ? " warn" : ""}`}>{t("battery", { n: d.battery })}</span>}
      {canSwitch && !d.isDefault && <button type="button" className="ent-b ent-b-text" aria-label={t("deviceUseAria", { name: d.name })} onClick={() => onPick(d.id)}>{t("deviceUse")}</button>}
    </li>
  );
}

/** Bộ trộn âm thanh dạng thuần (nhận dữ liệu qua props). Bản có dữ liệu và hành động thật: AudioMixer. */
export function AudioMixerView(p: AudioMixerViewProps) {
  const { t } = useTe();
  const { status, state, actions } = p;
  if (status === "loading" && !state) return <section className="ent-am" aria-busy="true" aria-label={t("mixerTitle")}><Skeleton rows={4} label={t("loading")} /></section>;
  if (!state) {
    return (
      <section className="ent-am" aria-label={t("mixerTitle")}>
        <ErrorState title={t("loadError")} fix={t("loadErrorFix")} retryLabel={t("retry")} {...(p.onRetry ? { onRetry: p.onRetry } : {})} />
      </section>
    );
  }
  if (!state.available) {
    const reason = unavailableReason(state);
    const rec = recoveringOf(state);
    if (reason === "recovering") {
      return (
        <section className="ent-am recovering" aria-label={t("mixerTitle")} aria-busy="true">
          <div className="ent-empty" role="status"><b>{t("mixerUnavailable")}</b><span>{t("mixerRecovering", { attempt: rec?.attempt ?? 1, maxAttempts: rec?.maxAttempts ?? 1 })}</span></div>
        </section>
      );
    }
    return (
      <section className="ent-am" aria-label={t("mixerTitle")}>
        <div className="ent-empty" role="status">
          <b>{t("mixerUnavailable")}</b>
          <span>{t(reason === "not-windows" ? "mixerWhyNotWindows" : reason === "helper-failed" ? "mixerWhyHelper" : reason === "off" ? "mixerWhyOff" : "mixerWhyUnknown")}</span>
          {reason === "helper-failed" && p.onRetry && <button type="button" className="ent-b" onClick={p.onRetry}>{t("retry")}</button>}
        </div>
      </section>
    );
  }
  const { rows, hidden } = visibleApps(state.apps, p.lastActive ?? {}, p.now, { expanded: p.showAll });
  const bats = batteryDevices(state.devices);
  const peak = p.peak ?? 0;
  // Helper âm thanh đang được chạy lại: giữ dữ liệu cũ nhưng làm mờ + khóa điều khiển (lệnh sẽ không tới được), kèm dòng trạng thái.
  const rec = recoveringOf(state);
  return (
    <section className={`ent-am${rec ? " recovering" : ""}`} aria-label={t("mixerTitle")} {...(rec ? { "aria-busy": true } : {})}>
      <header className="ent-h">
        <b>{t("mixerTitle")}</b>
        {p.visualizer && <span className="ent-meter" role="img" aria-label={t("meterLabel")}><PeakWave peak={peak} reduced={p.reduced} size={16} /></span>}
      </header>
      {rec && <div className="ent-hint ent-recovering" role="status">{t("mixerRecovering", rec)}</div>}
      {bats.length > 0 && (
        <ul className="ent-bats" aria-label={t("batteryList")}>
          {bats.map((d) => <li key={d.id} className={(d.battery ?? 100) <= 20 ? "warn" : ""}><Icon name="battery" size={14} /><span>{t("batteryOf", { name: clipText(d.name, 26), n: d.battery ?? 0 })}</span></li>)}
        </ul>
      )}
      <VolumeRow master disabled={!!rec} name={t("masterName")} volume={state.master.volume} muted={state.master.muted} onVolume={(v) => void actions.setVolume("master", v)} onMute={(m) => void actions.setMute("master", m)} />
      {rows.length === 0 ? <div className="ent-hint" role="status">{t("noApps")}</div> : (
        <div className="ent-apps" role="list" aria-label={t("appsTitle")}>
          {rows.map((a: AudioApp) => (
            <div role="listitem" key={a.id}><VolumeRow disabled={!!rec} name={a.name} volume={a.volume} muted={a.muted} onVolume={(v) => void actions.setVolume(a.id, v)} onMute={(m) => void actions.setMute(a.id, m)} /></div>
          ))}
        </div>
      )}
      {(hidden > 0 || p.showAll) && p.onToggleAll && (
        <button type="button" className="ent-b ent-b-text ent-more" aria-expanded={!!p.showAll} onClick={p.onToggleAll}>{p.showAll ? t("showLess") : t("showMore", { n: hidden })}</button>
      )}
      {p.actionError && <div className="ent-err-line" role="alert">{t("actionFail")}</div>}
      {state.devices.length > 0 && (
        <div className="ent-dev">
          <div className="ent-src-h">{t("devicesTitle")}</div>
          <ul className="ent-dev-list">{state.devices.map((d) => <DeviceItem key={d.id} d={d} canSwitch={state.canSwitchDevice && !rec} onPick={(id) => void actions.setDevice(id)} />)}</ul>
          {p.deviceError && <div className="ent-err-line" role="alert">{p.deviceError}</div>}
          <p className={`ent-note${state.canSwitchDevice ? " warn" : ""}`}>{t(state.canSwitchDevice ? "deviceUnofficial" : "deviceOffHint")}</p>
        </div>
      )}
    </section>
  );
}

export interface AudioMixerProps {
  /** Island đang bung. Thu gọn thì không đo mức đỉnh. */
  expanded?: boolean;
  /** Cửa sổ nhìn thấy; mặc định theo document.visibilityState. */
  visible?: boolean;
  /** Cho phép visualizer (người dùng có thể tắt ở đây hoặc bằng EntSettings.media.visualizer). Mặc định đọc cài đặt. */
  visualizer?: boolean;
}

/**
 * Bộ trộn âm thanh: âm lượng + tắt tiếng cho thiết bị chính và từng ứng dụng, chọn thiết bị mặc định (khi cho phép), pin tai nghe,
 * visualizer nhẹ (chỉ đo khi nhìn thấy và island đang bung). Dữ liệu: audio:state + audio:changed.
 */
export function AudioMixer({ expanded = true, visible, visualizer }: AudioMixerProps) {
  const { t } = useTe();
  const au = useAudio();
  const { settings } = useEntSettings(visualizer === undefined);
  const viz = visualizer ?? settings.media.visualizer;
  const now = useNow(expanded ? 15_000 : 0);
  const reduced = useReducedMotion();
  const peak = useMasterPeak({ enabled: viz && au.data?.available === true, expanded, ...(visible !== undefined ? { visible } : {}) });
  const act = useRef<Record<string, number>>({});
  act.current = trackActivity(act.current, au.data?.apps ?? [], now);
  const [showAll, setShowAll] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [actionError, setActionError] = useState(false);
  const ok = (p: Promise<boolean>) => { void p.then((r) => setActionError(!r), () => setActionError(true)); return p; };
  const actions: AudioActions = {
    setVolume: (id, v) => ok(audio.setVolume(id, v)),
    setMute: (id, m) => ok(audio.setMute(id, m)),
    setDevice: async (id) => {
      setDeviceError(null);
      const r = await audio.setDevice(id).catch((): { ok: boolean; error?: string } => ({ ok: false }));
      if (!r.ok) setDeviceError(r.error ? `${t("deviceFail")}: ${clipText(r.error, 80)}` : t("deviceFail"));
      return r;
    },
  };
  return <AudioMixerView status={au.status} state={au.data} now={now} lastActive={act.current} showAll={showAll} visualizer={viz} peak={peak} reduced={reduced} deviceError={deviceError} actionError={actionError} actions={actions} onRetry={au.reload} onToggleAll={() => setShowAll((v) => !v)} />;
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { ControlsCommand } from "../main/modules/controls-win/types";
import type { IslandTabProps } from "./tabs-registry";
import { useT } from "./i18n";
import { api } from "./ipc-ns";
import { reasonKey } from "./controls/format";
import { BluetoothIcon, WifiIcon, WifiOffIcon } from "./controls/icons";
import { keyAction } from "./controls/keys";
import { view } from "./controls/optimistic";
import { BluetoothList, WifiList } from "./controls/Sections";
import { SoundCard } from "./controls/Sound";
import { fill } from "./controls/text";
import { Tile } from "./controls/Tile";
import { useControls } from "./controls/useControls";

/** Tab Điều khiển nhanh (Agent E): Wi-Fi, Bluetooth, âm thanh. Đọc hệ thống chỉ khi tab này đang mở. */
export function ControlsTab({ setToast, focusSignal }: IslandTabProps) {
  const t = useT();
  const { server, ov, run, failed, retry } = useControls();
  const [open, setOpen] = useState<"wifi" | "bluetooth" | null>(null);
  const [showApps, setShowApps] = useState(true);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => { void Promise.resolve().then(() => api("controls").config()).then((c) => setShowApps(c?.appVolumes !== false)).catch(() => {}); }, []);
  useEffect(() => { if (focusSignal) root.current?.focus(); }, [focusSignal]);

  const exec = useCallback((cmd: ControlsCommand, key?: string, value?: unknown) => {
    void run(cmd, key, value).then((r) => { if (!r.ok) setToast(fill(t("controls.failed"), { r: t(reasonKey(r.reason)) })); });
  }, [run, setToast, t]);

  if (!server && failed) {
    return (
      <div className="ctl-root ctl-fail" role="alert">
        <p className="ctl-note warn">{t("controls.readFailed")}</p>
        <button type="button" className="btn small" onClick={retry}>{t("controls.mirrorRetry")}</button>
      </div>
    );
  }
  // Khung chờ tĩnh có cùng bố cục (2 ô + thẻ âm thanh) để dữ liệu về không làm island nhảy chiều cao hai lần.
  if (!server) {
    return (
      <div className="ctl-root" role="status" aria-busy="true" aria-label={t("controls.loading")}>
        <div className="ctl-tiles"><div className="ctl-tile skel" /><div className="ctl-tile skel" /></div>
        <div className="card ctl-sound"><div className="ctl-skel"><i /><i /></div></div>
      </div>
    );
  }
  if (server.audio.reason === "module-off") return <div className="empty">{t("controls.reason-module-off")}</div>;

  const { wifi, bluetooth: bt, audio } = server;
  const wifiOn = view(wifi.radio === "on", ov, "wifi");
  const btOn = view(bt.radio === "on", ov, "bt");
  const wifiSub = wifi.status === "loading" ? t("controls.loading") : wifi.status === "unavailable" ? t(reasonKey(wifi.reason))
    : !wifiOn ? t("controls.off") : wifi.current?.ssid ?? t("controls.notConnected");
  const btConnected = bt.devices.filter((d) => d.connected).length;
  const btSub = bt.status === "loading" ? t("controls.loading") : bt.status === "unavailable" ? t(reasonKey(bt.reason))
    : !btOn ? t("controls.off") : btConnected ? fill(t("controls.connectedN"), { n: btConnected }) : t("controls.on");
  const radioUsable = (s: typeof wifi.status, r: string) => s === "ok" && r !== "disabled" && r !== "unknown";
  const toggleWifi = () => radioUsable(wifi.status, wifi.radio) && exec({ type: "radio", kind: "wifi", on: !wifiOn }, "wifi", !wifiOn);
  const toggleBt = () => radioUsable(bt.status, bt.radio) && exec({ type: "radio", kind: "bluetooth", on: !btOn }, "bt", !btOn);

  const onKey = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    const a = keyAction({ key: e.key, tag: el.tagName, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, editable: el.isContentEditable });
    if (!a) return;
    const m = audio.master;
    if ((a === "mute" || a === "vol-up" || a === "vol-down") && !m) return;
    e.preventDefault();
    if (a === "mute" && m) { const v = !view(m.muted, ov, "mute"); exec({ type: "mute", muted: v }, "mute", v); }
    else if ((a === "vol-up" || a === "vol-down") && m) { const v = Math.max(0, Math.min(100, view(m.level, ov, "vol") + (a === "vol-up" ? 5 : -5))); exec({ type: "volume", level: v }, "vol", v); }
    else if (a === "wifi") toggleWifi();
    else if (a === "bluetooth") toggleBt();
  };

  return (
    <div className="ctl-root" ref={root} tabIndex={-1} onKeyDown={onKey} aria-label={t("controls.title")}>
      <div className="ctl-tiles">
        <Tile title={t("controls.wifi")} sub={wifiSub} on={wifiOn && wifi.status === "ok"} busy={"wifi" in ov} disabled={!radioUsable(wifi.status, wifi.radio)}
          icon={wifiOn ? <WifiIcon /> : <WifiOffIcon />} expanded={open === "wifi"} listId="ctl-wifi-list"
          toggleLabel={`${t("controls.wifi")} (W)`} expandLabel={open === "wifi" ? t("controls.hideList") : t("controls.showList")}
          onToggle={toggleWifi} onExpand={() => setOpen(open === "wifi" ? null : "wifi")} />
        <Tile title={t("controls.bluetooth")} sub={btSub} on={btOn && bt.status === "ok"} busy={"bt" in ov} disabled={!radioUsable(bt.status, bt.radio)}
          icon={<BluetoothIcon />} expanded={open === "bluetooth"} listId="ctl-bt-list"
          toggleLabel={`${t("controls.bluetooth")} (B)`} expandLabel={open === "bluetooth" ? t("controls.hideList") : t("controls.showList")}
          onToggle={toggleBt} onExpand={() => setOpen(open === "bluetooth" ? null : "bluetooth")} />
      </div>
      {open === "wifi" && <WifiList id="ctl-wifi-list" wifi={wifi} pending={(ov["wifi-net"]?.value as string | undefined) ?? null} run={exec} />}
      {open === "bluetooth" && <BluetoothList id="ctl-bt-list" bt={bt} />}
      <SoundCard audio={audio} ov={ov} run={exec} showApps={showApps} />
      <p className="ctl-keys">{t("controls.keysHint")}</p>
    </div>
  );
}

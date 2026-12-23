import type { BluetoothState, ControlsCommand, WifiState } from "../../main/modules/controls-win/types";
import { useState } from "react";
import { useT } from "../i18n";
import { api } from "../ipc-ns";
import { batteryLow, reasonKey, signalBars } from "./format";
import { ExternalIcon, LockIcon, SignalBars } from "./icons";
import { fill } from "./text";

type Run = (cmd: ControlsCommand, key?: string, value?: unknown) => void;

const openSettings = (page: "wifi" | "bluetooth" | "sound") => { void Promise.resolve().then(() => api("controls")["open-settings"](page)).catch(() => {}); };

/** Số dòng hiện sẵn; phần còn lại mở bằng nút, để trang chỉ có một thanh cuộn. */
const LIST_MAX = 5;

function MoreButton({ left, onClick }: { left: number; onClick(): void }) {
  const t = useT();
  return left > 0 ? <button type="button" className="link ctl-ext" onClick={onClick}>{fill(t("controls.showMore"), { n: left })}</button> : null;
}

function SettingsLink({ page }: { page: "wifi" | "bluetooth" | "sound" }) {
  const t = useT();
  return (
    <button type="button" className="link ctl-ext" onClick={() => openSettings(page)}>
      <ExternalIcon /> {t("controls.openSettings")}
    </button>
  );
}

export function WifiList({ id, wifi, pending, run }: { id: string; wifi: WifiState; pending: string | null; run: Run }) {
  const t = useT();
  const [all, setAll] = useState(false);
  let body: React.ReactNode;
  if (wifi.status === "loading") body = <p className="ctl-note" role="status">{t("controls.loading")}</p>;
  else if (wifi.status === "unavailable") body = <p className="ctl-note warn" role="status">{t(reasonKey(wifi.reason))}</p>;
  else if (wifi.radio !== "on") body = <p className="ctl-note">{t("controls.radioOffHint")}</p>;
  else if (wifi.listError) body = <p className="ctl-note warn" role="status">{t(reasonKey(wifi.listError))}</p>;
  else if (!wifi.networks.length) body = <p className="ctl-note">{t("controls.noNetworks")}</p>;
  else body = (
    <ul className="ctl-list" aria-label={t("controls.wifi")}>
      {(all ? wifi.networks : wifi.networks.slice(0, LIST_MAX)).map((n) => {
        const busy = pending === n.ssid;
        return (
          <li key={n.ssid} className={`ctl-row ${n.connected ? "current" : ""}`}>
            <SignalBars bars={signalBars(n.signal)} label={`${n.signal}%`} />
            <span className="ctl-row-txt">
              <b title={n.ssid}>{n.ssid}</b>
              <small>{n.connected ? t("controls.btConnected") : n.saved ? t("controls.saved") : n.secured ? t("controls.secured") : t("controls.open")}</small>
            </span>
            {n.secured && <span className="ctl-lock" title={t("controls.secured")}><LockIcon /></span>}
            {n.connected ? (
              <button type="button" className="btn ctl-sm" aria-busy={busy || undefined} disabled={busy} onClick={() => run({ type: "wifi-disconnect" }, "wifi-net", n.ssid)}>{t("controls.disconnect")}</button>
            ) : n.saved ? (
              <button type="button" className="btn ctl-sm" aria-busy={busy || undefined} disabled={busy} onClick={() => run({ type: "wifi-connect", profile: n.profile }, "wifi-net", n.ssid)}>{t("controls.connect")}</button>
            ) : (
              <button type="button" className="ctl-go" title={t("controls.needsPassword")} aria-label={`${n.ssid}: ${t("controls.needsPassword")}`} onClick={() => openSettings("wifi")}><ExternalIcon /></button>
            )}
          </li>
        );
      })}
    </ul>
  );
  return <div id={id} className="ctl-panel">{body}{wifi.status === "ok" && wifi.radio === "on" && !all && <MoreButton left={wifi.networks.length - LIST_MAX} onClick={() => setAll(true)} />}<SettingsLink page="wifi" /></div>;
}

export function BluetoothList({ id, bt }: { id: string; bt: BluetoothState }) {
  const t = useT();
  const [all, setAll] = useState(false);
  let body: React.ReactNode;
  if (bt.status === "loading") body = <p className="ctl-note" role="status">{t("controls.loading")}</p>;
  else if (bt.status === "unavailable") body = <p className="ctl-note warn" role="status">{t(reasonKey(bt.reason))}</p>;
  else if (!bt.devices.length) body = <p className="ctl-note">{t("controls.noDevices")}</p>;
  else body = (
    <ul className="ctl-list" aria-label={t("controls.bluetooth")}>
      {(all ? bt.devices : bt.devices.slice(0, LIST_MAX)).map((d) => (
        <li key={d.id} className={`ctl-row ${d.connected ? "current" : ""}`}>
          <span className="ctl-row-txt"><b title={d.name}>{d.name}</b><small>{d.connected ? t("controls.btConnected") : t("controls.btPaired")}</small></span>
          {d.battery !== null && (
            <span className={`ctl-batt ${batteryLow(d.battery) ? "low" : ""}`}>
              {fill(t(batteryLow(d.battery) ? "controls.batteryLow" : "controls.battery"), { n: d.battery })}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
  return <div id={id} className="ctl-panel">{body}{bt.status === "ok" && !all && <MoreButton left={bt.devices.length - LIST_MAX} onClick={() => setAll(true)} />}{bt.radio !== "on" && bt.status === "ok" && <p className="ctl-note">{t("controls.radioOffHint")}</p>}<SettingsLink page="bluetooth" /></div>;
}

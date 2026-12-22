import { useCallback, useEffect, useRef, useState } from "react";
import type { CaptureMode, ControlsCommand } from "../main/modules/controls-win/types";
import type { IslandTabProps } from "./tabs-registry";
import { EmptyState, ErrorState, Skeleton } from "./design";
import { useT } from "./i18n";
import { api } from "./ipc-ns";
import { reasonKey } from "./controls/format";
import { AirplaneIcon, BluetoothIcon, HotspotIcon, RecordIcon, ScreenshotIcon, WifiIcon, WifiOffIcon } from "./controls/icons";
import { keyAction } from "./controls/keys";
import { view } from "./controls/optimistic";
import { BluetoothList, WifiList } from "./controls/Sections";
import { BrightnessRow, SoundCard } from "./controls/Sound";
import { fill } from "./controls/text";
import { Tile } from "./controls/Tile";
import { tileMode } from "./controls/tiles";
import { useControls } from "./controls/useControls";

/**
 * Tab Điều khiển nhanh (Agent E; UX-B mở rộng). Ba nhóm: Kết nối (Wi-Fi, Bluetooth, Hotspot, Máy bay), Chụp & quay
 * (Snipping Tool), Màn hình & âm thanh (độ sáng, âm lượng, micro). Mỗi ô đọc trạng thái thật từ hệ thống; ô máy không có
 * thì ẩn, ô tạm không dùng được thì xám kèm lý do. Đọc hệ thống chỉ khi tab này đang mở.
 */
export function ControlsTab({ setToast, focusSignal }: IslandTabProps) {
  const t = useT();
  const { server, ov, run, failed, retry } = useControls();
  const [open, setOpen] = useState<"wifi" | "bluetooth" | null>(null);
  const [showApps, setShowApps] = useState(true);
  // Ô chụp/quay đang mở Snipping Tool (khởi động nguội ~2,5 s): khoá cả hai ô tới khi main trả lời.
  const [capturing, setCapturing] = useState<CaptureMode | null>(null);
  // Lỗi của lệnh gần nhất: hiện thành dòng cố định (toast chỉ thoáng qua) cho tới khi một lệnh khác thành công.
  const [lastError, setLastError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => { void Promise.resolve().then(() => api("controls").config()).then((c) => setShowApps(c?.appVolumes !== false)).catch(() => {}); }, []);
  useEffect(() => { if (focusSignal) root.current?.focus(); }, [focusSignal]);

  const exec = useCallback((cmd: ControlsCommand, key?: string, value?: unknown) => {
    void run(cmd, key, value).then((r) => {
      if (r.ok) { setLastError(null); return; }
      const msg = fill(t("controls.failed"), { r: t(reasonKey(r.reason)) });
      setLastError(msg);
      setToast(msg);
    });
  }, [run, setToast, t]);

  const startCapture = useCallback((mode: CaptureMode) => {
    setCapturing(mode);
    void Promise.resolve().then(() => api("controls").capture(mode)).catch(() => ({ ok: false as const, reason: "error" as const })).then((r) => {
      setCapturing(null);
      if (r?.ok) { setLastError(null); return; }
      const msg = fill(t("controls.failed"), { r: t(reasonKey(r?.reason ?? "error")) });
      setLastError(msg);
      setToast(msg);
    });
  }, [setToast, t]);

  if (!server && failed) {
    return (
      <div className="ctl-root ctl-fail">
        <ErrorState title={t("controls.readFailed")} fix={t("controls.readFailedFix")} retryLabel={t("controls.mirrorRetry")} onRetry={retry} />
      </div>
    );
  }
  // Khung xương có cùng bố cục (2 ô + thẻ âm thanh) để dữ liệu về không làm island nhảy chiều cao hai lần.
  if (!server) {
    return (
      <div className="ctl-root" aria-busy="true">
        <div className="ctl-tiles" aria-hidden="true"><div className="ctl-tile skel" /><div className="ctl-tile skel" /><div className="ctl-tile skel" /><div className="ctl-tile skel" /></div>
        <Skeleton rows={3} label={t("controls.loading")} />
      </div>
    );
  }
  if (server.audio.reason === "module-off") return <div className="ctl-root"><EmptyState icon="gear" title={t("controls.reason-module-off")} hint={t("controls.moduleOffHint")} action={{ label: t("controls.turnOn"), onClick: () => void window.island.invoke("settings:set", { modules: { controls: true } }).catch(() => setToast(t("controls.readFailed"))) }} /></div>;

  const { wifi, bluetooth: bt, audio, hotspot, airplane, display, capture } = server;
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

  // Hotspot: bật/tắt mất vài giây tới vài chục giây (Windows dựng bộ phát Wi-Fi ảo) → "đang chuyển" thay vì nút kẹt.
  const hsMode = tileMode(hotspot.status, hotspot.reason);
  const hsOn = view(hotspot.on, ov, "hotspot");
  const hsBusy = "hotspot" in ov || hotspot.changing;
  const hsSub = hotspot.status === "loading" ? t("controls.loading") : hotspot.status === "unavailable" ? t(reasonKey(hotspot.reason))
    : hsBusy ? t("controls.hotspotChanging") : !hsOn ? t("controls.off") : hotspot.clients > 0 ? fill(t("controls.hotspotClients"), { n: hotspot.clients }) : t("controls.hotspotShare");
  const toggleHotspot = () => hsMode === "show" && !hsBusy && exec({ type: "hotspot", on: !hsOn }, "hotspot", !hsOn);

  // Chế độ máy bay = mọi bộ phát đều tắt (đọc lại từ WinRT Radio); bật/tắt đổi cả Wi-Fi, Bluetooth, di động.
  const apMode = tileMode(airplane.status, airplane.reason);
  const apOn = view(airplane.on, ov, "airplane");
  const apSub = airplane.status === "loading" ? t("controls.loading") : airplane.status === "unavailable" ? t(reasonKey(airplane.reason)) : apOn ? t("controls.airplaneOn") : t("controls.off");
  const toggleAirplane = () => apMode === "show" && !("airplane" in ov) && exec({ type: "airplane", on: !apOn }, "airplane", !apOn);

  // Chụp & quay: chỉ hiện đúng phần máy này làm được (Snipping Tool cũ không có quay phim → ô Quay biến mất).
  const capMode = tileMode(capture.status, capture.reason);
  const shotShown = capMode === "gray" || (capMode === "show" && capture.shot);
  const recordShown = capMode === "gray" || (capMode === "show" && capture.record);
  const capSub = (sub: string) => capMode === "gray" ? t(reasonKey(capture.reason)) : sub;
  const startShot = () => capMode === "show" && !capturing && startCapture("shot");
  const startRecord = () => capMode === "show" && !capturing && startCapture("record");

  const onKey = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    const a = keyAction({ key: e.key, tag: el.tagName, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, editable: el.isContentEditable, repeat: e.repeat });
    if (!a) return;
    const m = audio.master;
    if ((a === "mute" || a === "vol-up" || a === "vol-down") && !m) return;
    if (a === "mic" && !audio.mic) return;
    if (a === "hotspot" && hsMode !== "show") return;
    if (a === "airplane" && apMode !== "show") return;
    if (a === "shot" && !(capMode === "show" && capture.shot)) return;
    if (a === "record" && !(capMode === "show" && capture.record)) return;
    e.preventDefault();
    if (a === "mute" && m) { const v = !view(m.muted, ov, "mute"); exec({ type: "mute", muted: v }, "mute", v); }
    else if ((a === "vol-up" || a === "vol-down") && m) { const v = Math.max(0, Math.min(100, view(m.level, ov, "vol") + (a === "vol-up" ? 5 : -5))); exec({ type: "volume", level: v }, "vol", v); }
    else if (a === "mic" && audio.mic) { const v = !view(audio.mic.muted, ov, "mic"); exec({ type: "mic-mute", muted: v }, "mic", v); }
    else if (a === "wifi") toggleWifi();
    else if (a === "bluetooth") toggleBt();
    else if (a === "hotspot") toggleHotspot();
    else if (a === "airplane") toggleAirplane();
    else if (a === "shot") startShot();
    else if (a === "record") startRecord();
  };

  const connectTiles = (
    <>
      <Tile title={t("controls.wifi")} sub={wifiSub} on={wifiOn && wifi.status === "ok"} busy={"wifi" in ov} disabled={!radioUsable(wifi.status, wifi.radio)}
        icon={wifiOn ? <WifiIcon /> : <WifiOffIcon />} expanded={open === "wifi"} listId="ctl-wifi-list"
        toggleLabel={`${t("controls.wifi")} (W)`} expandLabel={open === "wifi" ? t("controls.hideList") : t("controls.showList")}
        onToggle={toggleWifi} onExpand={() => setOpen(open === "wifi" ? null : "wifi")} />
      <Tile title={t("controls.bluetooth")} sub={btSub} on={btOn && bt.status === "ok"} busy={"bt" in ov} disabled={!radioUsable(bt.status, bt.radio)}
        icon={<BluetoothIcon />} expanded={open === "bluetooth"} listId="ctl-bt-list"
        toggleLabel={`${t("controls.bluetooth")} (B)`} expandLabel={open === "bluetooth" ? t("controls.hideList") : t("controls.showList")}
        onToggle={toggleBt} onExpand={() => setOpen(open === "bluetooth" ? null : "bluetooth")} />
      {hsMode !== "hide" && (
        <Tile title={t("controls.hotspot")} sub={hsSub} on={hsOn && hotspot.status === "ok"} busy={hsBusy && hotspot.status === "ok"} disabled={hsMode !== "show"} skeleton={hsMode === "skeleton"}
          icon={<HotspotIcon />} toggleLabel={`${t("controls.hotspot")} (H)`} onToggle={toggleHotspot} />
      )}
      {apMode !== "hide" && (
        <Tile title={t("controls.airplane")} sub={apSub} on={apOn && airplane.status === "ok"} busy={"airplane" in ov} disabled={apMode !== "show"} skeleton={apMode === "skeleton"}
          icon={<AirplaneIcon />} toggleLabel={`${t("controls.airplane")} (A)`} onToggle={toggleAirplane} />
      )}
    </>
  );

  return (
    <div className="ctl-root" ref={root} tabIndex={-1} onKeyDown={onKey} aria-label={t("controls.title")}>
      <section className="ctl-group" aria-labelledby="ctl-g-connect">
        <h3 className="ctl-sub" id="ctl-g-connect">{t("controls.groupConnect")}</h3>
        <div className="ctl-tiles">{connectTiles}</div>
        {lastError && <p className="ctl-note warn" role="alert">{lastError}</p>}
        {open === "wifi" && <WifiList id="ctl-wifi-list" wifi={wifi} pending={(ov["wifi-net"]?.value as string | undefined) ?? null} run={exec} />}
        {open === "bluetooth" && <BluetoothList id="ctl-bt-list" bt={bt} />}
      </section>
      {capMode !== "hide" && (shotShown || recordShown || capMode === "skeleton") && (
        <section className="ctl-group" aria-labelledby="ctl-g-capture">
          <h3 className="ctl-sub" id="ctl-g-capture">{t("controls.groupCapture")}</h3>
          <div className="ctl-tiles">
            {(shotShown || capMode === "skeleton") && (
              <Tile action title={t("controls.shot")} sub={capturing === "shot" ? t("controls.capturing") : capSub(t("controls.shotSub"))} busy={capturing === "shot"} disabled={capMode !== "show" || !!capturing}
                skeleton={capMode === "skeleton"} icon={<ScreenshotIcon />} toggleLabel={`${t("controls.shot")} (S)`} onToggle={startShot} />
            )}
            {(recordShown || capMode === "skeleton") && (
              <Tile action title={t("controls.record")} sub={capturing === "record" ? t("controls.capturing") : capSub(t("controls.recordSub"))} busy={capturing === "record"} disabled={capMode !== "show" || !!capturing}
                skeleton={capMode === "skeleton"} icon={<RecordIcon />} toggleLabel={`${t("controls.record")} (R)`} onToggle={startRecord} />
            )}
          </div>
          {capMode === "show" && <p className="ctl-cap-hint">{t("controls.captureHint")}</p>}
        </section>
      )}
      <section className="ctl-group" aria-labelledby="ctl-g-display">
        <h3 className="ctl-sub" id="ctl-g-display">{t("controls.groupDisplay")}</h3>
        <SoundCard audio={audio} ov={ov} run={exec} showApps={showApps}
          lead={display.status === "ok" && display.brightness !== null ? <BrightnessRow value={display.brightness} ov={ov} run={exec} /> : undefined} />
      </section>
      <p className="ctl-keys" title={t("controls.keysHint")}>{t("controls.keysHint")}</p>
    </div>
  );
}

import type { Key } from "../i18n";
import { Group, Row, Toggle } from "../settings-ui";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/** Trang Cài đặt "Điều khiển & Gương" (Agent E): lật gương webcam, quét lại Wi-Fi, âm lượng từng ứng dụng. */
interface Feature { mirrorFlip: boolean; wifiScan: boolean; appVolumes: boolean }
const DEFAULTS: Feature = { mirrorFlip: true, wifiScan: true, appVolumes: true };

function ControlsSettings({ settings, t: tk, setFeature }: SettingsTabProps) {
  const t = (k: string) => tk(k as Key);
  const f: Feature = { ...DEFAULTS, ...(settings.features.controls as Partial<Feature> | undefined) };
  const moduleOn = (settings.modules as Record<string, boolean> | undefined)?.controls === true;
  const set = (patch: Partial<Feature>) => void setFeature("controls", patch);

  return (
    <>
      {!moduleOn && <div className="ctl-s-banner" role="status">{t("controls.reason-module-off")}</div>}
      <Group title={t("controls.mirror")}>
        <Row title={t("controls.setMirrorFlip")} desc={t("controls.setMirrorFlipDesc")}>
          <Toggle on={f.mirrorFlip} onChange={(v) => set({ mirrorFlip: v })} disabled={!moduleOn} label={t("controls.setMirrorFlip")} />
        </Row>
      </Group>
      <Group title={t("controls.title")}>
        <Row title={t("controls.setWifiScan")} desc={t("controls.setWifiScanDesc")}>
          <Toggle on={f.wifiScan} onChange={(v) => set({ wifiScan: v })} disabled={!moduleOn} label={t("controls.setWifiScan")} />
        </Row>
        <Row title={t("controls.setAppVolumes")} desc={t("controls.setAppVolumesDesc")}>
          <Toggle on={f.appVolumes} onChange={(v) => set({ appVolumes: v })} disabled={!moduleOn} label={t("controls.setAppVolumes")} />
        </Row>
      </Group>
      <p className="sd ctl-s-privacy">{t("controls.setPrivacy")}</p>
    </>
  );
}

export const tab: SettingsTabDef | null = { id: "controls", label: "controls.settingsTitle", icon: "sliders", c1: "#5ac8fa", c2: "#2f7de1", Component: ControlsSettings };

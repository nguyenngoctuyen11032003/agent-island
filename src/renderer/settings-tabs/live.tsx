import { useMemo } from "react";
import { DEFAULT_LA_SETTINGS, type LaConnectorId, type LaSettings } from "../../core/m9-types";
import type { Key } from "../i18n";
import { Icon } from "../icons";
import { CiSettings } from "../la-int/ci/CiSettings";
import { DownloadsSettings } from "../la-int/downloads/DownloadsSettings";
import { HaSettings } from "../la-int/ha";
import { JiraSettings } from "../la-int/jira";
import { LinearSettings } from "../la-int/linear";
import { ObsSettings } from "../la-int/obs";
import { LiveSettingsPage } from "../live/LiveSettingsPage";
import type { SettingsTabDef, SettingsTabProps } from "./types";

/** Trang Cài đặt › Live Activity (M9, Prompt 13): cổng + plugin + tích hợp mẫu. Mỗi vùng tự giữ chuỗi và kiểm tra của mình. */
type Raw = Record<string, unknown> | undefined;
const mixLa = (raw: Raw): LaSettings => {
  const r = (raw ?? {}) as Partial<LaSettings>;
  const i = (r.integrations ?? {}) as Partial<LaSettings["integrations"]>;
  const d = DEFAULT_LA_SETTINGS.integrations;
  return {
    ...DEFAULT_LA_SETTINGS, ...r,
    integrations: { ci: { ...d.ci, ...i.ci }, downloads: { ...d.downloads, ...i.downloads }, obs: { ...d.obs, ...i.obs }, ha: { ...d.ha, ...i.ha }, jira: { ...d.jira, ...i.jira }, linear: { ...d.linear, ...i.linear } },
  };
};

function LiveSettingsTab({ settings, lang, setFeature, setMsg }: SettingsTabProps) {
  const vi = lang === "vi";
  const la = useMemo(() => mixLa(settings.features?.la), [settings.features?.la]);
  // Gộp NÔNG theo namespace: luôn gửi cả nhóm `la`.
  const save = (next: LaSettings) => { void setFeature("la", next as unknown as Record<string, unknown>).catch(() => setMsg(vi ? "Không lưu được cài đặt Live Activity." : "Could not save the Live Activity settings.")); };
  const render = (id: LaConnectorId) => {
    const p = { vi, settings: la, onSettings: save };
    switch (id) {
      case "ci": return <CiSettings {...p} />;
      case "downloads": return <DownloadsSettings {...p} />;
      case "obs": return <ObsSettings {...p} />;
      case "ha": return <HaSettings {...p} />;
      case "jira": return <JiraSettings {...p} />;
      case "linear": return <LinearSettings {...p} />;
      default: return null;
    }
  };
  return <LiveSettingsPage vi={vi} settings={la} onSettings={save} renderConnectorSettings={render} />;
}

export const tab: SettingsTabDef = {
  id: "live",
  label: "live.s_title" as Key,
  icon: ({ size }) => <Icon name="live" size={size} />,
  c1: "var(--ai-accent)", c2: "var(--ai-accent)",
  Component: LiveSettingsTab,
};

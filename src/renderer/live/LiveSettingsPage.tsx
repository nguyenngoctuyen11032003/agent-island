import type { ReactNode } from "react";
import type { LaConnectorId, LaSettings } from "../../core/m9-types";
import type { LaBridge } from "./bridge";
import { ConnectorList } from "./ConnectorList";
import { LiveSettings } from "./LiveSettings";
import { PluginManager } from "./PluginManager";

export interface LiveSettingsPageProps {
  vi: boolean;
  settings: LaSettings;
  onSettings(next: LaSettings): void;
  /** KHE cài đặt từng tích hợp (la-int-*). */
  renderConnectorSettings?(id: LaConnectorId): ReactNode;
  bridge?: LaBridge;
}

/** Trang gộp sẵn cho người tích hợp: cổng + plugin + tích hợp. Có thể ráp riêng từng phần nếu muốn. */
export function LiveSettingsPage({ vi, settings, onSettings, renderConnectorSettings, bridge }: LiveSettingsPageProps) {
  return (
    <div className="lva-page">
      <LiveSettings vi={vi} settings={settings} onSettings={onSettings} bridge={bridge} />
      <PluginManager vi={vi} bridge={bridge} />
      <ConnectorList vi={vi} renderSettings={renderConnectorSettings} gateEnabled={settings.enabled} bridge={bridge} />
    </div>
  );
}
export default LiveSettingsPage;

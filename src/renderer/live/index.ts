// Giao diện Live Activity (M9, vùng la-ui). Người tích hợp: xem NOTES/la-ui.md (đăng ký tab, namespace i18n, trang Cài đặt, tín hiệu chia sẻ màn hình).
// CSS: src/renderer/styles/live.css (tự nạp bởi feature-styles; lớp tiền tố lva-). Chuỗi: i18n.ts (tự chứa vi + en).
export { LivePanel, LivePanelView, useSecondTicker, type LivePanelProps, type LivePanelViewProps, type PanelState } from "./LivePanel";
export { ActivityCard, type ActivityCardProps } from "./ActivityCard";
export { LiveIcon } from "./LiveIcon";
export { LiveSettings, LiveSettingsView, type LiveSettingsProps, type LiveSettingsViewProps } from "./LiveSettings";
export { PluginManager, PluginManagerView, type PluginManagerProps } from "./PluginManager";
export { ConnectorList, ConnectorListView, type ConnectorListProps } from "./ConnectorList";
export { LiveSettingsPage, type LiveSettingsPageProps } from "./LiveSettingsPage";
export { createLaBridge, type LaBridge, type BridgeResult } from "./bridge";
export { dict as liveDict, makeTl, useTl, type Tl, type TlKey } from "./i18n";
export { isMaskingContext, maskActivity, MASK, pillProgressPercent } from "./model";

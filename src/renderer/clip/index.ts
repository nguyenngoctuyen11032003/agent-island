// Lịch sử clipboard M8 (vùng tools-clip). Người tích hợp: xem NOTES/tools-clip.md (thay phần clipboard của ToolsTab, ráp ClipSettings vào Cài đặt › Công cụ).
export { ClipPanel, ClipPanelView, type ClipPanelProps, type ClipPanelViewProps } from "./ClipPanel";
export { ClipSettings, type ClipSettingsProps } from "./ClipSettings";
export { createClipApi, parseItems, parseStatus, type ClipApi, type ClipStatusView } from "./api";
export { clpDict, clpSetDict, makeTc, makeTs, useClp } from "./i18n";
export { clipState, previewText, ageLabel, addExcludedApp, normalizeAppInput, nearestTtl } from "./model";

// Giao diện Tập trung M8 (vùng tools-focus). Người tích hợp ghép <FocusPanel /> vào tab Công cụ và <FocusSettings /> vào Cài đặt › Công cụ; focus.css tự nạp.
export { FocusPanel, type FocusPanelProps } from "./FocusPanel";
export { FocusView, type FocusViewProps, type FocusSuggestion } from "./FocusView";
export { FocusSettings, FocusSettingsView, type FocusSettingsProps } from "./FocusSettings";
export { createFocusApi, type FocusApi } from "./api";
export { dict, makeTl, useFt, type FtKey, type Tl } from "./i18n";
export { fmtClock, fmtDuration, goalProgress, weekChart, parseAppsText } from "./model";

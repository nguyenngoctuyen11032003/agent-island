// Giao diện quy tắc quyền M6 (vùng M6-rules). Người tích hợp ghép vào Cài đặt › Agent: <PermSettings … /> hoặc từng phần.
export { PermRulesSection, type PermRulesSectionProps } from "./PermRulesSection";
export { DecisionLogSection, type DecisionLogSectionProps } from "./DecisionLogSection";
export { PermSettings, type PermSettingsProps } from "./PermSettings";
export { createPermApi, type PermApi } from "./api";
export { mergeLogSettings, mergeSafeList, type LogSettings } from "./model";
export { makeTp, type PermKey, type Tp } from "./i18n";

// Điểm vào của vùng M6-adapters (giao diện). Người tích hợp import từ đây (xem NOTES/agents-adapters.md).
export { AdaptersSection, AdaptersSectionView, type AdaptersViewProps } from "./AdaptersSection";
export { adaptersApi, type AdaptersApi } from "./client";
export { canUninstall, foundText, hookView, levelKey, limitationText, primaryAction, resultView, sanitizeStatuses } from "./model";

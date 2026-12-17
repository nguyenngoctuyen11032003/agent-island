// Lời nhắc M8 (vùng tools-remind). Người tích hợp: xem NOTES/tools-remind.md (đăng ký feature, i18n, ráp vào tab/Cài đặt).
export { RemindersPanel, type RemindersPanelProps } from "./RemindersPanel";
export { RemindersView, type RemindersViewProps } from "./RemindersView";
export { RemindSettings, type RemindSettingsProps } from "./RemindSettings";
export { createRmdApi, type RmdApi } from "./api";
export { makeTr, type Tr, type RemindKey } from "./i18n";
export { previewOf, rowOf, firedRowOf } from "./model";

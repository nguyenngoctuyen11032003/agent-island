// Điểm vào của vùng ui-pair-ui (Cài đặt › Điện thoại, 14.3). Người tích hợp import từ đây (xem NOTES/pairing-ui.md).
export { PhoneSectionLive, type PhoneSectionLiveProps } from "./PhoneSectionLive";
export { PhoneSectionView, ConfirmButton, QrCode, liveText, noticeText, type PhoneSectionViewProps } from "./PhoneView";
export { createPhoneStore, INITIAL_STATE, type PhoneStore, type PhoneUiState, type ErrorCode, type Notice } from "./store";
export { pairApi, type PairApi } from "./client";
export { default as phoneI18n, makeTr, trMaybe, fmt, type PhoneKey, type Tr } from "./i18n";
export * from "./model";
export { qrForUrl, qrMatrix, qrPath } from "./qr";

// Điểm vào của vùng M6-remote (giao diện). Người tích hợp import từ đây (xem NOTES/agents-remote.md).
export { RemoteSection, RemoteSectionView, SecretPanel, createErrorText, listenerText, type RemoteSectionViewProps, type RemoteSettingsValue } from "./RemoteSection";
export { createRemoteStore, lastSeenKey, type CreatedSecret, type RemoteStore, type RemoteUiState } from "./store";
export { remoteClient, type RemoteClient } from "./client";

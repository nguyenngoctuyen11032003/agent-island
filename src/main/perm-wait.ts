import type { PermissionBroker } from "./permissions";
import type { SessionStore } from "./store";

/**
 * Nối hàng đợi quyền với kho phiên để hai bên không bao giờ nói khác nhau:
 *  - yêu cầu còn trong hàng đợi → phiên luôn "Cần bạn" (công cụ song song, Stop của agent chính, tác vụ nền báo kết quả… không xóa được);
 *  - hook đóng kết nối vì bạn đã trả lời Ở TERMINAL → hết "Cần bạn" ngay (trước đây đợi tới khi lệnh chạy xong, có thể nửa tiếng).
 * Hết giờ giữ / bấm "Trả lời ở terminal" / đứt đường truyền tới môi trường từ xa: terminal vẫn đang hỏi, giữ nguyên "Cần bạn".
 * Gọi MỘT lần, sau khi đã gắn `broker.onChange` / `broker.onClosed` gốc.
 */
export function linkPermissionWaits(store: SessionStore, broker: PermissionBroker): void {
  store.heldPermissions = () => broker.list();
  const changed = broker.onChange;
  broker.onChange = () => { store.syncHeld(); changed(); };
  const closed = broker.onClosed;
  broker.onClosed = (v, reason) => {
    closed(v, reason);
    if (reason === "closed" && !v.envLabel) store.permissionResolved(v.sessionId, v.agentId ?? "");
  };
  const decided = broker.onDecided;
  broker.onDecided = (v, result, opts, by) => {
    if (result === "deny") store.permissionDenied(v);
    if (result !== "terminal") store.permissionResolved(v.sessionId, v.agentId ?? "");
    decided(v, result, opts, by);
  };
}

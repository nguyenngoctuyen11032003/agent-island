// Điểm vào của vùng M6-queue (hàng đợi yêu cầu quyền). Người tích hợp import từ đây (xem NOTES/agents-queue.md).
export { PermQueue, PermQueueView, Countdown, type PermQueueProps, type PermQueueViewProps } from "./PermQueue";
export { AlwaysPicker, AlwaysPickerView, DangerReasons, DangerReasonsView, GoneNote, PermMeta, PermMetaView, AGENT_NAMES } from "./PermParts";
export { decideBatchVia, decideVia, windowActions, type Invoke } from "./actions";
export {
  batchAllowable, batchDeniable, canAlways, categoryKey, clock, currentIndex, DEFAULT_ALWAYS, dangerCategories, eligibleFor, expiryState, initialUi, isBroad, navKey, normalizeChoice, onQueueKey,
  PERM_BATCH_MIN, reduceUi, remainingMs, runBatch, showBatch, sortQueue, SOON_MS,
  type BatchResult, type DecideOpts, type DecideResult, type ExpiryState, type OnDecide, type OnDecideBatch, type QueuedPerm, type QueueUi, type UiAction,
} from "./model";
export { fmt, makeTq, useTq, type PqKey, type Tq } from "./i18n";

import { UPDATE_ROLLBACK_AFTER_CRASHES } from "./m10-types";

/**
 * Sức khỏe sau cập nhật và quyết định quay về bản trước (hàm THUẦN: đồng hồ truyền vào, không đọc đĩa, không Electron).
 *
 * Thực tế NSIS: trình cài ĐÈ LÊN thư mục cài cũ nên KHÔNG thể giữ bản cũ "chạy được song song". Thay vào đó app giữ
 * THÔNG TIN + (nếu có) TỆP trình cài của bản trước, nhận từ manifest đã ký/đã băm, để cài lại bản đó khi cần:
 *   - `known`  = bản đã chạy khỏe ≥ UPDATE_HEALTHY_AFTER_MS gần nhất (kèm tệp trình cài đã giữ nếu bản đó cài qua app);
 *   - `pending`= bản vừa chạy trình cài, chưa được xác nhận khỏe.
 * Mỗi lần app khởi động ở bản `pending.to` mà lần chạy trước KHÔNG đóng sạch và chưa kịp "khỏe" = 1 lần crash/thoát bất thường.
 * Đủ UPDATE_ROLLBACK_AFTER_CRASHES lần liên tiếp → ĐỀ XUẤT quay về (người dùng phải đồng ý: không rollback âm thầm).
 * Ngoài phạm vi: app chết trước khi chạy tới mã JS (thiếu DLL, lỗi Fuses…) thì không đếm được.
 */

/** Một trình cài đã biết (định danh lấy từ manifest đã xác thực: url + sha256 + size). */
export interface InstallerRef {
  version: string;
  sha256: string;
  size: number;
  /** Nơi tải lại (https, thuộc danh sách miền cho phép). */
  url?: string;
  /** Tệp trình cài đã giữ cục bộ (nếu có). */
  file?: string;
}

export interface RollbackPending {
  from: string;
  to: string;
  /** Cách quay về `from`; null = không biết (bản `from` chưa từng được xác nhận) → chỉ báo lỗi và chỉ dẫn tải thủ công. */
  prev: InstallerRef | null;
  toRef: InstallerRef;
  startedAt: number;
  boots: number;
  /** Số lần liên tiếp khởi động mà lần trước không đóng sạch và chưa khỏe. */
  unclean: number;
  /** Thời điểm lần khởi động hiện tại bắt đầu; còn giá trị = chưa đóng sạch và chưa khỏe. */
  openBootAt?: number;
  /** Người dùng đã từ chối đề xuất (không hỏi lại cho lần cập nhật này). */
  declined?: boolean;
  /** Người dùng đã đồng ý quay về và trình cài bản trước đã được chạy. */
  rollingBack?: boolean;
}

export interface RollbackState { v: 1; known?: InstallerRef; pending?: RollbackPending }
export const EMPTY_ROLLBACK: RollbackState = Object.freeze({ v: 1 }) as RollbackState;

export type RollbackSource = "kept-file" | "redownload" | "manual";
export type BootDecision =
  | { action: "none"; reason: "no-pending" | "not-applied" | "foreign-version" | "first-boot" | "below-threshold" | "declined" | "rolling-back" }
  | { action: "offer-rollback"; crashes: number; from: string; to: string; prev: InstallerRef | null; source: RollbackSource };

/** Phiên bản dạng so sánh được: bỏ khoảng trắng và tiền tố `v` (manifest nhận "v1.2.3", app.getVersion() trả "1.2.3"). */
export const normVersion = (v: string): string => v.trim().replace(/^v(?=\d)/i, "");
const sameVersion = (a: string, b: string): boolean => normVersion(a) === normVersion(b);

const HEX64 = /^[0-9a-f]{64}$/;
function ref(raw: unknown): InstallerRef | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.version !== "string" || typeof r.sha256 !== "string" || !HEX64.test(r.sha256) || typeof r.size !== "number" || !Number.isSafeInteger(r.size) || r.size <= 0) return undefined;
  const o: InstallerRef = { version: normVersion(r.version).slice(0, 64), sha256: r.sha256, size: r.size };
  if (typeof r.url === "string" && r.url.length <= 2048) o.url = r.url;
  if (typeof r.file === "string" && r.file.length <= 1024) o.file = r.file;
  return o;
}
const int0 = (x: unknown) => (typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : 0);

/** Đọc trạng thái đã lưu; sai dạng → trạng thái rỗng (an toàn: không có gì để quay về). */
export function parseRollbackState(raw: unknown): RollbackState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { v: 1 };
  const r = raw as Record<string, unknown>;
  const out: RollbackState = { v: 1 };
  const known = ref(r.known);
  if (known) out.known = known;
  const p = r.pending as Record<string, unknown> | undefined;
  if (p && typeof p === "object") {
    const toRef = ref(p.toRef);
    if (typeof p.from === "string" && typeof p.to === "string" && toRef) {
      out.pending = {
        from: normVersion(p.from).slice(0, 64), to: normVersion(p.to).slice(0, 64), prev: ref(p.prev) ?? null, toRef,
        startedAt: int0(p.startedAt), boots: int0(p.boots), unclean: int0(p.unclean),
        ...(typeof p.openBootAt === "number" && p.openBootAt > 0 ? { openBootAt: p.openBootAt } : {}),
        ...(p.declined === true ? { declined: true } : {}),
        ...(p.rollingBack === true ? { rollingBack: true } : {}),
      };
    }
  }
  return out;
}

/** Ghi nhận bản đang chạy (đã xác thực qua manifest "cùng phiên bản") làm điểm quay về nếu chưa có. Không ghi đè tệp đã giữ. */
export function noteCurrent(state: RollbackState, current: InstallerRef): RollbackState {
  if (state.known && sameVersion(state.known.version, current.version)) return state; // cùng phiên bản (kể cả khác băm): giữ bản đã biết (đã từng chạy khỏe)
  return { ...state, known: { ...current, version: normVersion(current.version) } };
}

/** Ngay trước khi chạy trình cài: ghi bản ghi "đang cập nhật". `from` = phiên bản đang chạy. */
export function prepareInstall(state: RollbackState, o: { from: string; to: InstallerRef; now: number }): RollbackState {
  const prev = state.known && sameVersion(state.known.version, o.from) ? state.known : null;
  return {
    v: 1,
    ...(state.known ? { known: state.known } : {}),
    pending: { from: normVersion(o.from), to: normVersion(o.to.version), prev, toRef: { ...o.to, version: normVersion(o.to.version) }, startedAt: o.now, boots: 0, unclean: 0 },
  };
}

function sourceOf(prev: InstallerRef | null): RollbackSource {
  return prev?.file ? "kept-file" : prev?.url ? "redownload" : "manual";
}

/** Gọi MỖI LẦN app khởi động (bản đang chạy = `running`). */
export function onBoot(state: RollbackState, running: string, now: number): { state: RollbackState; decision: BootDecision } {
  const p = state.pending;
  if (!p) return { state, decision: { action: "none", reason: "no-pending" } };
  if (sameVersion(running, p.from)) {
    // Trình cài không áp dụng (người dùng hủy/lỗi) hoặc vừa quay về thành công: xóa bản ghi; quay về thành công thì bản trước thành `known`.
    const known = p.rollingBack && p.prev ? p.prev : state.known;
    const { pending: _drop, ...rest } = state;
    void _drop;
    return { state: { ...rest, ...(known ? { known } : {}) }, decision: { action: "none", reason: p.rollingBack ? "rolling-back" : "not-applied" } };
  }
  if (!sameVersion(running, p.to)) {
    const { pending: _drop, ...rest } = state;
    void _drop;
    return { state: rest, decision: { action: "none", reason: "foreign-version" } };
  }
  const unclean = p.openBootAt !== undefined ? p.unclean + 1 : p.unclean;
  const next: RollbackPending = { ...p, boots: p.boots + 1, unclean, openBootAt: now };
  const out: RollbackState = { ...state, pending: next };
  if (unclean >= UPDATE_ROLLBACK_AFTER_CRASHES && !p.declined) {
    return { state: out, decision: { action: "offer-rollback", crashes: unclean, from: p.from, to: p.to, prev: p.prev, source: sourceOf(p.prev) } };
  }
  const reason = p.declined ? "declined" : p.boots === 0 ? "first-boot" : "below-threshold";
  return { state: out, decision: { action: "none", reason } };
}

/** Thoát SẠCH (before-quit): lần chạy này không phải crash; chuỗi crash liên tiếp bị ngắt. */
export function onCleanExit(state: RollbackState): RollbackState {
  const p = state.pending;
  if (!p || p.openBootAt === undefined) return state;
  const { openBootAt: _o, ...rest } = p;
  void _o;
  return { ...state, pending: { ...rest, unclean: 0 } };
}

/** Phiên chạy đã sống ≥ UPDATE_HEALTHY_AFTER_MS ở bản mới: xác nhận khỏe, xóa bản ghi, bản mới thành `known`. */
export function onHealthy(state: RollbackState, running: string): { state: RollbackState; promoted?: InstallerRef } {
  const p = state.pending;
  if (!p || !sameVersion(running, p.to)) return { state };
  return { state: { v: 1, known: p.toRef }, promoted: p.toRef };
}

/** Người dùng đồng ý quay về (trình cài bản trước sắp/đã được chạy). */
export function onRollbackAccepted(state: RollbackState): RollbackState {
  return state.pending ? { ...state, pending: { ...state.pending, rollingBack: true } } : state;
}
/** Người dùng từ chối đề xuất: không hỏi lại cho lần cập nhật này. */
export function onRollbackDeclined(state: RollbackState): RollbackState {
  return state.pending ? { ...state, pending: { ...state.pending, declined: true } } : state;
}

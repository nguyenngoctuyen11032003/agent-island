import { UPDATE_MAX_VALIDITY_DAYS } from "./m10-types";
import { parseIsoUtc, type UpdateManifest } from "./update-verify";

/**
 * Chính sách thời gian/thứ tự cho manifest v2 (hàm THUẦN: đồng hồ, trạng thái đã thấy truyền vào, không đọc đĩa/mạng).
 *  - chống đóng băng: hết `expiresAt` thì từ chối; `expiresAt` quá xa (> UPDATE_MAX_VALIDITY_DAYS sau `releasedAt`) cũng từ chối;
 *  - chống phát lại: nhớ `seq` cao nhất đã THẤY và đã XÁC THỰC cho từng khóa (chính/phụ), từ chối seq cũ hơn;
 *  - chống hạ cấp lược đồ: đã thấy v2 (hoặc bản build đòi v2) thì không nhận v1 nữa;
 *  - đồng hồ máy lệch quá nhiều (so với máy chủ hoặc so với lần xác thực trước) → báo lỗi riêng, không âm thầm chấp nhận.
 */

export const UPDATE_CLOCK_SKEW_MS = 24 * 3_600_000;
const DAY_MS = 86_400_000;

export type KeySlot = "primary" | "backup";
export type PolicyCode = "expired" | "bad-validity" | "clock-skew" | "replay" | "scheme-downgrade";
export interface PolicyFailure { code: PolicyCode; message: string }

export interface SeenEntry { seq: number; version: string; sha256: string }
export interface UpdateSeenState {
  v: 1;
  /** Lược đồ cao nhất từng xác thực được (2 → không nhận v1 nữa). */
  maxScheme: 1 | 2;
  /** seq cao nhất đã thấy + đã xác thực, TÁCH THEO KHÓA: seq "đầu độc" của khóa bị lộ không chặn được khóa kia. */
  seen: Partial<Record<KeySlot, SeenEntry>>;
  /** Khóa đã bị thu hồi: sau khi chấp nhận một bản ký bằng khóa PHỤ, app thôi tin khóa CHÍNH (xem SIGNING.md, mục xoay khóa). */
  retired: KeySlot[];
  /** Mốc đồng hồ lớn nhất từng thấy lúc xác thực (phát hiện đồng hồ bị chỉnh lùi). */
  maxNow: number;
}

export const EMPTY_SEEN: UpdateSeenState = Object.freeze({ v: 1, maxScheme: 1, seen: {}, retired: [], maxNow: 0 }) as UpdateSeenState;

function entry(raw: unknown): SeenEntry | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.seq !== "number" || !Number.isSafeInteger(r.seq) || r.seq < 1 || typeof r.version !== "string" || typeof r.sha256 !== "string") return undefined;
  return { seq: r.seq, version: r.version.slice(0, 64), sha256: r.sha256.slice(0, 64) };
}

/** Đọc trạng thái từ JSON đã lưu; hỏng/lạ → bản rỗng (ghi nhận ở lớp gọi). */
export function parseSeenState(raw: unknown): UpdateSeenState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...EMPTY_SEEN, seen: {}, retired: [] };
  const r = raw as Record<string, unknown>;
  const seenRaw = (r.seen && typeof r.seen === "object" ? r.seen : {}) as Record<string, unknown>;
  const seen: UpdateSeenState["seen"] = {};
  const p = entry(seenRaw.primary), b = entry(seenRaw.backup);
  if (p) seen.primary = p;
  if (b) seen.backup = b;
  const retired = Array.isArray(r.retired) ? (r.retired.filter((x) => x === "primary" || x === "backup") as KeySlot[]) : [];
  return {
    v: 1,
    maxScheme: r.maxScheme === 2 ? 2 : 1,
    seen,
    retired: [...new Set(retired)],
    maxNow: typeof r.maxNow === "number" && Number.isFinite(r.maxNow) && r.maxNow > 0 ? r.maxNow : 0,
  };
}

/** Lược đồ có được nhận không? (chỉ gọi khi chữ ký đã được yêu cầu/đã xác thực) */
export function checkSchemeAllowed(state: UpdateSeenState, scheme: 1 | 2, minScheme: 1 | 2 = 1): PolicyFailure | null {
  if (scheme === 1 && minScheme === 2) return { code: "scheme-downgrade", message: "Bản app này chỉ nhận manifest lược đồ v2 (đã ký seq/hạn dùng); manifest lược đồ cũ v1 bị từ chối" };
  if (scheme === 1 && state.maxScheme === 2) return { code: "scheme-downgrade", message: "App đã từng nhận manifest v2 nên không nhận lại lược đồ cũ v1 (nghi bị hạ cấp lược đồ để bỏ qua seq/hạn dùng)" };
  return null;
}

export interface ValidityInput { now: number; /** Giờ máy chủ (header Date) nếu có. */ serverNow?: number | null; maxNow?: number }

/** Hạn dùng + đồng hồ của manifest v2 (đã parse: releasedAt/expiresAt hợp lệ). */
export function checkValidity(m: Pick<UpdateManifest, "releasedAt" | "expiresAt">, o: ValidityInput): PolicyFailure | null {
  const rel = parseIsoUtc(m.releasedAt), exp = parseIsoUtc(m.expiresAt);
  if (rel === null || exp === null) return { code: "bad-validity", message: "Manifest v2 thiếu releasedAt/expiresAt hợp lệ" };
  if (exp <= rel) return { code: "bad-validity", message: "Hạn dùng (expiresAt) không sau ngày phát hành (releasedAt)" };
  if (exp - rel > UPDATE_MAX_VALIDITY_DAYS * DAY_MS) return { code: "bad-validity", message: `Hạn dùng quá xa: lớn hơn ${UPDATE_MAX_VALIDITY_DAYS} ngày sau ngày phát hành` };
  // Đồng hồ không đáng tin thì kết luận "hết hạn/chưa hết hạn" cũng vô nghĩa: báo lỗi đồng hồ trước.
  if (o.serverNow != null && Math.abs(o.now - o.serverNow) > UPDATE_CLOCK_SKEW_MS) return { code: "clock-skew", message: "Đồng hồ máy lệch hơn 1 ngày so với máy chủ cập nhật: hãy chỉnh lại ngày giờ rồi kiểm tra lại" };
  if (o.maxNow && o.now + UPDATE_CLOCK_SKEW_MS < o.maxNow) return { code: "clock-skew", message: "Đồng hồ máy bị chỉnh lùi so với lần kiểm tra trước: hãy chỉnh lại ngày giờ rồi kiểm tra lại" };
  if (rel > o.now + UPDATE_CLOCK_SKEW_MS) return { code: "clock-skew", message: "Ngày phát hành của bản cập nhật nằm ở tương lai quá 1 ngày: đồng hồ máy đang chậm, hãy chỉnh lại ngày giờ" };
  if (o.now >= exp) return { code: "expired", message: "Manifest cập nhật đã hết hạn (expiresAt): có thể máy chủ đang giữ lại bản cũ, hoặc nhà phát hành chưa làm mới. Không cập nhật từ manifest này" };
  return null;
}

/** seq phải ≥ seq đã thấy của khóa đó; bằng nhau chỉ khi cùng đúng bản (cùng version + sha256). `reinstall` = người dùng tự chọn cài lại. */
export function checkReplay(state: UpdateSeenState, slot: KeySlot, m: Pick<UpdateManifest, "seq" | "version" | "sha256">, reinstall = false): PolicyFailure | null {
  const e = state.seen[slot];
  if (!e || reinstall) return null;
  const seq = m.seq ?? 0;
  if (seq < e.seq) return { code: "replay", message: `Manifest cũ bị phát lại: seq ${seq} thấp hơn seq ${e.seq} đã thấy` };
  if (seq === e.seq && (m.version !== e.version || m.sha256 !== e.sha256)) return { code: "replay", message: `Hai manifest khác nhau mang cùng seq ${seq}: từ chối (nghi phát lại/giả mạo)` };
  return null;
}

/** Ghi nhận manifest v2 đã xác thực (đã qua checkValidity + checkReplay). Trả trạng thái MỚI, không sửa trạng thái cũ. */
export function commitSeen(state: UpdateSeenState, slot: KeySlot, m: Pick<UpdateManifest, "seq" | "version" | "sha256">, now: number): UpdateSeenState {
  const prev = state.seen[slot];
  const seq = m.seq ?? 0;
  const next: SeenEntry = prev && prev.seq > seq ? prev : { seq, version: m.version, sha256: m.sha256 };
  const retired: KeySlot[] = slot === "backup" && !state.retired.includes("primary") ? [...state.retired, "primary"] : state.retired;
  return { v: 1, maxScheme: 2, seen: { ...state.seen, [slot]: next }, retired, maxNow: Math.max(state.maxNow, now) };
}

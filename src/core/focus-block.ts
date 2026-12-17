/**
 * Chặn THÔNG BÁO theo ứng dụng khi đang tập trung (M8, Prompt 12.2). Lõi thuần, test: tests/focus/block.test.ts.
 * Nguyên tắc: CHỈ quyết định có chặn một thông báo hay không. Không bao giờ đóng/khóa/ẩn ứng dụng nào của người dùng.
 * Mặc định danh sách rỗng = không chặn gì (ngoài Không làm phiền chung của module Pomodoro nếu `muteNotifications` bật).
 */
import type { FocusPhase, FocusSettings } from "./m8-types";

/** Phần trạng thái mà các hàm dưới cần: người tích hợp chỉ cần `phase` (từ data.pomodoro.mode hoặc FocusSessionState). */
export interface FocusLike { phase: FocusPhase; blockedApps?: readonly string[] }

/**
 * Tên tiến trình chuẩn hóa để so khớp: bỏ đường dẫn, chữ thường, bỏ `.exe` ("C:\\Apps\\Slack.EXE" → "slack").
 * Chuỗi không phải tên (rỗng, không phải chuỗi) → "".
 */
export function normalizeApp(name: unknown): string {
  if (typeof name !== "string") return "";
  const base = name.trim().split(/[\\/]/).pop() ?? "";
  return base.trim().toLowerCase().replace(/\.exe$/, "").trim();
}

/** Chuẩn hóa danh sách người dùng nhập: bỏ rỗng, bỏ trùng, giữ thứ tự, tối đa 64 mục. */
export function normalizeAppList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const v of list) {
    const n = normalizeApp(v);
    if (n && n.length <= 80 && !out.includes(n)) out.push(n);
    if (out.length >= 64) break;
  }
  return out;
}

/** Đang trong phiên tập trung (không tính giờ nghỉ). Dùng làm chỉ báo "đang focus" cho hồ sơ ngữ cảnh. */
export const isFocusing = (s: Pick<FocusLike, "phase">): boolean => s.phase === "focus";

/**
 * Có nên NUỐT thông báo từ `sourceApp` không. `sourceApp` có thể là một tên hoặc nhiều ứng viên (tên hiển thị, AUMID, tên tiến trình):
 * khớp nếu BẤT KỲ ứng viên nào trùng (sau chuẩn hóa, có/không `.exe`, không phân biệt hoa thường) với mục trong danh sách chặn.
 * Danh sách lấy từ `state.blockedApps` (đã gồm chỉnh sửa theo phiên), nếu không có thì từ `settings.blockApps`.
 */
export function shouldSuppressNotification(
  state: FocusLike,
  settings: Pick<FocusSettings, "enabled"> & Partial<Pick<FocusSettings, "blockApps">>,
  sourceApp: string | readonly string[] | undefined | null,
): boolean {
  if (!settings.enabled || !isFocusing(state)) return false;
  const list = normalizeAppList(state.blockedApps ?? settings.blockApps ?? []);
  if (!list.length) return false;
  const cands = (Array.isArray(sourceApp) ? sourceApp : [sourceApp]).map(normalizeApp).filter(Boolean);
  return cands.some((c) => list.includes(c));
}

/**
 * Phiên tập trung có yêu cầu Không làm phiền chung (mọi thông báo, ngoại trừ ưu tiên VIP) không.
 * Không xét `enabled`: Pomodoro cũ (không qua Focus session) vẫn luôn bật Không làm phiền khi tập trung như trước đây.
 */
export const wantsGlobalMute = (state: Pick<FocusLike, "phase">, settings: Pick<FocusSettings, "muteNotifications">): boolean =>
  settings.muteNotifications && isFocusing(state);

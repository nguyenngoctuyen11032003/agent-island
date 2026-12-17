/**
 * Bản tóm tắt sau hồ sơ (aftercare, Prompt mục 8.3). Thuần: không I/O, không đồng hồ.
 */
import type { Aftercare, AftercareCard, BuiltinPrimaryId, ProfilePolicy, ProfileState } from "./profile-types";
import { POLICY_TABLE } from "./profile-policy";

/** Khoảng ngắn hơn mức này không đáng tóm tắt. */
export const AFTERCARE_MIN_MS = 60_000;

export interface InboxStats {
  /** Số tin vào hộp thư trong khoảng hồ sơ. */
  total: number;
  /** Trong đó số tin quan trọng. */
  important: number;
}
export interface AftercareOptions {
  /** Chính sách của hồ sơ đã kết thúc (đã vá/hợp); thiếu thì lấy bảng 8.3 theo id. */
  policy?: Pick<ProfilePolicy, "aftercare">;
  /** Bản "morning" của hồ sơ Ngủ: true khi đã sang buổi sáng (người tích hợp tính theo giờ máy), dựng cả khi không có tin. */
  morning?: boolean;
}

/**
 * Dựng thẻ tóm tắt cho hồ sơ vừa kết thúc. Trả null khi: aftercare "none", khoảng ngắn hơn 60 giây, hoặc không có tin nào
 * (riêng "morning" vẫn dựng khi `opts.morning` đúng). id ổn định `<profile>-<from>` để không tạo trùng.
 */
export function buildAftercare(ended: NonNullable<ProfileState["ended"]>, inboxStats: InboxStats, opts: AftercareOptions = {}): AftercareCard | null {
  const kind: Aftercare = opts.policy?.aftercare ?? (POLICY_TABLE[ended.id as BuiltinPrimaryId]?.aftercare ?? "none");
  if (kind === "none") return null;
  if (!(ended.to - ended.from >= AFTERCARE_MIN_MS)) return null;
  const total = Math.max(0, Math.floor(inboxStats.total));
  const important = Math.min(total, Math.max(0, Math.floor(inboxStats.important)));
  if (total < 1 && !(kind === "morning" && opts.morning === true)) return null;
  return { id: `${ended.id}-${ended.from}`, profile: ended.id, kind, from: ended.from, to: ended.to, total, important, dismissed: false };
}

/** Khóa i18n cho tiêu đề thẻ ("Tóm tắt sau họp"…); người tích hợp dịch. */
export function cardTitleKey(card: Pick<AftercareCard, "kind">): string {
  return `profile.aftercare.${card.kind}.title`;
}

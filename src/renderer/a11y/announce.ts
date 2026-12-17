import { liveMessage, type LiveData, type LiveKind, type LiveLang, type Politeness } from "./live-message";

/** Hàm đọc của vùng aria-live (chính là giá trị `useLiveRegion()` của design/live.tsx). */
export type Say = (msg: string, politeness?: Politeness) => void;
export interface AnnounceOpts { lang: LiveLang; privacy?: boolean }

/** Đọc một sự kiện đã chuẩn hóa. Trả về chuỗi đã đọc (hoặc null) để test/ghi nhật ký. */
export function announce(say: Say, kind: LiveKind, data: LiveData, opts: AnnounceOpts): string | null {
  const m = liveMessage(kind, { ...data, privacy: opts.privacy || data.privacy }, opts.lang);
  if (!m) return null;
  say(m.text, m.politeness);
  return m.text;
}

/** Yêu cầu quyền = assertive. Không bao giờ truyền nội dung lệnh vào đây (chỉ tên agent/công cụ). */
export function announceForPermission(say: Say, data: Pick<LiveData, "agent" | "tool" | "dangerous" | "pending">, opts: AnnounceOpts): string | null {
  return announce(say, "permission", data, opts);
}

/** Tin nhắn thường = polite; chế độ riêng tư thì chỉ báo "có tin mới". */
export function announceForMessage(say: Say, data: Pick<LiveData, "from" | "text">, opts: AnnounceOpts): string | null {
  return announce(say, "message", data, opts);
}

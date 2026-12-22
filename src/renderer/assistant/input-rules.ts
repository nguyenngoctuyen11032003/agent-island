/** Gửi thất bại: trả câu đã gửi về ô nhập, giữ cả phần người dùng gõ thêm trong lúc chờ. */
export const mergeDraft = (cur: string, sent: string): string => (!cur.trim() || cur.trim() === sent ? sent : `${sent}\n${cur}`);

/**
 * Tin cần đọc to: tin đang trả lời; nếu không có (tin tới và xong/lỗi trong CÙNG một khung hình: báo cáo việc giao, lỗi tức thì)
 * thì tin cuối vừa tới qua luồng sự kiện.
 */
export const pickSpeechId = (activeId: string | null, last: { id: string } | undefined, fresh: ReadonlySet<string>): string | null =>
  activeId ?? (last && fresh.has(last.id) ? last.id : null);

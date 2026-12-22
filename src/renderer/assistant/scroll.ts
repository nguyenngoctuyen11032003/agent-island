/** Khoảng cách (px) tính là "đang ở cuối": trong khoảng này tin mới sẽ tự kéo khung xuống theo. */
export const STICK_PX = 48;

/** Khung cuộn có đang ở (gần) đáy không. Chỉ khi đó mới tự bám đáy lúc có chữ mới; người dùng đã cuộn lên đọc thì để yên. */
export const nearBottom = (scrollHeight: number, scrollTop: number, clientHeight: number, slack = STICK_PX): boolean =>
  scrollHeight - scrollTop - clientHeight < slack;

/**
 * Có còn bám đáy sau một sự kiện cuộn không. Vị trí đi LÊN = người dùng đang đọc lại (kể cả nhích vài px trong vùng STICK_PX,
 * nếu không lô chữ kế tiếp kéo ngược về đáy); chỉ bám lại khi chạm đáy. `lastTop` = scrollTop ở sự kiện trước.
 */
export function stickAfterScroll(stick: boolean, lastTop: number, m: { scrollHeight: number; scrollTop: number; clientHeight: number }): boolean {
  if (nearBottom(m.scrollHeight, m.scrollTop, m.clientHeight, 2)) return true;
  if (m.scrollTop < lastTop) return false;
  return stick && nearBottom(m.scrollHeight, m.scrollTop, m.clientHeight);
}

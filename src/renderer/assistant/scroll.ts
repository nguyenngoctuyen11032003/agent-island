/** Khoảng cách (px) tính là "đang ở cuối": trong khoảng này tin mới sẽ tự kéo khung xuống theo. */
export const STICK_PX = 48;

/** Khung cuộn có đang ở (gần) đáy không. Chỉ khi đó mới tự bám đáy lúc có chữ mới; người dùng đã cuộn lên đọc thì để yên. */
export const nearBottom = (scrollHeight: number, scrollTop: number, clientHeight: number, slack = STICK_PX): boolean =>
  scrollHeight - scrollTop - clientHeight < slack;

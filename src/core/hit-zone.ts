/**
 * Vùng chuột của island (hàm thuần). Vào và ra dùng hai hình chữ nhật khác nhau (hysteresis, A1-03):
 *  - Vào: mở tới mép trên màn hình (khoảng marginTop phía trên island cũng tính, theo định luật Fitts), nới 4 px ba cạnh còn lại.
 *  - Ra: rộng hơn (nới thêm), để chuột lệch vài px khi đang dùng không làm island thu nhầm.
 */
export interface HitRect { left: number; right: number; top: number; bottom: number }
export const HIT_ENTER_PAD = 4;
export const HIT_EXIT_PAD = 14;

export function insideIsland(r: HitRect, x: number, y: number, wasInside: boolean, zone?: { widthPx: number; heightPx: number }): boolean {
  const pad = wasInside ? HIT_EXIT_PAD : HIT_ENTER_PAD;
  // Vùng nóng ở mép trên (Cài đặt): rộng hơn viên thuốc thì rê vào đó cũng tính, canh giữa theo island.
  if (zone && y <= zone.heightPx + (wasInside ? HIT_EXIT_PAD : 0) && Math.abs(x - (r.left + r.right) / 2) <= zone.widthPx / 2 + (wasInside ? HIT_EXIT_PAD : 0)) return true;
  // Cạnh trên: luôn mở tới mép màn hình (y < top vẫn là "trong"); các cạnh khác nới theo pad.
  return x >= r.left - pad && x <= r.right + pad && y <= r.bottom + pad;
}

/**
 * Vị trí màn hình của một sự kiện chuột. mouseMove do main bơm mà thiếu globalX/globalY có screenX = screenY = 0: khi đó suy từ
 * toạ độ trong cửa sổ, nếu không phép xét lại lúc bung (App.tsx) coi con trỏ đang đứng trên island là đã ra ngoài.
 */
export function screenPoint(e: { screenX: number; screenY: number; clientX: number; clientY: number }, win: { screenX: number; screenY: number }): { sx: number; sy: number } {
  return e.screenX === 0 && e.screenY === 0 ? { sx: win.screenX + e.clientX, sy: win.screenY + e.clientY } : { sx: e.screenX, sy: e.screenY };
}

/**
 * Cửa sổ island có nên bắt chuột không. `capture` false = viên thuốc "bấm xuyên qua": cú bấm xuống cửa sổ bên dưới, trừ khi con trỏ đang
 * trên một điều khiển của viên thuốc (ô nút nhạc) — nút đã hiện ra thì phải bấm được.
 */
export const wantMouse = (inside: boolean, capture: boolean, overControl: boolean): boolean => inside && (capture || overControl);

/**
 * `mouseout` có `relatedTarget === null` là "chuột rời cửa sổ" CHỈ khi con trỏ thật sự ở mép/ngoài cửa sổ. Khi island đổi
 * `setIgnoreMouseEvents` (xuyên chuột ↔ bắt chuột) Chromium phát thêm `mouseout`(null) + `mouseleave` GIẢ ngay sau đó (~3 ms) dù con trỏ
 * vẫn nằm giữa island, toạ độ là điểm vừa di chuột: coi là "rời" thì island:hit nhảy false ngay sau khi vừa true, lặp ở MỖI lần di chuột
 * (đo ở NOTES/i-hover.md): cú bấm rơi vào lúc xuyên chuột, đếm giờ rê-để-bung bị huỷ liên tục.
 * Rời thật thì toạ độ đã chạm/vượt mép khung nhìn (`slack` px dung sai); rời nhanh qua mép mà không đủ sự kiện thì tiến trình chính
 * báo `pointer-out` (pointer-watch) bù lại.
 */
export interface LeaveEvt { relatedTarget: unknown; clientX: number; clientY: number }
export function isWindowExit(e: LeaveEvt, viewW: number, viewH: number, slack = 1): boolean {
  if (e.relatedTarget !== null) return false;
  // Cạnh trên: con trỏ dán mép trên màn hình (y = 0) là CÒN trong island (định luật Fitts, xem insideIsland): chỉ tính là rời khi đã vượt hẳn (y < 0).
  return e.clientX <= slack || e.clientX >= viewW - slack || e.clientY >= viewH - slack || e.clientY < 0;
}

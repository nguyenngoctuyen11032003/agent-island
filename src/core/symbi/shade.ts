// Menu Start, Tìm kiếm, bảng thông báo nằm trên mọi cửa sổ thường nên thú cưng không vẽ đè được: con trỏ tới đó thì né đi, trả con trỏ Windows.
// Chỉ quyết định lúc nào né và lúc nào về. Thuần, giờ (ms) do người gọi đưa vào.
export interface Shade {
  /** con trỏ vừa vào (true) hoặc vừa ra khỏi vùng */
  over(on: boolean, t: number): void;
  /** đang phải né */
  shut(t: number): boolean;
  /** còn bao lâu (ms) thì về: 0 = không phải né, null = còn ở trong vùng nên chưa biết */
  wait(t: number): number | null;
}
/** ra khỏi vùng chừng này ms mới về, để lướt qua lướt lại mép không nhấp nháy; vào thì né ngay */
export const SHADE_BACK = 150;

export function createShade(): Shade {
  let inside = false, left = -Infinity;
  const wait = (t: number) => (inside ? null : Math.max(0, left + SHADE_BACK - t));
  return { over(on, t) { if (inside && !on) left = t; inside = on; }, shut: (t) => wait(t) !== 0, wait };
}

/**
 * Lá chắn chống tự bấm trúng: trợ lý gửi chuột thật và bong bóng chat không có trong ảnh chụp của nó, nên trước mỗi điểm sắp chạm,
 * cửa sổ island (nếu điểm nằm trong khung) được cho chuột xuyên qua; xong thao tác thì trả lại. Chỉ bật, không tự tắt giữa hai điểm của một cú kéo.
 * THUẦN (mọi thứ của hệ điều hành truyền vào).
 */
import type { Pt, Rect } from "../../core/cu";
import type { ShieldPort } from "./service";

/** Nới quanh khung cửa sổ (DIP): sai số làm tròn DPI. */
export const SHIELD_PAD = 6;
/** Cú bấm đã gửi còn đang trên đường tới hàng đợi của Windows: trả chuột lại trễ một nhịp. */
export const SHIELD_RELEASE_MS = 150;

export interface ShieldEnv {
  /** Khung nhận chuột của cửa sổ (DIP); null = không hiện. */
  bounds(): Rect | null;
  toDip(p: Pt): Pt;
  /** Con trỏ chuột (DIP). */
  cursor(): Pt;
  set(on: boolean): void;
  setTimeout(f: () => void, ms: number): unknown;
  clearTimeout(h: unknown): void;
}

export function createShield(env: ShieldEnv): ShieldPort {
  let on = false;
  let timer: unknown = null;
  const cancel = (): void => { if (timer !== null) env.clearTimeout(timer); timer = null; };
  return {
    arm(p) {
      cancel();
      const b = env.bounds();
      if (!b) return;
      const at = p ? env.toDip(p) : env.cursor();
      if (at.x < b.x - SHIELD_PAD || at.y < b.y - SHIELD_PAD || at.x >= b.x + b.width + SHIELD_PAD || at.y >= b.y + b.height + SHIELD_PAD) return;
      on = true;
      env.set(true);
    },
    release() {
      if (!on || timer !== null) return;
      timer = env.setTimeout(() => { timer = null; on = false; env.set(false); }, SHIELD_RELEASE_MS);
    },
  };
}

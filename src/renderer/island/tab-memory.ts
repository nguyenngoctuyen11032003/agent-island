/**
 * Trí nhớ vị trí cuộn theo từng trang của khung bung. Sống ngoài cây React nên không mất khi Expanded bị gỡ lúc island thu gọn:
 * bung lại trong thời gian ân hạn thì về đúng chỗ đang đọc; quá hạn thì quên hết (mọi trang mở lại từ đầu, như trước đây).
 * Thuần (thời gian do bên gọi truyền vào), có test.
 */

/** Ân hạn sau khi thu gọn (ms). App.tsx dùng cùng hằng này để giữ tab đang xem trước khi đưa về trang chủ. */
export const TAB_GRACE_MS = 15_000;

export interface TabMemory {
  /** Vị trí cuộn đã nhớ của trang (chưa có: 0). */
  get(key: string): number;
  set(key: string, top: number): void;
  /** Khung bung vừa bị gỡ (island thu gọn): bắt đầu tính ân hạn. */
  leave(now: number): void;
  /** Khung bung vừa dựng lại. Còn trong ân hạn (hoặc chưa từng thu): giữ nguyên và trả `true`; quá hạn: xóa hết và trả `false`. */
  resume(now: number): boolean;
  clear(): void;
}

export function createTabMemory(graceMs: number = TAB_GRACE_MS): TabMemory {
  const tops = new Map<string, number>();
  let leftAt: number | null = null;
  return {
    get: (key) => tops.get(key) ?? 0,
    set: (key, top) => { if (Number.isFinite(top) && top > 0) tops.set(key, top); else tops.delete(key); },
    leave: (now) => { leftAt = now; },
    resume: (now) => {
      const fresh = leftAt === null || now - leftAt <= graceMs;
      leftAt = null;
      if (!fresh) tops.clear();
      return fresh;
    },
    clear: () => { tops.clear(); leftAt = null; },
  };
}

/** Một island chỉ có một khung bung: dùng chung một trí nhớ. */
export const tabMemory = createTabMemory();

/**
 * Ghi nhớ các toast Windows do CHÍNH island vừa yêu cầu gỡ (lệnh `remove:`). Khi tiến trình đọc báo `gone` cho các id đó,
 * hộp thư không được coi là "người dùng đã đọc ở nơi khác" (A3-04). Mục nhớ hết hạn sau `ttlMs` để id Windows tái dùng không bị nuốt nhầm.
 */
export function createSelfRemoved(now: () => number = Date.now, ttlMs = 30_000) {
  const m = new Map<number, number>();
  const prune = () => { const t = now(); for (const [k, v] of m) if (v <= t) m.delete(k); };
  return {
    mark(winId: number): void { prune(); m.set(winId, now() + ttlMs); },
    /** Bỏ các id do chính mình gỡ (và quên chúng); trả phần còn lại = do người dùng/app khác gỡ. */
    filterGone(ids: number[]): number[] {
      prune();
      return ids.filter((i) => !m.delete(i));
    },
    size: () => m.size,
  };
}

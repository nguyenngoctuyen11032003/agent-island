/**
 * Giới hạn tần suất (cửa sổ trượt 1 giây) và đo độ dài UTF-8 an toàn. Lõi thuần: đồng hồ luôn do người gọi truyền vào,
 * không timer ngầm. Khóa là chuỗi bất kỳ (kể cả "__proto__"): dùng Map nên không đụng prototype.
 */

/** Độ dài UTF-8 (byte) của chuỗi. Ký tự thay thế đơn (surrogate lẻ) tính 3 byte như TextEncoder. Không ném với mọi chuỗi. */
export function byteLength(s: string): number {
  if (typeof s !== "string") return 0;
  let n = 0;
  const len = s.length;
  for (let i = 0; i < len; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < len) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { n += 4; i++; } else n += 3;
    } else n += 3;
  }
  return n;
}

export interface LaRateLimiterOpts {
  /** Số lần tối đa trong 1 giây (cửa sổ trượt). */
  perSec: number;
  /** Số khóa tối đa giữ trong bộ nhớ (mặc định 1024); đầy thì dọn khóa cũ, rồi bỏ khóa cũ nhất. */
  maxKeys?: number;
}
export type LaTake = { ok: true } | { ok: false; retryAfterSec: number };
export interface LaRateLimiter {
  take(key: string, now: number): LaTake;
  forget(key: string): void;
  size(): number;
}

const WINDOW_MS = 1000;

export function createRateLimiter(opts: LaRateLimiterOpts): LaRateLimiter {
  const perSec = Number.isFinite(opts.perSec) ? Math.max(1, Math.floor(opts.perSec)) : 1;
  const maxKeys = opts.maxKeys !== undefined && Number.isFinite(opts.maxKeys) ? Math.max(1, Math.floor(opts.maxKeys)) : 1024;
  const hits = new Map<string, number[]>();

  const prune = (arr: number[], now: number): number[] => {
    // Giữ các mốc trong (now-1000, now]; mốc ở tương lai (đồng hồ lùi) cũng bỏ để không khóa vĩnh viễn.
    const keep = arr.filter((t) => t > now - WINDOW_MS && t <= now);
    return keep;
  };
  const evictIfFull = (now: number): void => {
    if (hits.size < maxKeys) return;
    for (const [k, arr] of hits) {
      const last = arr[arr.length - 1];
      if (last === undefined || last <= now - WINDOW_MS || last > now) hits.delete(k);
    }
    while (hits.size >= maxKeys) {
      const first = hits.keys().next();
      if (first.done) break;
      hits.delete(first.value);
    }
  };

  return {
    take(key: string, now: number): LaTake {
      const k = String(key);
      if (!Number.isFinite(now)) return { ok: true };
      const cur = hits.get(k);
      if (cur === undefined) {
        evictIfFull(now);
        hits.set(k, [now]);
        return { ok: true };
      }
      const arr = prune(cur, now);
      if (arr.length >= perSec) {
        hits.set(k, arr);
        const oldest = arr[0] ?? now;
        const retryMs = oldest + WINDOW_MS - now;
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil(retryMs / 1000)) };
      }
      arr.push(now);
      hits.set(k, arr);
      return { ok: true };
    },
    forget(key: string): void { hits.delete(String(key)); },
    size(): number { return hits.size; },
  };
}

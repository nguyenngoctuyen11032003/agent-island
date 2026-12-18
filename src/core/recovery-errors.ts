/**
 * Lõi thuần: mô tả MỌI giá trị bị ném (uncaughtException / unhandledRejection) thành chuỗi, không bao giờ ném lại,
 * và bộ giới hạn tần suất log để một lỗi lặp (ví dụ timer ném mỗi 10 ms) không nuốt cả file log (M11 / Prompt 15.4).
 * Không import electron/fs; đồng hồ truyền vào.
 */

/** Chuỗi mô tả một giá trị bất kỳ bị ném. Không ném: đối tượng có toString/getter ném lỗi, vòng tham chiếu, Symbol, null prototype… */
export function describeError(err: unknown): string {
  const seen = new Set<unknown>();
  const one = (e: unknown, depth: number): string => {
    try {
      if (e === null) return "null";
      if (e === undefined) return "undefined";
      if (typeof e === "string") return e;
      if (typeof e === "symbol") return e.toString();
      if (typeof e === "function") return `[hàm ${(e as { name?: string }).name || "ẩn danh"}]`;
      if (typeof e !== "object") return String(e);
      if (seen.has(e)) return "[vòng tham chiếu]";
      seen.add(e);
      const o = e as { stack?: unknown; message?: unknown; name?: unknown; cause?: unknown };
      let base = "";
      if (typeof o.stack === "string" && o.stack) base = o.stack;
      else if (typeof o.message === "string") base = `${typeof o.name === "string" ? o.name : "Error"}: ${o.message}`;
      else {
        try { base = JSON.stringify(e) ?? ""; } catch { /* vòng tham chiếu, BigInt… */ }
        if (!base) { try { base = Object.prototype.toString.call(e); } catch { base = "[đối tượng]"; } }
      }
      if (o.cause !== undefined && depth < 3) base += ` | nguyên nhân: ${one(o.cause, depth + 1)}`;
      return base;
    } catch {
      return "[không mô tả được lỗi]";
    }
  };
  return one(err, 0);
}

export interface LogLimiterOptions {
  /** Số dòng tối đa cho cùng một khóa trong một cửa sổ. Mặc định 5. */
  max?: number;
  /** Độ dài cửa sổ (ms). Mặc định 10 000. */
  windowMs?: number;
  /** Số khóa theo dõi tối đa (bộ nhớ không phình khi lỗi luôn khác nhau). Mặc định 200. */
  maxKeys?: number;
}

export type LimitVerdict = { log: true; suppressed: number } | { log: false };

/**
 * Cho phép `max` dòng/khóa/cửa sổ; quá thì nuốt và, ở lần được phép kế tiếp (cửa sổ mới), báo "đã nuốt N dòng".
 * `suppressed` > 0 nghĩa là dòng log này cần kèm câu "(đã lược N lần lặp)".
 */
export function createLogLimiter(o: LogLimiterOptions = {}, now: () => number = Date.now) {
  const max = Math.max(1, o.max ?? 5), windowMs = Math.max(1, o.windowMs ?? 10_000), maxKeys = Math.max(1, o.maxKeys ?? 200);
  const m = new Map<string, { start: number; n: number; dropped: number }>();
  return {
    check(key: string): LimitVerdict {
      const t = now();
      let e = m.get(key);
      if (!e || t - e.start >= windowMs) {
        const carried = e?.dropped ?? 0;
        if (!e && m.size >= maxKeys) m.delete(m.keys().next().value as string);
        e = { start: t, n: 0, dropped: 0 };
        m.set(key, e);
        e.n = 1;
        return { log: true, suppressed: carried };
      }
      if (e.n < max) { e.n++; return { log: true, suppressed: 0 }; }
      e.dropped++;
      return { log: false };
    },
    size: () => m.size,
  };
}

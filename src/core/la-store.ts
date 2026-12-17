/**
 * Kho activity đang sống, theo (source, id). Lõi thuần: KHÔNG timer, KHÔNG đồng hồ ngầm (`now` luôn truyền vào).
 * Máy chủ đặt MỘT timer duy nhất theo `nextExpiry()`, tới giờ gọi `sweep(now)`; không poll.
 * `onChange` được gọi đúng MỘT lần sau mỗi thao tác có thay đổi (upsert/remove/purgeSource/sweep), sau khi trạng thái đã cập nhật.
 */
import { LA_LIMITS, type LaResult, type LiveActivity } from "./m9-types";

export interface LaStoreOpts { onChange?: () => void }
export interface LaStore {
  /** Mới vượt maxPerPlugin của source → quota_exceeded; cập nhật activity sẵn có luôn được. Mục đã hết hạn (theo updatedAt của bản mới) không tính vào hạn mức. */
  upsert(a: LiveActivity): LaResult<{ created: boolean }>;
  remove(source: string, id: string): boolean;
  /** Thu hồi/vô hiệu plugin: mọi activity của source biến mất NGAY. Trả số activity đã xóa. */
  purgeSource(source: string): number;
  /** Xóa mọi activity có expiresAt <= now. Trả số đã xóa. */
  sweep(now: number): number;
  /** expiresAt sớm nhất, hoặc undefined nếu kho rỗng. */
  nextExpiry(): number | undefined;
  /** Ổn định theo createdAt (hòa thì theo thứ tự tạo). */
  list(): LiveActivity[];
  listBySource(source: string): LiveActivity[];
  get(source: string, id: string): LiveActivity | undefined;
  countBySource(source: string): number;
  size(): number;
}

interface Entry { a: LiveActivity; seq: number }

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as object)) deepFreeze(v);
  }
  return o;
}

export function createLaStore(opts: LaStoreOpts = {}): LaStore {
  const bySource = new Map<string, Map<string, Entry>>();
  let seq = 0;

  const changed = (): void => {
    try { opts.onChange?.(); } catch { /* người nghe lỗi không được làm hỏng kho */ }
  };
  const all = (): Entry[] => {
    const out: Entry[] = [];
    for (const m of bySource.values()) for (const e of m.values()) out.push(e);
    return out;
  };
  const sorted = (es: Entry[]): LiveActivity[] => es.sort((x, y) => x.a.createdAt - y.a.createdAt || x.seq - y.seq).map((e) => e.a);

  return {
    upsert(a) {
      let m = bySource.get(a.source);
      const existing = m?.get(a.id);
      if (!existing) {
        let live = 0;
        if (m) for (const e of m.values()) if (e.a.expiresAt > a.updatedAt) live++;
        if (live >= LA_LIMITS.maxPerPlugin) {
          return { ok: false, error: { code: "quota_exceeded", message: "Plugin đã đạt số activity tối đa", field: "id" } };
        }
      }
      if (!m) { m = new Map(); bySource.set(a.source, m); }
      m.set(a.id, { a: deepFreeze(a), seq: existing ? existing.seq : seq++ });
      changed();
      return { ok: true, value: { created: !existing } };
    },
    remove(source, id) {
      const m = bySource.get(source);
      if (!m || !m.delete(id)) return false;
      if (m.size === 0) bySource.delete(source);
      changed();
      return true;
    },
    purgeSource(source) {
      const m = bySource.get(source);
      if (!m) return 0;
      const n = m.size;
      bySource.delete(source);
      if (n > 0) changed();
      return n;
    },
    sweep(now) {
      let n = 0;
      for (const [src, m] of bySource) {
        for (const [id, e] of m) if (e.a.expiresAt <= now) { m.delete(id); n++; }
        if (m.size === 0) bySource.delete(src);
      }
      if (n > 0) changed();
      return n;
    },
    nextExpiry() {
      let min: number | undefined;
      for (const e of all()) if (min === undefined || e.a.expiresAt < min) min = e.a.expiresAt;
      return min;
    },
    list: () => sorted(all()),
    listBySource: (source) => sorted([...(bySource.get(source)?.values() ?? [])]),
    get: (source, id) => bySource.get(source)?.get(id)?.a,
    countBySource: (source) => bySource.get(source)?.size ?? 0,
    size: () => all().length,
  };
}

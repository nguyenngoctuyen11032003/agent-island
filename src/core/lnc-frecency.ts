/**
 * Launcher (M8, 12.1): xếp hạng theo mức dùng gần đây (frecency) có suy giảm theo thời gian. Thuần: fs, đồng hồ, bộ hẹn giờ truyền vào.
 *
 * Mỗi khóa giữ (giá trị, mốc cập nhật). Khi dùng: giá trị = giá trị đã suy giảm + 1. Suy giảm theo nửa đời (mặc định 14 ngày).
 * Lưu JSON cục bộ, ghi nguyên tử (tệp tạm rồi đổi tên), xóa được. Không có timer chạy khi không có thay đổi:
 * chỉ hẹn MỘT lần ghi (debounce) sau mỗi lần có thay đổi; flush() ghi ngay (gọi khi thoát).
 */

export interface FrecencyFs {
  readFile(path: string): Promise<string>;
  writeFile(path: string, data: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
  mkdir?(dir: string): Promise<void>;
}

export interface FrecencyOptions {
  path: string;
  fs: FrecencyFs;
  now: () => number;
  /** Nửa đời suy giảm (ms). Mặc định 14 ngày. */
  halfLifeMs?: number;
  /** Số khóa tối đa giữ lại (bỏ khóa có giá trị thấp nhất). */
  maxKeys?: number;
  /** Chậm ghi sau lần thay đổi cuối (ms). */
  saveDelayMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  log?: (m: string) => void;
}

const DAY = 86_400_000;
type Rec = [value: number, at: number];

/** Điểm cộng tối đa mà mức dùng có thể thêm vào điểm khớp (0..100): đủ để đảo thứ tự giữa các kết quả gần nhau, không át khớp tốt hơn hẳn. */
export const FRECENCY_MAX_BOOST = 25;

export function frecencyBoost(bonus: number): number {
  return bonus <= 0 ? 0 : Math.min(FRECENCY_MAX_BOOST, 10 * Math.log2(1 + bonus));
}

export class Frecency {
  private map = new Map<string, Rec>();
  private timer: unknown = null;
  private dirty = false;
  private chain: Promise<void> = Promise.resolve();
  private readonly halfLife: number;
  private readonly maxKeys: number;
  private readonly delay: number;
  private readonly setT: (fn: () => void, ms: number) => unknown;
  private readonly clearT: (h: unknown) => void;

  constructor(private readonly o: FrecencyOptions) {
    this.halfLife = o.halfLifeMs ?? 14 * DAY;
    this.maxKeys = o.maxKeys ?? 600;
    this.delay = o.saveDelayMs ?? 1500;
    this.setT = o.setTimer ?? ((fn, ms) => { const t = setTimeout(fn, ms); (t as { unref?: () => void }).unref?.(); return t; });
    this.clearT = o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  get size(): number { return this.map.size; }
  /** Có hẹn ghi đang chờ không (test: không timer khi rảnh). */
  get pending(): boolean { return this.timer !== null; }

  private decay(r: Rec, t: number): number {
    const dt = Math.max(0, t - r[1]);
    return r[0] * Math.pow(0.5, dt / this.halfLife);
  }

  /** Giá trị hiện tại (đã suy giảm) của khóa; 0 nếu chưa từng dùng. */
  bonus(key: string): number {
    const r = this.map.get(key);
    return r ? this.decay(r, this.o.now()) : 0;
  }

  record(key: string): void {
    if (!key || key.length > 600) return;
    const t = this.o.now();
    const r = this.map.get(key);
    this.map.set(key, [(r ? this.decay(r, t) : 0) + 1, t]);
    if (this.map.size > this.maxKeys * 1.2) this.prune();
    this.touch();
  }

  /** N khóa dùng nhiều nhất hiện tại (cho gợi ý khi ô nhập trống). */
  top(n: number, prefix = ""): Array<{ key: string; bonus: number }> {
    const t = this.o.now();
    const out: Array<{ key: string; bonus: number }> = [];
    for (const [key, r] of this.map) if (!prefix || key.startsWith(prefix)) out.push({ key, bonus: this.decay(r, t) });
    return out.sort((a, b) => b.bonus - a.bonus).slice(0, n);
  }

  private prune(): void {
    const t = this.o.now();
    const ranked = [...this.map.entries()].map(([k, r], i) => ({ k, v: this.decay(r, t), at: r[1], i })).filter((x) => x.v >= 0.02).sort((a, b) => b.v - a.v || b.at - a.at || b.i - a.i).slice(0, this.maxKeys).map((x) => [x.k] as const);
    const keep = new Set(ranked.map(([k]) => k));
    for (const k of [...this.map.keys()]) if (!keep.has(k)) this.map.delete(k);
  }

  private touch(): void {
    this.dirty = true;
    if (this.timer !== null) return;
    this.timer = this.setT(() => { this.timer = null; void this.save(); }, this.delay);
  }

  /** Đọc từ đĩa (tệp hỏng/không có → rỗng). Gộp với những gì đã ghi nhận trong lúc chờ đọc. */
  async load(): Promise<void> {
    let raw: string;
    try { raw = await this.o.fs.readFile(this.o.path); } catch { return; }
    try {
      const j = JSON.parse(raw) as { v?: unknown; items?: unknown };
      if (j?.v !== 1 || !j.items || typeof j.items !== "object") return;
      const t = this.o.now();
      for (const [k, v] of Object.entries(j.items as Record<string, unknown>)) {
        if (!Array.isArray(v) || typeof v[0] !== "number" || typeof v[1] !== "number" || !Number.isFinite(v[0]) || !Number.isFinite(v[1]) || v[0] < 0 || v[1] > t + DAY) continue;
        const cur = this.map.get(k);
        if (!cur) this.map.set(k, [v[0], v[1]]);
        else this.map.set(k, [this.decay([v[0], v[1]], t) + this.decay(cur, t), t]);
      }
      if (this.map.size > this.maxKeys) this.prune();
    } catch (e) { this.o.log?.(`frecency: tệp hỏng, bỏ qua (${(e as Error).message})`); }
  }

  /** Ghi ngay (nguyên tử). Các lần ghi được xếp hàng, không chồng nhau. */
  save(): Promise<void> {
    if (this.timer !== null) { this.clearT(this.timer); this.timer = null; }
    if (!this.dirty) return this.chain;
    this.dirty = false;
    const items: Record<string, Rec> = {};
    const t = this.o.now();
    for (const [k, r] of this.map) items[k] = [Number(this.decay(r, t).toFixed(4)), t];
    const data = JSON.stringify({ v: 1, items });
    const { fs, path } = this.o;
    const tmp = `${path}.tmp`;
    this.chain = this.chain.then(async () => {
      try {
        const dir = path.replace(/[\\/][^\\/]*$/, "");
        if (fs.mkdir && dir && dir !== path) await fs.mkdir(dir);
        await fs.writeFile(tmp, data);
        await fs.rename(tmp, path);
      } catch (e) {
        this.dirty = true;
        this.o.log?.(`frecency: không ghi được (${(e as Error).message})`);
        try { await fs.unlink(tmp); } catch { /* không có tệp tạm */ }
      }
    });
    return this.chain;
  }

  flush(): Promise<void> { return this.save(); }

  /** Xóa mọi lịch sử (RAM + tệp). */
  async clear(): Promise<void> {
    this.map.clear();
    this.dirty = false;
    if (this.timer !== null) { this.clearT(this.timer); this.timer = null; }
    await this.chain;
    try { await this.o.fs.unlink(this.o.path); } catch { /* chưa có tệp */ }
    try { await this.o.fs.unlink(`${this.o.path}.tmp`); } catch { /* chưa có tệp */ }
  }
}

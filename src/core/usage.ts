/** Giới hạn sử dụng của gói (5 giờ, tuần) và mức đầy của context, lấy từ status line của Claude Code. */

export interface UsageWindow {
  /** Độ dài giới hạn: 300 = 5 giờ, 10080 = một tuần. */
  minutes: number;
  /** 0–100 (có thể vượt khi đã quá). */
  used: number;
  /** epoch giây. */
  resetsAt?: number;
  /** Với tốc độ hiện tại, bao nhiêu phút nữa thì chạm (trước khi reset). */
  fullIn?: number;
}

export interface UsageInfo {
  agent: string;
  windows: UsageWindow[];
  /** Lần cuối nghe được (epoch ms): số cũ thì nói rõ là cũ. */
  updated: number;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const pct = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, 999) : undefined);

/** `rate_limits` trong đầu vào status line của Claude Code. */
export function claudeUsage(status: unknown): UsageWindow[] {
  const limits = obj(obj(status).rate_limits);
  const win = (key: string, minutes: number): UsageWindow | null => {
    const w = obj(limits[key]);
    const used = pct(w.used_percentage);
    if (used === undefined) return null;
    const r = w.resets_at;
    return { minutes, used, ...(typeof r === "number" && Number.isFinite(r) ? { resetsAt: r } : {}) };
  };
  const period = obj(limits.spend_limit).period;
  const spendMinutes = period === "daily" ? 1440 : period === "weekly" ? 10080 : 43200;
  return [win("five_hour", 300), win("seven_day", 10080), win("spend_limit", spendMinutes)].filter((w): w is UsageWindow => !!w);
}

/** Mức đầy của cửa sổ context (0–100), nếu status line báo. */
export function contextOf(status: unknown): number | undefined {
  return pct(obj(obj(status).context_window).used_percentage);
}

const PACE_SPAN = 60 * 60_000;
const PACE_MIN = 5 * 60_000;

/** Số phút nữa thì chạm 100% với tốc độ hiện tại; undefined nếu không đang đầy lên hoặc sẽ reset trước. */
export function fullIn(samples: Array<[number, number]>, now: number, resetsAt?: number): number | undefined {
  const last = samples[samples.length - 1];
  if (!last) return undefined;
  const first = samples.find(([t]) => now - t <= PACE_SPAN);
  if (!first) return undefined;
  const [t0, u0] = first;
  const [t1, u1] = last;
  const span = t1 - t0;
  if (span < PACE_MIN || u1 <= u0 || u1 >= 100) return undefined;
  const perMs = (u1 - u0) / span;
  const minutes = Math.ceil((100 - u1) / perMs / 60_000);
  const resetIn = resetsAt !== undefined ? Math.max(0, resetsAt * 1000 - now) / 60_000 : undefined;
  return resetIn === undefined || minutes < resetIn ? minutes : undefined;
}

/** Ghi các lần đọc để ước tính tốc độ dùng. Nhận đồng hồ vào để dễ test. */
export class UsageTracker {
  private samples = new Map<string, Array<[number, number]>>();
  private all = new Map<string, UsageInfo>();

  /** Gọi khi dữ liệu của một agent đổi (để lưu số cuối cùng ra đĩa; chạy sau mỗi `set` có thay đổi, không chặn). */
  onChange?: (agent: string, info: UsageInfo | undefined) => void;

  constructor(private now: () => number = Date.now) {}

  /** true nếu thứ island hiển thị đã đổi. */
  set(agent: string, windows: UsageWindow[]): boolean {
    const now = this.now();
    // Hai cửa sổ cùng độ dài (seven_day và spend_limit hằng tuần đều 10080 phút) không được dùng chung mẫu tốc độ: đánh số theo thứ tự xuất hiện.
    const seen = new Map<number, number>();
    const live = windows
      .filter((w) => w.resetsAt === undefined || w.resetsAt * 1000 > now)
      .map((w) => {
        const nth = seen.get(w.minutes) ?? 0;
        seen.set(w.minutes, nth + 1);
        const key = nth === 0 ? `${agent}:${w.minutes}` : `${agent}:${w.minutes}#${nth}`;
        let list = this.samples.get(key) ?? [];
        // Reset (tỉ lệ giảm): tốc độ tính lại từ đầu.
        if (list.length && w.used < list[list.length - 1]![1]) list = [];
        list.push([now, w.used]);
        list = list.filter(([t]) => now - t <= 3 * PACE_SPAN);
        this.samples.set(key, list);
        const f = fullIn(list, now, w.resetsAt);
        const { fullIn: _drop, ...rest } = w;
        return f === undefined ? rest : { ...rest, fullIn: f };
      });
    const before = JSON.stringify(this.all.get(agent)?.windows ?? []);
    if (live.length) this.all.set(agent, { agent, windows: live, updated: now });
    else this.all.delete(agent);
    const changed = before !== JSON.stringify(live);
    if (changed) { try { this.onChange?.(agent, this.all.get(agent)); } catch { /* không để lỗi ở người nghe làm hỏng nhận số liệu */ } }
    return changed;
  }

  list(): UsageInfo[] {
    return [...this.all.values()].sort((a, b) => a.agent.localeCompare(b.agent));
  }
}

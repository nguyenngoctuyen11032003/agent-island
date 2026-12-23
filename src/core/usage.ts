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
/** Hai mốc reset lệch nhau chừng này (giây) vẫn là cùng một cửa sổ. */
const SAME_WINDOW_SEC = 60;
const MAX_SOURCES = 200;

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
  /** Số mỗi phiên tự báo lần trước (`agent|phiên` → ô → "used|resetsAt"): số không đổi so với chính nó = có thể là bản vẽ lại cũ. */
  private own = new Map<string, Map<string, string>>();

  /** Gọi khi dữ liệu của một agent đổi (để lưu số cuối cùng ra đĩa; chạy sau mỗi `set` có thay đổi, không chặn). */
  onChange?: (agent: string, info: UsageInfo | undefined) => void;

  constructor(private now: () => number = Date.now) {}

  /**
   * true nếu thứ island hiển thị đã đổi. `from` = phiên gửi (status line của Claude Code): mỗi phiên chỉ biết số ở phản hồi API cuối của CHÍNH NÓ,
   * nên phiên cũ vẽ lại không được đè số mới hơn, và phiên chưa có số không được xóa số đang có.
   */
  set(agent: string, reported: UsageWindow[], from?: string): boolean {
    const now = this.now();
    const merged = from ? this.merge(agent, reported, from, now) : { windows: reported, heard: true, other: false };
    if (!merged.heard) return false;
    if (merged.other) for (const k of [...this.samples.keys()]) if (k.startsWith(`${agent}:`)) this.samples.delete(k); // tốc độ không tính bắc cầu giữa hai tài khoản
    const windows = merged.windows;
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

  /**
   * Chọn cho từng cửa sổ giữa số đang giữ và số phiên `from` vừa báo. `heard` = có ít nhất một số đáng tin.
   * Một tài khoản chỉ có MỘT cửa sổ đang chạy cho mỗi độ dài, nên hai cửa sổ cùng còn hạn mà giờ reset lệch nhau là của hai tài khoản (`other`):
   * khi đó thay cả bộ hoặc bỏ cả bộ, không ghép số 5 giờ của người này với số tuần của người kia.
   */
  private merge(agent: string, reported: UsageWindow[], from: string, now: number): { windows: UsageWindow[]; heard: boolean; other: boolean } {
    const live = (w: UsageWindow) => w.resetsAt === undefined || w.resetsAt * 1000 > now;
    const slots = (ws: UsageWindow[]) => { const n = new Map<number, number>(); return ws.map((w) => { const i = n.get(w.minutes) ?? 0; n.set(w.minutes, i + 1); return [`${w.minutes}#${i}`, w] as const; }); };
    const held = new Map(slots((this.all.get(agent)?.windows ?? [])).filter(([, w]) => live(w)));
    const ownKey = `${agent}|${from}`;
    const mine = this.own.get(ownKey) ?? new Map<string, string>();
    let heard = false, other = false, fresh = false;
    const told: ReturnType<typeof slots> = [];
    for (const [k, w] of slots(reported)) {
      const cur = held.get(k), sig = `${w.used}|${w.resetsAt ?? ""}`, last = mine.get(k);
      mine.set(k, sig);
      if (!live(w)) continue;
      told.push([k, w]);
      const gap = cur?.resetsAt !== undefined && w.resetsAt !== undefined ? w.resetsAt - cur.resetsAt : 0;
      if (Math.abs(gap) > SAME_WINDOW_SEC) other = true;
      // Số của chính phiên này vừa đổi (vừa gọi API), hoặc lần đầu báo một cửa sổ mới hơn / chưa ai có: đây là tài khoản đang dùng.
      if (last === undefined ? !cur || gap > SAME_WINDOW_SEC : last !== sig) fresh = true;
      if (cur && cur.used !== w.used && (last === undefined ? w.used < cur.used : last === sig)) continue;
      if (!other) held.set(k, w);
      heard = true;
    }
    if (other) { heard = fresh; if (fresh) { held.clear(); for (const [k, w] of told) held.set(k, w); } }
    this.own.delete(ownKey);
    this.own.set(ownKey, mine);
    if (this.own.size > MAX_SOURCES) this.own.delete(this.own.keys().next().value as string);
    return { windows: [...held.values()].map(({ fullIn: _f, ...w }) => w).sort((a, b) => a.minutes - b.minutes), heard, other };
  }

  /** Cửa sổ đã qua giờ reset thì số cũ hết nghĩa: không đưa ra, dù chưa phiên nào báo số mới. */
  list(): UsageInfo[] {
    const now = this.now();
    const out: UsageInfo[] = [];
    for (const i of this.all.values()) {
      const windows = i.windows.filter((w) => w.resetsAt === undefined || w.resetsAt * 1000 > now);
      if (windows.length) out.push(windows.length === i.windows.length ? i : { ...i, windows });
    }
    return out.sort((a, b) => a.agent.localeCompare(b.agent));
  }
}

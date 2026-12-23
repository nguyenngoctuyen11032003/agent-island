/**
 * Ước tính token đã dùng từ nhật ký CỤC BỘ của Claude Code và Codex (không mạng, không tốn chi phí).
 * THUẦN: không fs, không electron. Phần đọc tệp nằm ở src/adapters/quota-scan.ts.
 *
 * QUYỀN RIÊNG TƯ: chỉ lấy SỐ (token) và THỜI GIAN. Dòng của Claude Code chứa cả nội dung hội thoại nên KHÔNG giải mã cả dòng:
 * chỉ cắt đúng đoạn `"usage":{…}` (toàn số) và trường `"timestamp"` bằng biểu thức chính quy. Dòng Codex được lọc thô
 * `token_count` (bản ghi chỉ có số) rồi mới giải mã. Không trả về, không giữ chuỗi nào lấy từ dòng.
 */

export const BUCKET_MS = 5 * 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
/** Giữ số liệu 8 ngày (7 ngày + dư để cửa sổ trượt không hụt ở biên). */
export const KEEP_MS = 8 * DAY_MS;
/** Dòng dài hơn mức này bị bỏ qua (kết quả công cụ khổng lồ; không bao giờ là bản ghi usage thật). */
export const MAX_LINE_CHARS = 8 * 1024 * 1024;
/** Cho phép đồng hồ lệch nhẹ: bản ghi "ở tương lai" quá mức này bị bỏ. */
const FUTURE_SLACK = 10 * 60_000;

export interface TokenHit {
  /** epoch ms của bản ghi. */
  at: number;
  /** input + output + tạo cache (token "mới"). */
  fresh: number;
  /** token đọc từ cache (rẻ, tách riêng để số không bị phồng). */
  cacheRead: number;
  /** Khóa khử trùng lặp (id thông điệp), nếu có. */
  key?: string;
}

/** Tóm tắt cho giao diện. */
export interface LocalUsage {
  /** Token "mới" (input + output + tạo cache) kể từ 0 giờ địa phương hôm nay. */
  today: number;
  /** … trong 5 giờ gần nhất. */
  h5: number;
  /** … trong 7 ngày gần nhất. */
  d7: number;
  /** Token đọc cache trong 7 ngày (chỉ để tham khảo). */
  cacheRead7d: number;
  /** Thời điểm bản ghi mới nhất đã cộng (epoch ms), 0 = chưa có. */
  last: number;
}

const num = (s: string | undefined): number => (s === undefined ? 0 : Math.min(Number(s), 1e12));

/** Lấy giá trị số của khóa `key` trong đoạn usage (khóa khớp NGUYÊN TÊN: input_tokens không khớp cache_creation_input_tokens). */
function field(usage: string, key: string): number {
  const m = new RegExp(`"${key}"\\s*:\\s*(\\d{1,13})`).exec(usage);
  return num(m?.[1]);
}

/** Cắt đoạn `{…}` (cân ngoặc) ngay sau khóa "usage"; đoạn này chỉ chứa số và vài nhãn ngắn. */
function usageObject(line: string): string | null {
  const k = line.indexOf('"usage"');
  if (k < 0) return null;
  let i = k + 7;
  while (i < line.length && (line[i] === " " || line[i] === ":")) i++;
  if (line[i] !== "{") return null;
  let depth = 0;
  const end = Math.min(line.length, i + 4096);
  for (let j = i; j < end; j++) {
    const c = line[j];
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return line.slice(i, j + 1);
  }
  return null;
}

/** Thời điểm từ trường "timestamp" (lấy khóa CUỐI CÙNG trong dòng: khóa cấp trên cùng nằm sau `message`). */
function timestampOf(line: string): number | null {
  const re = /"timestamp"\s*:\s*"(\d{4}-\d{2}-\d{2}T[0-9:.]{8,16}(?:Z|[+-]\d{2}:\d{2}))"/g;
  let last: number | null = null;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const t = Date.parse(m[1]!);
    if (Number.isFinite(t)) last = t;
  }
  return last;
}

/**
 * Một dòng nhật ký Claude Code (~/.claude/projects/**\/*.jsonl) → token của lượt trả lời, hoặc null.
 * Chỉ dòng `"type":"assistant"` có khối usage. Không dùng JSON.parse trên cả dòng (xem đầu tệp).
 */
export function claudeLineTokens(line: string): TokenHit | null {
  if (line.length > MAX_LINE_CHARS || !line.includes('"usage"') || !line.includes('"assistant"')) return null;
  if (!/"type"\s*:\s*"assistant"/.test(line)) return null;
  const usage = usageObject(line);
  if (!usage) return null;
  const at = timestampOf(line);
  if (at === null) return null;
  const fresh = field(usage, "input_tokens") + field(usage, "output_tokens") + field(usage, "cache_creation_input_tokens");
  const cacheRead = field(usage, "cache_read_input_tokens");
  if (fresh === 0 && cacheRead === 0) return null;
  const id = /"id"\s*:\s*"(msg_[A-Za-z0-9_-]{4,80})"/.exec(line)?.[1];
  return { at, fresh, cacheRead, ...(id ? { key: id } : {}) };
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const fin = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

/**
 * Một dòng rollout Codex → token tăng thêm kể từ bản ghi trước CỦA CÙNG TỆP (total_token_usage là số TÍCH LŨY và Codex
 * phát lại cùng bản ghi nhiều lần: chỉ cộng phần tăng). `prev` là tổng tích lũy đã thấy ở tệp này (cập nhật tại chỗ).
 */
export function codexLineDelta(line: string, prev: { total: number; tail?: boolean }): { at: number; tokens: number } | null {
  if (line.length > MAX_LINE_CHARS || !line.includes('"token_count"')) return null;
  let rec: Record<string, unknown>;
  try { rec = obj(JSON.parse(line)); } catch { return null; }
  const p = obj(rec.payload);
  if (rec.type !== "event_msg" || p.type !== "token_count") return null;
  const info = obj(p.info);
  const total = fin(obj(info.total_token_usage).total_tokens);
  if (total === undefined) return null;
  const at = typeof rec.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
  if (!Number.isFinite(at)) return null;
  // Tệp quá lớn nên chỉ đọc phần ĐUÔI (`tail`): bản ghi đầu gặp được đã là tổng tích lũy của cả phần không đọc, chỉ cộng phần của lượt đó.
  const lastTurn = prev.tail && prev.total === 0 ? fin(obj(info.last_token_usage).total_tokens) : undefined;
  const delta = lastTurn !== undefined && lastTurn > 0 && lastTurn < total ? lastTurn : total >= prev.total ? total - prev.total : 0; // lùi (tệp bị ghi lại) → coi là mốc mới, không cộng
  prev.total = total;
  return delta > 0 ? { at, tokens: delta } : null;
}

/** 0 giờ địa phương của ngày chứa `now` (đúng cả ngày chuyển giờ mùa hè). */
export function localDayStart(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** 0 giờ của ngày chứa `now` ở múi giờ cố định `offsetMin` phút so với UTC (dùng cho test, không phụ thuộc máy chạy). */
export function dayStartAt(now: number, offsetMin: number): number {
  const off = offsetMin * 60_000;
  return Math.floor((now + off) / DAY_MS) * DAY_MS - off;
}

/** Cộng token theo ô 5 phút; tự bỏ ô quá 8 ngày. */
export class TokenBuckets {
  private map = new Map<number, [number, number]>();
  private lastAt = 0;

  /** false nếu bản ghi bị bỏ (quá cũ hoặc ở tương lai). */
  add(at: number, fresh: number, cacheRead: number, now: number): boolean {
    if (!(at > now - KEEP_MS) || at > now + FUTURE_SLACK) return false;
    if (fresh <= 0 && cacheRead <= 0) return false;
    const k = Math.floor(at / BUCKET_MS) * BUCKET_MS;
    const b = this.map.get(k);
    if (b) { b[0] += fresh; b[1] += cacheRead; } else this.map.set(k, [fresh, cacheRead]);
    if (at > this.lastAt) this.lastAt = at;
    return true;
  }

  prune(now: number): void {
    const min = now - KEEP_MS;
    for (const k of this.map.keys()) if (k + BUCKET_MS <= min) this.map.delete(k);
  }

  clear(): void { this.map.clear(); this.lastAt = 0; }
  get size(): number { return this.map.size; }

  /** Tổng "mới" và "đọc cache" của các ô bắt đầu từ `from` (gồm) tới hết. */
  private sum(from: number): [number, number] {
    let f = 0, c = 0;
    for (const [k, v] of this.map) if (k >= from) { f += v[0]; c += v[1]; }
    return [f, c];
  }

  /** Hôm nay (từ `dayStart`), 5 giờ gần nhất, 7 ngày gần nhất. Cửa sổ trượt làm tròn theo ô 5 phút. */
  summary(now: number, dayStart: number = localDayStart(now)): LocalUsage {
    const align = (t: number) => Math.floor(t / BUCKET_MS) * BUCKET_MS;
    const [today] = this.sum(align(dayStart));
    const [h5] = this.sum(align(now - 5 * HOUR_MS));
    const [d7, cacheRead7d] = this.sum(align(now - 7 * DAY_MS));
    return { today, h5, d7, cacheRead7d, last: this.lastAt };
  }
}

/**
 * Gom token của Claude Code, khử trùng lặp theo id thông điệp: một thông điệp được ghi nhiều dòng (mỗi khối nội dung một dòng,
 * và phiên được tiếp tục sẽ chép lại lịch sử) với số token có thể tăng dần → chỉ cộng phần TĂNG so với lần đã đếm.
 */
export class ClaudeTokenAggregator {
  readonly buckets = new TokenBuckets();
  private seen = new Map<string, [number, number]>();
  constructor(private readonly maxKeys = 200_000) {}

  addLine(line: string, now: number): boolean {
    const hit = claudeLineTokens(line);
    if (!hit) return false;
    let fresh = hit.fresh, cacheRead = hit.cacheRead;
    if (hit.key) {
      const old = this.seen.get(hit.key);
      if (old) {
        const f = fresh - old[0], c = cacheRead - old[1];
        if (f <= 0 && c <= 0) return false;
        fresh = Math.max(0, f); cacheRead = Math.max(0, c);
        old[0] = Math.max(old[0], hit.fresh); old[1] = Math.max(old[1], hit.cacheRead);
      } else {
        if (this.seen.size >= this.maxKeys) this.seen.delete(this.seen.keys().next().value as string);
        this.seen.set(hit.key, [fresh, cacheRead]);
      }
    }
    return this.buckets.add(hit.at, fresh, cacheRead, now);
  }

  clear(): void { this.buckets.clear(); this.seen.clear(); }
  prune(now: number): void { this.buckets.prune(now); }
}

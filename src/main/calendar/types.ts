/**
 * Kiểu dùng chung của các nhà cung cấp lịch có tài khoản (M3-providers). ELECTRON-FREE:
 * mọi phụ thuộc hệ điều hành (HTTP, kho khóa, mở trình duyệt, đồng hồ) đi vào qua đối tượng tiêm.
 */
import type { CalItem } from "../../core/calendar-model";
import type { ProviderErrorCode } from "../../core/calendar-types";

export type { ProviderErrorCode };

export const MIN_MS = 60_000;
export const DAY_MS = 86_400_000;
/** Cửa sổ đồng bộ: 7 ngày qua … 14 ngày tới (cache giữ cả cửa sổ để ghép delta đúng). */
export const SYNC_PAST_MS = 7 * DAY_MS;
export const SYNC_AHEAD_MS = 14 * DAY_MS;
export const DEFAULT_COLOR = "#4f8cff";
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Kho khóa hệ điều hành (Electron safeStorage ở bản chạy thật). */
/** `available()` đồng bộ (đọc cờ đã khởi tạo lúc khởi động); mã hóa/giải mã có thể là Promise (safeStorage Async). */
export interface SecretBox { available(): boolean; encrypt(s: string): string | Promise<string>; decrypt(s: string): string | Promise<string> }

export interface HttpRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
}
export interface HttpResponse { status: number; /** Khóa chữ thường. */ headers: Record<string, string>; body: string }
/** Giống `fetch` nhưng tối giản và không bao giờ ném theo mã HTTP (chỉ ném ProviderError khi lỗi mạng/chính sách). */
export type HttpClient = (req: HttpRequest) => Promise<HttpResponse>;
export type Sleep = (ms: number) => Promise<void>;

/** Lỗi nhà cung cấp. `message` chỉ chứa mã/chi tiết ngắn của MÃ NGUỒN, không bao giờ nội dung phản hồi, token hay sự kiện. */
export class ProviderError extends Error {
  readonly status?: number;
  readonly retryAfterMs?: number;
  constructor(public readonly code: ProviderErrorCode, public readonly detail?: string, o: { status?: number; retryAfterMs?: number } = {}) {
    super(detail ? `${code}:${detail}` : code);
    this.name = "ProviderError";
    this.status = o.status;
    this.retryAfterMs = o.retryAfterMs;
  }
}
export const isProviderError = (e: unknown): e is ProviderError => e instanceof ProviderError;

/** Hàm gọi API đã xác thực (đã xử lý 401/429/5xx). Trả phản hồi 2xx/3xx/4xx còn lại cho nhà cung cấp tự xét. */
export type AuthedFetch = (req: HttpRequest) => Promise<HttpResponse>;

export interface CalendarInfo {
  /** Id ở nhà cung cấp. */
  id: string;
  name: string;
  color: string;
  primary: boolean;
  /** Nên bật mặc định. */
  selected: boolean;
  /** Mốc nhắc mặc định của lịch (phút), dùng khi sự kiện "useDefault". */
  defaultAlarms?: number[];
  canWrite?: boolean;
  /** Chỉ CalDAV: URL tuyệt đối của bộ sưu tập (id = URL). */
  href?: string;
}

/**
 * Kết quả đồng bộ MỘT lịch ở mức nhà cung cấp. Khác ProviderSyncResult (hợp đồng) ở chỗ có `removed`
 * (id sự kiện ở nhà cung cấp) để engine ghép delta; engine luôn trả cho người tích hợp bản ĐÃ GHÉP đầy đủ.
 */
export interface DeltaResult {
  upserts: Array<{ id: string; item: CalItem }>;
  removed: string[];
  cursor?: string;
  /** true = đây là TOÀN BỘ (lần đầu hoặc nhà cung cấp bắt đồng bộ lại): thay thế cache. */
  full: boolean;
}

export const clampStr = (s: unknown, n: number): string => (typeof s === "string" ? s : "").slice(0, n);
export const asArray = <T = unknown>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Mốc nhắc: số nguyên ≥ 0, bỏ trùng, tăng dần, tối đa 8 mốc. */
export function normAlarms(xs: unknown[]): number[] {
  const out = new Set<number>();
  for (const x of xs) if (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 40_320) out.add(Math.round(x));
  return [...out].sort((a, b) => a - b).slice(0, 8);
}

/** "YYYY-MM-DD" → nửa đêm GIỜ ĐỊA PHƯƠNG (cùng quy ước của ical.ts cho sự kiện cả ngày). */
export function localMidnight(ymd: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return undefined;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  return Number.isFinite(t) ? t : undefined;
}

export function parseJson(body: string): unknown {
  try { return JSON.parse(body); } catch { throw new ProviderError("invalid-response", "json"); }
}

/** Có địa điểm vật lý (không phải URL/link họp) → dùng cho thời gian di chuyển. */
export function isPhysicalLocation(loc: string, hasJoin: boolean): boolean {
  const s = loc.trim();
  return !!s && !hasJoin && !/^https?:\/\//i.test(s);
}
export const firstLine = (s: unknown, n = 200): string => clampStr(typeof s === "string" ? (s.split("\n")[0] ?? "") : "", n).trim();

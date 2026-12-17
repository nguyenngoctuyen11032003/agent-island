import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { LyricsSourceInfo } from "../../core/ent-types";
import { applyOffset, cacheKey, clampOffset, normalizeTrack, parseLrc, pickBest, type LrcLine, type LyricsRecord } from "../../core/lyrics-lrc";
import { DATA_DIR } from "../paths";
import type { MainModule } from "./host";

/**
 * Lời bài hát đồng bộ (Agent F) từ LRCLIB — https://lrclib.net/docs (API mở, không cần khóa; khuyến nghị
 * User-Agent nêu tên ứng dụng; tôn trọng 429 + Retry-After). Chỉ gửi tên bài, nghệ sĩ, thời lượng (đã chuẩn hóa).
 * Mặc định TẮT: cần module "lyrics" bật VÀ settings.features.media.lyricsConsent. Cache đĩa ~/.agent-island/lyrics/
 * (tên file là băm, không lộ tên bài). Quiera dùng NetEase (API không công khai) + LRCLIB: ở đây CHỈ dùng LRCLIB.
 */

export const LRCLIB = "https://lrclib.net";
const UA = "AgentIsland/0.1 (desktop lyrics view; https://lrclib.net/docs)";
const TIMEOUT_MS = 6000;
const MAX_BODY = 512 * 1024;
const MISS_TTL_MS = 24 * 3600_000;

export type LyricsStatus = "ok" | "notfound" | "instrumental" | "off" | "consent" | "error" | "busy";
export interface LyricsResult {
  status: LyricsStatus;
  lines?: LrcLine[];
  plain?: string;
  cached?: boolean;
  error?: string;
  /** Có trên mọi kết quả mang lời (`lines`/`plain`): lời chỉ hiển thị ở trạng thái MỞ RỘNG, không bao giờ ở pill/thu gọn. */
  expandedOnly?: true;
  /** Khóa bài (cacheKey) để lưu/tra offset theo bài trong EntSettings.media.lyricsOffsets; chỉ có khi status "ok". */
  key?: string;
  /** Offset tay (ms) đã áp vào `lines` (0 = không chỉnh). */
  offsetMs?: number;
}
type RawResult = Omit<LyricsResult, "expandedOnly" | "key" | "offsetMs">;
interface CacheFile { v: 1; at: number; found: boolean; synced?: string | null; plain?: string | null; instrumental?: boolean }

export interface LyricsDeps {
  fetch: typeof fetch;
  dir: string;
  now(): number;
  /** Module bật + người dùng đã đồng ý. */
  allowed(): "ok" | "off" | "consent";
  cacheDays(): number;
  /** Offset tay (ms, đã lưu ở settings) của bài có khóa `trackKey` (cacheKey); thiếu = không chỉnh. */
  offsetFor?(trackKey: string): number;
}

/**
 * Nguồn lời đang dùng, liệt kê trung thực: CHỈ LRCLIB. Ứng dụng không tự tải lời từ nguồn nào khác.
 * `enabled` do người gọi truyền (module bật + đã đồng ý); mặc định true để chỉ dùng cho hiển thị danh mục.
 */
export function lyricsSources(enabled = true): LyricsSourceInfo[] {
  return [{
    id: "lrclib",
    name: "LRCLIB",
    url: "https://lrclib.net",
    license: "Lời do người đóng góp LRCLIB cung cấp; quyền sao chép lời thuộc chủ sở hữu bài hát. Agent Island chỉ hiển thị cục bộ và lưu cache trên máy bạn, không phân phối lại. Không tự tải lời từ nguồn khác.",
    enabled,
  }];
}

function toResult(c: CacheFile, cached: boolean): RawResult {
  if (!c.found) return { status: "notfound", cached };
  if (c.instrumental) return { status: "instrumental", cached };
  const lines = parseLrc(c.synced ?? "").lines;
  if (lines.length) return { status: "ok", lines, cached };
  if (c.plain) return { status: "ok", plain: c.plain.slice(0, 20000), cached };
  return { status: "notfound", cached };
}

async function getJson(f: typeof fetch, url: string): Promise<{ status: number; body: unknown; retryAfter?: number }> {
  const res = await f(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
  const ra = Number(res.headers.get("retry-after"));
  if (res.status !== 200) return { status: res.status, body: null, ...(Number.isFinite(ra) && ra > 0 ? { retryAfter: ra } : {}) };
  const text = await res.text();
  if (text.length > MAX_BODY) throw new Error("phản hồi quá lớn");
  return { status: 200, body: JSON.parse(text) };
}

const isRecord = (x: unknown): x is LyricsRecord => !!x && typeof x === "object" && typeof (x as LyricsRecord).trackName === "string";

export function createLyricsService(d: LyricsDeps) {
  const inflight = new Map<string, Promise<RawResult>>();
  let swept: Promise<number> | undefined;
  let backoffUntil = 0;
  const file = (key: string) => join(d.dir, `${key}.json`);

  async function readCache(key: string): Promise<CacheFile | undefined> {
    try {
      const c = JSON.parse(await readFile(file(key), "utf8")) as CacheFile;
      if (c?.v !== 1 || typeof c.at !== "number") return undefined;
      const ttl = c.found ? d.cacheDays() * 86400_000 : MISS_TTL_MS;
      return d.now() - c.at < ttl ? c : undefined;
    } catch { return undefined; }
  }

  async function lookup(title: string, artist: string, dur: number, key: string): Promise<RawResult> {
    const hit = await readCache(key);
    if (hit) return toResult(hit, true);
    if (d.now() < backoffUntil) return { status: "busy" };
    const q = new URLSearchParams({ track_name: title, artist_name: artist });
    if (dur > 0) q.set("duration", String(Math.round(dur)));
    let rec: LyricsRecord | undefined;
    const r1 = await getJson(d.fetch, `${LRCLIB}/api/get?${q}`);
    if (r1.status === 429) { backoffUntil = d.now() + (r1.retryAfter ?? 60) * 1000; return { status: "busy" }; }
    // /api/get đã tự khớp tên + nghệ sĩ + thời lượng (±2 s): nhận nếu đúng dạng bản ghi.
    if (r1.status === 200) rec = isRecord(r1.body) ? r1.body : undefined;
    else if (r1.status === 404) {
      const s = new URLSearchParams({ track_name: title, artist_name: artist });
      const r2 = await getJson(d.fetch, `${LRCLIB}/api/search?${s}`);
      if (r2.status === 429) { backoffUntil = d.now() + (r2.retryAfter ?? 60) * 1000; return { status: "busy" }; }
      if (r2.status === 200) rec = pickBest(r2.body, title, artist, dur);
      else if (r2.status !== 404) return { status: "error", error: `HTTP ${r2.status}` };
    } else return { status: "error", error: `HTTP ${r1.status}` };
    const c: CacheFile = rec
      ? { v: 1, at: d.now(), found: true, synced: typeof rec.syncedLyrics === "string" ? rec.syncedLyrics.slice(0, MAX_BODY) : null, plain: typeof rec.plainLyrics === "string" ? rec.plainLyrics.slice(0, MAX_BODY) : null, instrumental: rec.instrumental === true }
      : { v: 1, at: d.now(), found: false };
    try { await mkdir(d.dir, { recursive: true }); await writeFile(file(key), JSON.stringify(c)); } catch { /* cache là tùy chọn */ }
    return toResult(c, false);
  }

  /** Xóa tệp cache quá hạn (tìm thấy: `cacheDays`; không thấy: 24 giờ; tệp hỏng cũng xóa). Trả số tệp đã xóa. */
  async function sweepNow(): Promise<number> {
    let n = 0;
    try {
      for (const f of await readdir(d.dir)) {
        if (!/^[a-f0-9]{32}\.json$/.test(f)) continue;
        try {
          const c = JSON.parse(await readFile(join(d.dir, f), "utf8")) as CacheFile;
          const ttl = c?.v === 1 && typeof c.at === "number" ? (c.found ? d.cacheDays() * 86400_000 : MISS_TTL_MS) : -1;
          if (ttl >= 0 && d.now() - c.at < ttl) continue;
        } catch { /* hỏng/không đọc được: xóa */ }
        await rm(join(d.dir, f), { force: true }); n++;
      }
    } catch { /* chưa có thư mục */ }
    return n;
  }

  /** Kết quả mang lời có `expandedOnly`; kèm `key` bài và đã áp offset tay của bài. */
  function finish(r: RawResult, key?: string): LyricsResult {
    const out: LyricsResult = { ...r, ...(r.lines || r.plain ? { expandedOnly: true as const } : {}), ...(key && r.status === "ok" ? { key } : {}) };
    if (key && r.status === "ok" && r.lines?.length) {
      let off = 0;
      try { off = clampOffset(d.offsetFor?.(key)); } catch { off = 0; }
      if (off) { out.lines = applyOffset(r.lines, off); out.offsetMs = off; }
    }
    return out;
  }

  return {
    /** Tra lời cho bài đang phát. Không bao giờ ném lỗi. */
    async get(rawTitle: unknown, rawArtist: unknown, rawDur: unknown): Promise<LyricsResult> {
      const allowed = d.allowed();
      if (allowed !== "ok") return finish({ status: allowed });
      if (typeof rawTitle !== "string" || typeof rawArtist !== "string") return finish({ status: "error", error: "tham số" });
      const dur = typeof rawDur === "number" && Number.isFinite(rawDur) && rawDur > 0 && rawDur <= 3600 ? rawDur : 0;
      const { title, artist } = normalizeTrack(rawTitle, rawArtist);
      if (!title) return finish({ status: "notfound" });
      const key = cacheKey(title, artist, dur);
      // Dọn cache quá hạn đúng một lần, ở lần tra đầu tiên sau khi khởi động.
      swept ??= sweepNow();
      await swept;
      const running = inflight.get(key);
      if (running) return finish(await running, key);
      const p = lookup(title, artist, dur, key)
        .catch((e: Error): RawResult => ({ status: "error", error: e?.name === "TimeoutError" ? "timeout" : String(e?.message ?? e).slice(0, 120) }))
        .finally(() => inflight.delete(key));
      inflight.set(key, p);
      return finish(await p, key);
    },
    /** Khóa bài dùng cho offset (cùng cách chuẩn hóa như get). */
    trackKey(rawTitle: string, rawArtist: string, rawDur: number): string | undefined {
      const { title, artist } = normalizeTrack(String(rawTitle ?? ""), String(rawArtist ?? ""));
      if (!title) return undefined;
      const dur = Number.isFinite(rawDur) && rawDur > 0 && rawDur <= 3600 ? rawDur : 0;
      return cacheKey(title, artist, dur);
    },
    /** Danh mục nguồn lời (chỉ LRCLIB); `enabled` theo trạng thái bật + đồng ý hiện tại. */
    sources(): LyricsSourceInfo[] { return lyricsSources(d.allowed() === "ok"); },
    /** Dọn thủ công cache quá hạn (tự chạy một lần ở lần tra đầu). */
    sweep(): Promise<number> { return sweepNow(); },
    /** Xóa toàn bộ cache lời trên đĩa. */
    async clear(): Promise<number> {
      let n = 0;
      try {
        for (const f of await readdir(d.dir)) if (/^[a-f0-9]{32}\.json$/.test(f)) { await rm(join(d.dir, f), { force: true }); n++; }
      } catch { /* chưa có thư mục */ }
      return n;
    },
    async size(): Promise<{ files: number; bytes: number }> {
      let files = 0, bytes = 0;
      try { for (const f of await readdir(d.dir)) if (f.endsWith(".json")) { files++; bytes += (await stat(join(d.dir, f))).size; } } catch { /* trống */ }
      return { files, bytes };
    },
  };
}

export type LyricsService = ReturnType<typeof createLyricsService>;

/** Thư mục cache mặc định. Tách riêng để test không đụng ~/.agent-island. */
export const LYRICS_DIR = join(DATA_DIR, "lyrics");

let enabled = false;
export const isLyricsRunning = () => enabled;

export const mainModule: MainModule | null = {
  id: "lyrics",
  requiredPermissions: ["Mạng: gửi tên bài + nghệ sĩ + thời lượng tới lrclib.net (chỉ khi bạn đồng ý)"],
  start() { enabled = true; },
  stop() { enabled = false; },
};

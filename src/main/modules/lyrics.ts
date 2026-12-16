import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cacheKey, normalizeTrack, parseLrc, pickBest, type LrcLine, type LyricsRecord } from "../../core/lyrics-lrc";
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
export interface LyricsResult { status: LyricsStatus; lines?: LrcLine[]; plain?: string; cached?: boolean; error?: string }
interface CacheFile { v: 1; at: number; found: boolean; synced?: string | null; plain?: string | null; instrumental?: boolean }

export interface LyricsDeps {
  fetch: typeof fetch;
  dir: string;
  now(): number;
  /** Module bật + người dùng đã đồng ý. */
  allowed(): "ok" | "off" | "consent";
  cacheDays(): number;
}

function toResult(c: CacheFile, cached: boolean): LyricsResult {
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
  const inflight = new Map<string, Promise<LyricsResult>>();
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

  async function lookup(title: string, artist: string, dur: number, key: string): Promise<LyricsResult> {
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

  return {
    /** Tra lời cho bài đang phát. Không bao giờ ném lỗi. */
    async get(rawTitle: unknown, rawArtist: unknown, rawDur: unknown): Promise<LyricsResult> {
      const allowed = d.allowed();
      if (allowed !== "ok") return { status: allowed };
      if (typeof rawTitle !== "string" || typeof rawArtist !== "string") return { status: "error", error: "tham số" };
      const dur = typeof rawDur === "number" && Number.isFinite(rawDur) && rawDur > 0 && rawDur <= 3600 ? rawDur : 0;
      const { title, artist } = normalizeTrack(rawTitle, rawArtist);
      if (!title) return { status: "notfound" };
      const key = cacheKey(title, artist, dur);
      const running = inflight.get(key);
      if (running) return running;
      const p = lookup(title, artist, dur, key)
        .catch((e: Error) => ({ status: "error" as const, error: e?.name === "TimeoutError" ? "timeout" : String(e?.message ?? e).slice(0, 120) }))
        .finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p;
    },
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

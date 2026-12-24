/**
 * Lời bài hát đồng bộ (LRC) — logic thuần, dùng chung main + renderer (không import Node/Electron).
 * Định dạng LRC: https://en.wikipedia.org/wiki/LRC_(file_format) — "[mm:ss.xx]lời", nhiều timestamp/dòng, thẻ [offset:±ms].
 */

export interface LrcLine { t: number; text: string }
export interface LrcDoc { lines: LrcLine[]; offsetMs: number }

const MAX_LINES = 2000;
const MAX_INPUT = 256 * 1024;
const WORD = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

function seconds(m: string, s: string, frac?: string): number | undefined {
  const mm = Number(m), ss = Number(s);
  if (!Number.isFinite(mm) || !Number.isFinite(ss) || ss >= 60) return undefined;
  const f = frac ? Number(frac) / 10 ** frac.length : 0;
  return mm * 60 + ss + f;
}

/** Đọc chuỗi LRC chưa tin cậy. Không ném lỗi; dòng sai bị bỏ qua. */
export function parseLrc(raw: unknown): LrcDoc {
  if (typeof raw !== "string") return { lines: [], offsetMs: 0 };
  const text = raw.slice(0, MAX_INPUT).replace(/^﻿/, "");
  let offsetMs = 0;
  const out: LrcLine[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("[")) continue;
    const off = /^\[offset:\s*([+-]?\d{1,6})\s*\]$/i.exec(line);
    if (off) { offsetMs = Number(off[1]); continue; }
    const stamps: number[] = [];
    let rest = line;
    // Các timestamp liên tiếp ở đầu dòng.
    for (;;) {
      const m = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/.exec(rest);
      if (!m) break;
      const t = seconds(m[1]!, m[2]!, m[3]);
      if (t !== undefined) stamps.push(t);
      rest = rest.slice(m[0].length);
    }
    if (!stamps.length) continue;
    const words = rest.replace(WORD, "").replace(/\s+/g, " ").trim();
    for (const t of stamps) { if (out.length < MAX_LINES) out.push({ t, text: words }); }
    if (out.length >= MAX_LINES) break;
  }
  const shift = offsetMs / 1000;
  const lines = out
    .map((l) => ({ t: Math.max(0, Math.round((l.t - shift) * 1000) / 1000), text: l.text }))
    .sort((a, b) => a.t - b.t);
  return { lines, offsetMs };
}

/** Giới hạn chỉnh lệch tay theo bài (ms), khớp kênh media:lyricsOffset (-10000..10000). */
export const LYRICS_OFFSET_MIN = -10000;
export const LYRICS_OFFSET_MAX = 10000;

/** Ép offset hợp lệ: số hữu hạn, làm tròn ms, kẹp trong [-10000, 10000]; không hợp lệ → 0. */
export function clampOffset(ms: unknown): number {
  const n = typeof ms === "number" ? ms : Number(ms);
  if (!Number.isFinite(n)) return 0;
  return Math.max(LYRICS_OFFSET_MIN, Math.min(LYRICS_OFFSET_MAX, Math.round(n)));
}

/**
 * Chỉnh lệch lời BẰNG TAY theo bài. Quy ước: `ms` dương = lời hiện MUỘN hơn (đẩy mọi mốc về sau, dùng khi lời chạy sớm so với tiếng),
 * âm = hiện SỚM hơn. (Ngược với thẻ [offset:] trong tệp LRC, thẻ đó đã được parseLrc áp sẵn.)
 * Thuần: trả mảng MỚI, không sửa đầu vào; mốc không âm, làm tròn mili-giây, giữ thứ tự theo thời gian (ổn định khi bằng nhau).
 */
export function applyOffset(lines: readonly LrcLine[], ms: number): LrcLine[] {
  const shift = clampOffset(ms) / 1000;
  return lines
    .map((l, i) => ({ t: Math.max(0, Math.round((l.t + shift) * 1000) / 1000), text: l.text, i }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map(({ t, text }) => ({ t, text }));
}

/** Chỉ số dòng đang hát tại `pos` giây (−1 khi chưa tới dòng đầu). Tìm nhị phân. */
export function lineIndexAt(lines: readonly LrcLine[], pos: number): number {
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid]!.t <= pos) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** Vị trí phát hiện tại: nội suy từ mốc (`pos` tại `at`) theo tốc độ phát khi đang phát; kẹp 0..thời lượng. */
export function positionAt(m: { pos: number; at: number; dur: number; status: string; rate?: number }, now: number): number {
  const base = Number.isFinite(m.pos) ? Math.max(0, m.pos) : 0;
  const p = m.status === "Playing" ? base + (Math.max(0, now - m.at) / 1000) * (m.rate ?? 1) : base;
  return m.dur > 0 ? Math.min(m.dur, p) : p;
}

const NOISE = /\b(official|video|audio|lyrics?|lyric video|mv|m\/v|hd|hq|4k|visuali[sz]er|remaster(ed)?|explicit|clean|karaoke|color coded|vietsub|engsub|feat\.?|ft\.?|prod\.?)\b/i;

/** Chuẩn hóa tên bài/nghệ sĩ từ trình phát (thường là tiêu đề video) trước khi tra lời. */
export function normalizeTrack(title: string, artist: string): { title: string; artist: string } {
  let t = String(title ?? "").slice(0, 400);
  let a = String(artist ?? "").slice(0, 400);
  t = t.replace(/\s+[|｜].*$/, "");
  t = t.replace(/\s+-\s+(\d{4}\s+)?(remaster(ed)?|radio edit|single version|mono|stereo)(\s+\d{4})?(\s+version)?\s*$/i, "");
  t = t.replace(/\s*[([【][^)\]】]*[)\]】]/g, (g) => (NOISE.test(g) ? "" : g));
  t = t.replace(/\s+(feat\.?|ft\.?)\s+.*$/i, "");
  a = a.replace(/\s+-\s+topic$/i, "").replace(/vevo$/i, "").replace(/\s+(feat\.?|ft\.?|featuring)\s+.*$/i, "");
  t = t.replace(/\s+/g, " ").trim();
  a = a.replace(/\s+/g, " ").trim();
  const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(t);
  if (dash && (!a || dash[1]!.toLowerCase() === a.toLowerCase())) { a = dash[1]!.trim(); t = dash[2]!.trim(); }
  return { title: t.slice(0, 200), artist: a.slice(0, 200) };
}

const fold = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Băm 128 bit thuần JS (cyrb128) → 32 ký tự hex: tên file cache, không lộ tên bài. */
function hash128(str: string): string {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}

export function cacheKey(title: string, artist: string, dur: number): string {
  return hash128(`${fold(title)}\u0000${fold(artist)}\u0000${Math.round(Number(dur) || 0)}`);
}

/** Một bản ghi LRCLIB (chỉ các trường dùng tới). */
export interface LyricsRecord {
  id: number; trackName: string; artistName: string; duration: number;
  syncedLyrics: string | null; plainLyrics: string | null; instrumental: boolean;
}

const DUR_TOLERANCE = 3;

/** Chọn bản ghi hợp nhất: tên bài khớp, thời lượng trong ±3 s (khi biết), ưu tiên có lời đồng bộ rồi lệch ít nhất. */
export function pickBest(records: unknown, title: string, artist: string, dur: number): LyricsRecord | undefined {
  if (!Array.isArray(records)) return undefined;
  const ft = fold(title), fa = fold(artist);
  let best: { r: LyricsRecord; score: number } | undefined;
  for (const x of records.slice(0, 50)) {
    if (!x || typeof x !== "object") continue;
    const r = x as LyricsRecord;
    if (typeof r.trackName !== "string" || typeof r.artistName !== "string") continue;
    const rt = fold(normalizeTrack(r.trackName, "").title || r.trackName);
    if (rt !== ft && fold(r.trackName) !== ft) continue;
    const ra = fold(r.artistName);
    // `ra` rỗng thì `fa.includes("")` luôn đúng: bản ghi không tên nghệ sĩ không được khớp mọi nghệ sĩ.
    if (fa && !(ra.includes(fa) || (ra && fa.includes(ra)))) continue;
    const diff = dur > 0 && Number.isFinite(r.duration) ? Math.abs(r.duration - dur) : 0;
    if (dur > 0 && diff > DUR_TOLERANCE) continue;
    const synced = typeof r.syncedLyrics === "string" && r.syncedLyrics.length > 0;
    const plain = typeof r.plainLyrics === "string" && r.plainLyrics.length > 0;
    if (!synced && !plain && !r.instrumental) continue;
    const score = (synced ? 100 : plain ? 10 : 0) - diff;
    if (!best || score > best.score) best = { r, score };
  }
  return best?.r;
}

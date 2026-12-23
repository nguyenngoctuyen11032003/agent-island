import { parseYouTubeResults, pickVideo, ytResultsUrl, ytWatchUrl } from "../../core/web-intent";

/**
 * "Mở YouTube phim X" → đúng trang xem của video khớp nhất. Đọc trang kết quả công khai của YouTube một lần (không khóa API, không cookie),
 * chỉ khi người dùng nhờ mở; không chắc hoặc lỗi mạng → trang kết quả tìm kiếm, và nói rõ là vậy.
 */
export type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal; credentials: "omit"; redirect: "follow" }) => Promise<{ ok: boolean; text(): Promise<string>; body?: ReadableStream<Uint8Array> | null }>;
export interface Played { url: string; /** Có khi đã chọn được video. */ title?: string; channel?: string; why?: "network" | "no-match" }

const MAX_BYTES = 4_000_000;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

async function readCapped(r: Awaited<ReturnType<FetchLike>>): Promise<string> {
  if (!r.body) return (await r.text()).slice(0, MAX_BYTES);
  const reader = r.body.getReader(), dec = new TextDecoder();
  let out = "", n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + dec.decode();
    n += value.length;
    out += dec.decode(value, { stream: true });
    if (n > MAX_BYTES) { void reader.cancel().catch(() => undefined); return out; }
  }
}

export async function findOnYouTube(query: string, fetchFn: FetchLike, timeoutMs = 6000): Promise<Played> {
  const results = ytResultsUrl(query);
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchFn(`${results}&hl=vi&gl=VN`, { headers: { "user-agent": UA, "accept-language": "vi,en;q=0.8" }, signal: ctl.signal, credentials: "omit", redirect: "follow" });
    if (!r.ok) return { url: results, why: "network" };
    const hit = pickVideo(query, parseYouTubeResults(await readCapped(r)));
    return hit ? { url: ytWatchUrl(hit.video.id), title: hit.video.title, channel: hit.video.channel } : { url: results, why: "no-match" };
  } catch { return { url: results, why: "network" }; } finally { clearTimeout(t); }
}

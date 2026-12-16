import type { FeatureContext } from "../ipc-registry";
import { fragmentOf } from "../settings-fragments";
import mediaFragment from "../settings-fragments/media";
import { createLyricsService, isLyricsRunning, LYRICS_DIR } from "../modules/lyrics";

/**
 * Feature "media-extras" (Agent F): kênh media MỚI (media:cmd / media:seek cũ vẫn ở index.ts, không đụng).
 *   media:lyrics({ title, artist, dur }) → lời đồng bộ (đã parse) | trạng thái off/consent/notfound/busy/error
 *   media:lyrics-clear → xóa cache lời trên đĩa · media:lyrics-info → số file + dung lượng cache.
 */
export function register(ctx: FeatureContext): void {
  const lyrics = createLyricsService({
    fetch: (...a) => fetch(...a),
    dir: LYRICS_DIR,
    now: Date.now,
    allowed: () => (!isLyricsRunning() ? "off" : fragmentOf(ctx.settings(), mediaFragment).lyricsConsent ? "ok" : "consent"),
    cacheDays: () => fragmentOf(ctx.settings(), mediaFragment).lyricsCacheDays,
  });
  ctx.handle("media:lyrics", (_e, q: unknown) => {
    if (!q || typeof q !== "object") return { status: "error", error: "tham số" };
    const { title, artist, dur } = q as Record<string, unknown>;
    if (typeof title !== "string" || typeof artist !== "string" || title.length > 500 || artist.length > 500) return { status: "error", error: "tham số" };
    return lyrics.get(title, artist, typeof dur === "number" ? dur : 0);
  });
  ctx.handle("media:lyrics-clear", () => lyrics.clear());
  ctx.handle("media:lyrics-info", () => lyrics.size());
}

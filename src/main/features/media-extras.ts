import type { FeatureContext } from "../ipc-registry";
import { fragmentOf } from "../settings-fragments";
import mediaFragment from "../settings-fragments/media";
import { createLyricsService, isLyricsRunning, LYRICS_DIR } from "../modules/lyrics";
import { clampOffset } from "../../core/lyrics-lrc";
import { mods } from "../app/context";
import { applySettings } from "../app/settings-apply";
import { mergeFeatures } from "../settings-fragments";
import entFragment from "../settings-fragments/ent";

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
    offsetFor: (k: string) => fragmentOf(ctx.settings(), entFragment).media.lyricsOffsets[k] ?? 0,
  });
  ctx.handle("media:lyrics", (_e, q: unknown) => {
    if (!q || typeof q !== "object") return { status: "error", error: "tham số" };
    const { title, artist, dur } = q as Record<string, unknown>;
    if (typeof title !== "string" || typeof artist !== "string" || title.length > 500 || artist.length > 500) return { status: "error", error: "tham số" };
    return lyrics.get(title, artist, typeof dur === "number" ? dur : 0);
  });
  // M5: nhiều phiên SMTC, ghim phiên, chỉnh lệch lời, nguồn lời.
  ctx.handle("media:sessions", () => mods.mediaMod.sessions());
  ctx.handle("media:select", (_e, id: unknown) => (id === null ? mods.mediaMod.select(null) : typeof id === "string" && /^[0-9a-f-]{1,24}$/.test(id) ? mods.mediaMod.select(id) : false));
  // Xáo trộn / lặp trên phiên chính (nút ở thẻ nhạc, chỉ hiện khi caps có shuffle/repeat).
  ctx.handle("media:shuffle", (_e, on: unknown) => { if (typeof on !== "boolean") return false; mods.mediaMod.setShuffle(on); return true; });
  ctx.handle("media:repeat", (_e, mode: unknown) => { if (mode !== "off" && mode !== "all" && mode !== "one") return false; mods.mediaMod.setRepeat(mode); return true; });
  ctx.handle("media:lyricsOffset", async (_e, key: unknown, ms: unknown) => {
    if (typeof key !== "string" || !/^[A-Za-z0-9._:-]{1,120}$/.test(key) || typeof ms !== "number" || !Number.isFinite(ms)) return false;
    const cur = ctx.settings();
    const ent = fragmentOf(cur, entFragment);
    const offs = { ...ent.media.lyricsOffsets };
    const v = clampOffset(ms);
    if (v === 0) delete offs[key]; else offs[key] = v;
    const features = mergeFeatures(cur.features, { ent: { media: { ...ent.media, lyricsOffsets: offs } } });
    await applySettings({ ...cur, features }); // chờ ghi xong để renderer tải lại lời đọc đúng offset mới
    return true;
  });
  ctx.handle("media:lyricsSources", () => lyrics.sources());
  ctx.handle("media:lyrics-clear", () => lyrics.clear());
  ctx.handle("media:lyrics-info", () => lyrics.size());

  // Áp "tự chọn phiên chính" lúc khởi động và mỗi khi cài đặt "ent" đổi.
  const applyAuto = () => { try { mods.mediaMod.setAuto(fragmentOf(ctx.settings(), entFragment).media.autoPrimary); } catch { /* module media chưa chạy */ } };
  ctx.onSettings((next, prev) => { if (fragmentOf(next, entFragment) !== fragmentOf(prev, entFragment)) applyAuto(); });
  setTimeout(applyAuto, 0);
}

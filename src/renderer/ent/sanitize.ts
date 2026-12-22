// Làm sạch dữ liệu main đẩy về trước khi vào giao diện: dữ liệu hỏng → null/rỗng, không ném lỗi, không NaN.
import type { LyricsSourceInfo, MediaCap, MediaSessionBrief } from "../../core/ent-types";

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, fb = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
const str = (v: unknown, fb = "") => (typeof v === "string" ? v : fb);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function sanitizeSessions(x: unknown): MediaSessionBrief[] {
  const CAPS: readonly MediaCap[] = ["play", "pause", "toggle", "next", "prev", "seek", "shuffle", "repeat", "like"];
  return arr(x).flatMap((s) => { const o = rec(s), id = str(o.id); return id ? [{ id, app: str(o.app), title: str(o.title), artist: str(o.artist), playing: o.playing === true, caps: arr(o.caps).filter((c): c is MediaCap => CAPS.includes(c as MediaCap)) }] : []; });
}

export function sanitizeSources(x: unknown): LyricsSourceInfo[] {
  return arr(x).flatMap((s) => { const o = rec(s), id = str(o.id); return id ? [{ id, name: str(o.name, id), url: str(o.url), license: str(o.license), enabled: o.enabled === true }] : []; });
}

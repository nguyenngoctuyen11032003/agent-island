// Làm sạch dữ liệu main đẩy về trước khi vào giao diện: dữ liệu hỏng → null/rỗng, không ném lỗi, không NaN.
import type { BreakDue, BreakKind, GameHudData, GameState, LyricsSourceInfo, MediaCap, MediaSessionBrief, PlayRecord } from "../../core/ent-types";

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, fb = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
const str = (v: unknown, fb = "") => (typeof v === "string" ? v : fb);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const KINDS: readonly BreakKind[] = ["water", "eyes", "rest"];

export function sanitizeHud(x: unknown): GameHudData | undefined {
  const r = rec(x);
  if (!Object.keys(r).length) return undefined;
  const out: GameHudData = { sources: {}, at: num(r.at) };
  for (const k of ["cpu", "gpu", "cpuTemp", "gpuTemp", "ramPct", "vramPct", "fps"] as const) { const v = r[k]; if (typeof v === "number" && Number.isFinite(v)) out[k] = v; }
  for (const [k, v] of Object.entries(rec(r.sources))) if (typeof v === "string") out.sources[k] = v;
  return out;
}

export function sanitizeGame(x: unknown): GameState | null {
  const r = rec(x);
  if (typeof r.inGame !== "boolean") return null;
  const g = rec(r.gamepad), c = rec(r.current);
  const breaks: BreakDue[] = arr(r.breaks).flatMap((b) => { const o = rec(b); return KINDS.includes(o.kind as BreakKind) && typeof o.dueAt === "number" ? [{ kind: o.kind as BreakKind, dueAt: o.dueAt }] : []; });
  const out: GameState = { inGame: r.inGame, todayMs: Math.max(0, num(r.todayMs)), breaks, gamepad: { enabled: g.enabled === true, connected: g.connected === true } };
  if (str(c.exe)) { const cur: PlayRecord = { exe: str(c.exe), name: str(c.name, str(c.exe)), from: num(c.from) }; if (typeof c.to === "number") cur.to = c.to; out.current = cur; }
  const hud = sanitizeHud(r.hud);
  if (hud) out.hud = hud;
  return out;
}

export function sanitizeSessions(x: unknown): MediaSessionBrief[] {
  const CAPS: readonly MediaCap[] = ["play", "pause", "toggle", "next", "prev", "seek", "shuffle", "repeat", "like"];
  return arr(x).flatMap((s) => { const o = rec(s), id = str(o.id); return id ? [{ id, app: str(o.app), title: str(o.title), artist: str(o.artist), playing: o.playing === true, caps: arr(o.caps).filter((c): c is MediaCap => CAPS.includes(c as MediaCap)) }] : []; });
}

export function sanitizeSources(x: unknown): LyricsSourceInfo[] {
  return arr(x).flatMap((s) => { const o = rec(s), id = str(o.id); return id ? [{ id, name: str(o.name, id), url: str(o.url), license: str(o.license), enabled: o.enabled === true }] : []; });
}

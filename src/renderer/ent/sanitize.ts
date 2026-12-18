// Làm sạch dữ liệu main đẩy về trước khi vào giao diện: dữ liệu hỏng → null/rỗng, không ném lỗi, không NaN.
import type { AudioApp, AudioDevice, AudioState, BreakDue, BreakKind, DeadlineItem, Flashcard, GameHudData, GameState, LyricsSourceInfo, MediaCap, MediaSessionBrief, PlayRecord, ProgressChip, StudyState } from "../../core/ent-types";

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, fb = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
const unit = (v: unknown) => Math.min(1, Math.max(0, num(v)));
const str = (v: unknown, fb = "") => (typeof v === "string" ? v : fb);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function sanitizeAudio(x: unknown): AudioState | null {
  const r = rec(x);
  if (typeof r.available !== "boolean") return null;
  const m = rec(r.master);
  const apps: AudioApp[] = arr(r.apps).flatMap((a) => { const o = rec(a); const id = str(o.id); return id ? [{ id, exe: str(o.exe), name: str(o.name, str(o.exe, id)), pid: num(o.pid), volume: unit(o.volume), muted: o.muted === true, peak: unit(o.peak), active: o.active === true }] : []; });
  const devices: AudioDevice[] = arr(r.devices).flatMap((d) => {
    const o = rec(d), id = str(o.id);
    if (!id) return [];
    const dev: AudioDevice = { id, name: str(o.name, id), isDefault: o.isDefault === true };
    if (typeof o.battery === "number" && Number.isFinite(o.battery) && o.battery >= 0 && o.battery <= 100) dev.battery = Math.round(o.battery);
    if (o.bluetooth === true) dev.bluetooth = true;
    return [dev];
  });
  const out: AudioState = { available: r.available, master: { volume: unit(m.volume), muted: m.muted === true, peak: unit(m.peak) }, apps, devices, canSwitchDevice: r.canSwitchDevice === true, at: num(r.at) };
  if (typeof r.reason === "string") out.reason = r.reason;
  const rc = rec(r.recovering);
  if (rc.phase === "recovering" || rc.phase === "starting" || rc.phase === "failed") {
    out.recovering = { phase: rc.phase, attempt: Math.max(0, Math.round(num(rc.attempt))), maxAttempts: Math.max(0, Math.round(num(rc.maxAttempts))), ...(typeof rc.retryInMs === "number" && Number.isFinite(rc.retryInMs) && rc.retryInMs >= 0 ? { retryInMs: rc.retryInMs } : {}) };
  }
  return out;
}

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

export function sanitizeChips(x: unknown): ProgressChip[] {
  return arr(x).flatMap((c) => {
    const o = rec(c), id = str(o.id);
    if (!id || (o.kind !== "download" && o.kind !== "copy")) return [];
    const state = o.state === "done" || o.state === "stalled" ? o.state : "active";
    const chip: ProgressChip = { id, kind: o.kind, name: str(o.name, id), bytes: Math.max(0, num(o.bytes)), state, since: num(o.since) };
    if (typeof o.totalBytes === "number" && o.totalBytes > 0) chip.totalBytes = o.totalBytes;
    if (typeof o.pct === "number" && Number.isFinite(o.pct)) chip.pct = Math.min(100, Math.max(0, o.pct));
    if (typeof o.rate === "number" && Number.isFinite(o.rate) && o.rate >= 0) chip.rate = o.rate;
    return [chip];
  });
}

export function sanitizeCard(x: unknown): Flashcard | null {
  const o = rec(x), id = str(o.id);
  if (!id || !str(o.q)) return null;
  const c: Flashcard = { id, q: str(o.q), a: str(o.a), due: num(o.due), interval: num(o.interval), ease: num(o.ease, 2.5), reps: num(o.reps) };
  if (typeof o.subject === "string") c.subject = o.subject;
  if (typeof o.src === "string") c.src = o.src;
  return c;
}

export function sanitizeStudy(x: unknown): StudyState | null {
  const r = rec(x);
  if (!Array.isArray(r.subjects) && !Array.isArray(r.deadlines) && typeof r.totalCards !== "number") return null;
  const subjects = arr(r.subjects).flatMap((s) => { const o = rec(s); return str(o.id) && str(o.name) ? [{ id: str(o.id), name: str(o.name), color: str(o.color, "#7b8cff") }] : []; });
  const deadlines: DeadlineItem[] = arr(r.deadlines).flatMap((d) => { const o = rec(d); if (!str(o.key) || typeof o.at !== "number" || !Number.isFinite(o.at)) return []; const it: DeadlineItem = { key: str(o.key), title: str(o.title, "?"), at: o.at, fromCalendar: o.fromCalendar === true }; if (typeof o.subject === "string") it.subject = o.subject; return [it]; });
  const focus: Record<string, number> = {};
  for (const [k, v] of Object.entries(rec(r.todayFocusMsBySubject))) if (typeof v === "number" && Number.isFinite(v) && v > 0) focus[k] = v;
  const out: StudyState = { subjects, todayFocusMsBySubject: focus, deadlines, dueCards: Math.max(0, num(r.dueCards)), totalCards: Math.max(0, num(r.totalCards)) };
  if (typeof r.activeSubject === "string") out.activeSubject = r.activeSubject;
  return out;
}

export function sanitizeSessions(x: unknown): MediaSessionBrief[] {
  const CAPS: readonly MediaCap[] = ["play", "pause", "toggle", "next", "prev", "seek", "shuffle", "repeat", "like"];
  return arr(x).flatMap((s) => { const o = rec(s), id = str(o.id); return id ? [{ id, app: str(o.app), title: str(o.title), artist: str(o.artist), playing: o.playing === true, caps: arr(o.caps).filter((c): c is MediaCap => CAPS.includes(c as MediaCap)) }] : []; });
}

export function sanitizeSources(x: unknown): LyricsSourceInfo[] {
  return arr(x).flatMap((s) => { const o = rec(s), id = str(o.id); return id ? [{ id, name: str(o.name, id), url: str(o.url), license: str(o.license), enabled: o.enabled === true }] : []; });
}

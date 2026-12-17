// Gộp cài đặt "ent" từ settings.features.ent với mặc định: kiểm kiểu và kẹp khoảng, không bao giờ ném lỗi hay trả NaN.
// main vẫn là nơi kiểm lại (validate của fragment); đây chỉ để giao diện không vỡ khi dữ liệu thiếu/hỏng.
import { DEFAULT_ENT_SETTINGS, type EntSettings, type StudySubject } from "../../core/ent-types";

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const bool = (v: unknown, fb: boolean) => (typeof v === "boolean" ? v : fb);
const int = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fb);
const str = (v: unknown, fb: string) => (typeof v === "string" ? v : fb);

export const LYRICS_OFFSET_MAX = 10_000;
export const MAX_SUBJECTS = 12;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeSubjects(v: unknown): StudySubject[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: StudySubject[] = [];
  for (const x of v) {
    const r = rec(x);
    const id = str(r.id, "").trim(), name = str(r.name, "").trim();
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: [...name].slice(0, 40).join(""), color: COLOR_RE.test(str(r.color, "")) ? str(r.color, "") : "#7b8cff" });
    if (out.length >= MAX_SUBJECTS) break;
  }
  return out;
}

export function mergeEnt(raw: unknown): EntSettings {
  const d = DEFAULT_ENT_SETTINGS, r = rec(raw);
  const media = rec(r.media), audio = rec(r.audio), game = rec(r.game), breaks = rec(game.breaks), movie = rec(r.movie), chips = rec(r.chips), study = rec(r.study);
  const brk = (k: "water" | "eyes", fb: { enabled: boolean; everyMin: number }) => { const b = rec(breaks[k]); return { enabled: bool(b.enabled, fb.enabled), everyMin: int(b.everyMin, 5, 480, fb.everyMin) }; };
  const offsets: Record<string, number> = {};
  for (const [k, v] of Object.entries(rec(media.lyricsOffsets))) if (typeof v === "number" && Number.isFinite(v)) offsets[k] = int(v, -LYRICS_OFFSET_MAX, LYRICS_OFFSET_MAX, 0);
  const rest = rec(breaks.rest);
  return {
    media: { autoPrimary: bool(media.autoPrimary, d.media.autoPrimary), tintFromCover: bool(media.tintFromCover, d.media.tintFromCover), visualizer: bool(media.visualizer, d.media.visualizer), lyricsOffsets: offsets },
    audio: { allowDeviceSwitch: bool(audio.allowDeviceSwitch, d.audio.allowDeviceSwitch) },
    game: {
      hud: bool(game.hud, d.game.hud), urgentSound: bool(game.urgentSound, d.game.urgentSound),
      breaks: { water: brk("water", d.game.breaks.water), eyes: brk("eyes", d.game.breaks.eyes), rest: { enabled: bool(rest.enabled, d.game.breaks.rest.enabled), afterMin: int(rest.afterMin, 15, 720, d.game.breaks.rest.afterMin) } },
      gamepad: bool(game.gamepad, d.game.gamepad), handheld: bool(game.handheld, d.game.handheld), keepHistory: bool(game.keepHistory, d.game.keepHistory),
    },
    movie: { summaryOnPause: bool(movie.summaryOnPause, d.movie.summaryOnPause) },
    chips: { downloads: bool(chips.downloads, d.chips.downloads), downloadsDir: str(chips.downloadsDir, d.chips.downloadsDir), copies: bool(chips.copies, d.chips.copies) },
    study: { subjects: sanitizeSubjects(study.subjects), deadlinesFromCalendar: bool(study.deadlinesFromCalendar, d.study.deadlinesFromCalendar) },
  };
}

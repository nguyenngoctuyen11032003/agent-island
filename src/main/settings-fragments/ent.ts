import { DEFAULT_ENT_SETTINGS, type EntSettings, type StudySubject } from "../../core/ent-types";
import { defineFragment } from "./types";
import { bool, int, record, str } from "./validate";

/** Cài đặt "ent" (M5): nhạc/media, âm thanh, game, xem phim, chip tiến độ, học tập. Renderer đọc settings.features.ent; đổi qua settings:set hoặc kênh riêng. */
export type EntFragment = EntSettings;

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, "").trim();
const COLOR = /^#[0-9a-fA-F]{6}$/;
const SUBJECT_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const OFFSET_KEY = /^[A-Za-z0-9._:-]{1,120}$/;

function subjects(v: unknown, fb: StudySubject[]): StudySubject[] {
  if (!Array.isArray(v)) return fb;
  const out: StudySubject[] = [];
  const seen = new Set<string>();
  for (const x of v.slice(0, 30)) {
    const r = record(x);
    const id = typeof r.id === "string" ? r.id : "";
    const name = clean(str(r.name, 40, ""));
    if (!SUBJECT_ID.test(id) || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, color: typeof r.color === "string" && COLOR.test(r.color) ? r.color : "#6aa3ff" });
  }
  return out;
}
function offsets(v: unknown, fb: Record<string, number>): Record<string, number> {
  if (v === undefined) return fb;
  const out: Record<string, number> = {};
  let n = 0;
  for (const [k, x] of Object.entries(record(v))) {
    if (!OFFSET_KEY.test(k) || typeof x !== "number" || !Number.isFinite(x)) continue;
    const ms = Math.max(-10_000, Math.min(10_000, Math.round(x)));
    if (ms !== 0 && n++ < 500) out[k] = ms;
  }
  return out;
}

const ent = defineFragment<EntFragment>({
  ns: "ent",
  defaults: structuredClone(DEFAULT_ENT_SETTINGS),
  validate: (raw, fb) => {
    const r = record(raw);
    const m = record(r.media), a = record(r.audio), g = record(r.game), mv = record(r.movie), c = record(r.chips), s = record(r.study);
    const b = record(g.breaks);
    const brk = <K extends "water" | "eyes" | "rest">(k: K, key: K extends "rest" ? "afterMin" : "everyMin", def: number) => {
      const x = record(b[k]);
      const f = fb.game.breaks[k] as unknown as Record<string, number | boolean>;
      return { enabled: bool(x.enabled, f.enabled as boolean), [key]: int(x[key], 5, 600, (f[key] as number | undefined) ?? def) };
    };
    return {
      media: {
        autoPrimary: bool(m.autoPrimary, fb.media.autoPrimary), tintFromCover: bool(m.tintFromCover, fb.media.tintFromCover),
        visualizer: bool(m.visualizer, fb.media.visualizer), lyricsOffsets: offsets(m.lyricsOffsets, fb.media.lyricsOffsets),
      },
      audio: { allowDeviceSwitch: bool(a.allowDeviceSwitch, fb.audio.allowDeviceSwitch) },
      game: {
        hud: bool(g.hud, fb.game.hud), urgentSound: bool(g.urgentSound, fb.game.urgentSound),
        breaks: { water: brk("water", "everyMin", 45), eyes: brk("eyes", "everyMin", 20), rest: brk("rest", "afterMin", 120) } as EntSettings["game"]["breaks"],
        gamepad: bool(g.gamepad, fb.game.gamepad), handheld: bool(g.handheld, fb.game.handheld), keepHistory: bool(g.keepHistory, fb.game.keepHistory),
      },
      movie: { summaryOnPause: bool(mv.summaryOnPause, fb.movie.summaryOnPause) },
      chips: {
        downloads: bool(c.downloads, fb.chips.downloads),
        downloadsDir: typeof c.downloadsDir === "string" ? clean(c.downloadsDir).slice(0, 400) : fb.chips.downloadsDir,
        copies: bool(c.copies, fb.chips.copies),
      },
      study: { subjects: subjects(s.subjects, fb.study.subjects), deadlinesFromCalendar: bool(s.deadlinesFromCalendar, fb.study.deadlinesFromCalendar) },
    };
  },
  dataNotice: {
    vi: "Giải trí và học tập: nhạc đọc phiên phát của Windows (tên bài, nghệ sĩ, ảnh bìa); âm thanh chỉ đọc/đặt âm lượng từng ứng dụng, không mở micro; HUD game đọc tải CPU/GPU/nhiệt độ từ Windows, không chạm tiến trình game; chip tải xuống chỉ đọc tên và dung lượng tệp trong thư mục Tải xuống; học tập lưu thẻ ghi nhớ trên máy này. Mọi thứ mặc định tắt hoặc ở mức nhẹ nhất, không gửi đi đâu (trừ lời bài hát: xem mục Nhạc).",
    en: "Entertainment and study: music reads the Windows media session (title, artist, cover); audio only reads/sets per-app volume and never opens the microphone; the game HUD reads CPU/GPU/temperature from Windows without touching game processes; download chips only read file names and sizes in your Downloads folder; study keeps flashcards on this PC. Everything is off or minimal by default and nothing is sent anywhere (except lyrics: see Music).",
  },
});
export default ent;

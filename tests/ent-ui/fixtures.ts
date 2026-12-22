import type { Flashcard, GameHudData, GameState, MediaSessionBrief, StudyState } from "../../src/core/ent-types";
import type { MediaState } from "../../src/renderer/MediaTab";

export const MIN = 60_000;
export const NOW = new Date(2026, 0, 5, 10, 0, 0).getTime();

export const media = (p: Partial<MediaState> = {}): MediaState => ({ app: "Spotify", title: "Hãy trao cho anh", artist: "Sơn Tùng M-TP", status: "Playing", pos: 30, dur: 240, at: NOW, ...p });

export const sessions: MediaSessionBrief[] = [
  { id: "a1", app: "Spotify", title: "Hãy trao cho anh", artist: "Sơn Tùng M-TP", playing: true, caps: ["toggle", "next", "prev", "seek"] },
  { id: "b2", app: "Chrome", title: "Phim tài liệu về biển", artist: "", playing: false, caps: ["toggle"] },
];

export const hud = (p: Partial<GameHudData> = {}): GameHudData => ({ cpu: 42, gpu: 77, cpuTemp: 65, ramPct: 58, sources: { cpu: "perf-counter", gpu: "nvidia-smi", ram: "perf-counter" }, at: NOW, ...p });

export const gameState = (p: Partial<GameState> = {}): GameState => ({ inGame: false, todayMs: 135 * MIN, breaks: [{ kind: "water", dueAt: NOW - 7 * MIN }, { kind: "eyes", dueAt: NOW - MIN }], gamepad: { enabled: true, connected: false }, ...p });


export const card = (p: Partial<Flashcard> = {}): Flashcard => ({ id: "k1", q: "Thủ đô của Việt Nam?", a: "Hà Nội", due: NOW, interval: 1, ease: 2.5, reps: 0, ...p });

export const study = (p: Partial<StudyState> = {}): StudyState => ({
  subjects: [{ id: "toan", name: "Toán", color: "#7b8cff" }, { id: "van", name: "Văn", color: "#ffb347" }],
  activeSubject: "toan", todayFocusMsBySubject: { toan: 25 * MIN },
  deadlines: [
    { key: "d1", title: "Nộp bài tập giải tích", at: NOW + 30 * 3_600_000, subject: "toan", fromCalendar: false },
    { key: "d2", title: "Thi giữa kỳ", at: NOW + 3 * 86_400_000, fromCalendar: true },
    { key: "d3", title: "Bài đã trễ", at: NOW - 2 * 3_600_000, fromCalendar: false },
  ],
  dueCards: 3, totalCards: 10, ...p,
});

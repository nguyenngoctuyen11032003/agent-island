import { app, powerMonitor, shell } from "electron";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBreakScheduler, createPlayTracker, gameDigestText, type BreakScheduler, type PlayTracker } from "../../core/ent-game";
import type { BreakKind, EntSettings, GameHudData, GameState, PlayRecord } from "../../core/ent-types";
import { ctx as appCtx, mods } from "../app/context";
import { createAudioService, type AudioService } from "../audio";
import { createChipsService, type ChipsService } from "../chips/service";
import { createGamepad, type Gamepad } from "../game/gamepad";
import { createHudSampler, type HudSampler } from "../game/hud";
import { DATA_DIR } from "../paths";
import { fragmentOf } from "../settings-fragments";
import entFragment from "../settings-fragments/ent";
import { createStudyService, type StudyService } from "../study/store";
import { getCalendarService } from "./calendar";
import type { MainModule, ModuleContext } from "./host";
import { defaultNotesDir } from "./notes";
import { currentProfileId, profileApi } from "./profile";
// Ghi script bằng cùng cơ chế với các module PowerShell khác (BOM, tránh EBUSY).
import { writeScript as writeScriptSafe } from "./ps";

/**
 * Bốn module giải trí/học tập của M5 (audio, game, chips, study). Đây là chỗ DUY NHẤT biết tới electron; lõi và dịch vụ chạy được ngoài Electron.
 * Mỗi module mặc định theo bảng DEFAULTS.modules (audio, chips, study TẮT; game BẬT nhưng nhắc nghỉ/HUD/tay cầm mặc định tắt).
 * Cầu nối với IPC: features/ent.ts gọi `entApi`, và `bindEnt` cho phép phát sự kiện/lưu cài đặt.
 */
export interface EntBinding {
  broadcast(channel: string, data?: unknown): void;
  patchSettings(p: Partial<EntSettings>): EntSettings;
}
let binding: EntBinding | undefined;
export const bindEnt = (b: EntBinding) => { binding = b; };
const cast = (ch: string, d?: unknown) => binding?.broadcast(ch, d);
export const entSettings = (): EntSettings => fragmentOf(appCtx.settings, entFragment);
const lang = (): "vi" | "en" => (appCtx.settings.language === "en" ? "en" : "vi");
const log = (m: string) => { try { console.log(`[ent] ${m}`); } catch { /* bỏ qua */ } };

// ---------------------------------------------------------------- Âm thanh

let audio: AudioService | undefined;
let audioUnsub: (() => void) | undefined;
let audioStarted = false;
const audioEnsure = (): AudioService | undefined => { if (audio && !audioStarted) { audioStarted = true; audio.start(); } return audio; };

export const audioModule: MainModule = {
  id: "audio",
  requiredPermissions: ["Âm thanh: chỉ đọc và đặt âm lượng từng ứng dụng qua Windows (Core Audio); không mở micro, không ghi âm."],
  start() {
    audio = createAudioService({ allowSwitch: () => entSettings().audio.allowDeviceSwitch, log });
    audioUnsub = audio.onChange((s) => cast("audio:changed", s));
    audioStarted = false; // helper chỉ chạy khi giao diện cần (mở bảng âm thanh / bật visualizer)
  },
  stop() { audioUnsub?.(); audioUnsub = undefined; try { audio?.stop(); } catch { /* đang tắt */ } audio = undefined; audioStarted = false; },
};

// ---------------------------------------------------------------- Game

interface GameRt {
  mctx: ModuleContext;
  tracker: PlayTracker;
  sched: BreakScheduler;
  hud: HudSampler;
  hudTimer?: NodeJS.Timeout;
  pad?: Gamepad;
  timer: NodeJS.Timeout;
  tickAt: number;
  saveAt: number;
  dirty: boolean;
  lastKey: string;
  hudData?: GameHudData;
  inGame: boolean;
}
let game: GameRt | undefined;
let locked = false;
let gameUnsub: Array<() => void> = [];
const GAME_FILE = () => join(DATA_DIR, "game.json");

function loadGame(): { tracker?: unknown; sched?: unknown } {
  try { const j = JSON.parse(readFileSync(GAME_FILE(), "utf8")) as Record<string, unknown>; return { tracker: j.tracker, sched: j.sched }; } catch { return {}; }
}
function saveGame(g: GameRt): void {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    const keep = entSettings().game.keepHistory;
    const tmp = `${GAME_FILE()}.tmp`;
    writeFileSync(tmp, JSON.stringify({ v: 1, tracker: keep ? g.tracker.snapshot() : undefined, sched: g.sched.snapshot() }));
    renameSync(tmp, GAME_FILE());
    g.dirty = false; g.saveAt = Date.now();
  } catch { /* ổ đĩa đầy: bỏ qua */ }
}

const BREAK_TEXT: Record<"vi" | "en", Record<BreakKind, [string, string]>> = {
  vi: { water: ["Uống nước", "Đã đến lúc uống một ly nước"], eyes: ["Nghỉ mắt", "Nhìn xa 20 giây (quy tắc 20-20-20)"], rest: ["Nghỉ ngơi", "Bạn đã dùng máy lâu, đứng dậy vận động một chút"] },
  en: { water: ["Drink water", "Time for a glass of water"], eyes: ["Rest your eyes", "Look far away for 20 seconds (20-20-20 rule)"], rest: ["Take a break", "You've been at it a while, stand up and move"] },
};
const BREAK_ICON: Record<BreakKind, string> = { water: "coffee", eyes: "eye", rest: "timer" };

function gameState(g: GameRt, now: number): GameState {
  const s = entSettings();
  const cur = g.tracker.current();
  return {
    inGame: g.inGame, ...(cur ? { current: cur } : {}), todayMs: g.tracker.todayMs(now), breaks: g.sched.held(),
    ...(g.hudData ? { hud: g.hudData } : {}), gamepad: { enabled: s.game.gamepad, connected: !!g.pad?.connected() },
  };
}
function publishGame(g: GameRt, force = false): void {
  const now = Date.now();
  const st = gameState(g, now);
  const key = JSON.stringify([st.inGame, st.current?.from, st.breaks, st.gamepad, Math.floor(st.todayMs / 60_000)]);
  if (!force && key === g.lastKey) return;
  g.lastKey = key;
  g.mctx.setData(st);
  cast("game:changed", st);
}
function syncPad(g: GameRt): void {
  const want = entSettings().game.gamepad && process.platform === "win32";
  if (want && !g.pad) {
    g.pad = createGamepad({
      onEvent: (e) => { if (e.type === "nav") cast("game:gamepad", e.action); else publishGame(g, true); },
      writeScript: writeScriptSafe,
    });
    g.pad.start();
  } else if (!want && g.pad) { g.pad.stop(); g.pad = undefined; publishGame(g, true); }
  g.pad?.setSuspended(g.inGame);
}

function gameTick(g: GameRt): void {
  const now = Date.now();
  const s = entSettings();
  const profile = currentProfileId();
  const inGame = profile === "game";
  g.inGame = inGame;
  const exe = profileApi.foregroundExe();
  const events = g.tracker.update(now, inGame, exe || undefined, exe || undefined);
  if (events.length) g.dirty = true;
  for (const e of events) {
    if (e.type === "exit") {
      const dg = gameDigestText(e.record, { todayMs: g.tracker.todayMs(now), sessionsToday: g.tracker.sessionsToday(now) });
      g.mctx.log(`phiên game ${dg.name}: ${Math.round(dg.durationMs / 60000)} phút`);
    }
  }
  if (now - g.tickAt >= 10_000) {
    g.tickAt = now;
    let idle = 0; try { idle = powerMonitor.getSystemIdleTime(); } catch { /* không đọc được */ }
    const r = g.sched.tick(now, { active: !locked && idle < 120, inGame });
    g.dirty = true;
    if (r.notice) {
      const kinds = r.notice.kinds;
      const t = BREAK_TEXT[lang()];
      const first = kinds[0] as BreakKind;
      g.mctx.emit({ key: "break", priority: 2, persistent: false, expiresAt: now + 20_000, summary: { icon: BREAK_ICON[first], text: kinds.map((k) => t[k][0]).join(" · "), sub: t[first][1], tone: "info" }, data: { kinds } });
      if (s.game.urgentSound) g.mctx.chime("done");
    }
  }
  syncPad(g);
  publishGame(g);
  if (g.dirty && now - g.saveAt > 30_000) saveGame(g);
}

export const gameModule: MainModule = {
  id: "game",
  requiredPermissions: ["Game: chỉ đọc cửa sổ đang dùng (đã có ở hồ sơ ngữ cảnh), tải CPU/GPU/nhiệt độ từ Windows và tay cầm XInput. Không chạm tiến trình game."],
  start(mctx: ModuleContext) {
    const s = entSettings();
    const saved = loadGame();
    const tracker = createPlayTracker(saved.tracker);
    const sched = createBreakScheduler(s.game.breaks, saved.sched);
    const hud = createHudSampler();
    const g: GameRt = { mctx, tracker, sched, hud, tickAt: 0, saveAt: Date.now(), dirty: false, lastKey: "", inGame: false, timer: setInterval(() => { try { gameTick(g); } catch (e) { mctx.log(`tick lỗi: ${(e as Error).message}`); } }, 4000) };
    g.timer.unref?.();
    game = g;
    const on = (ev: string, fn: () => void) => { (powerMonitor as unknown as { on(e: string, f: () => void): void }).on(ev, fn); gameUnsub.push(() => (powerMonitor as unknown as { removeListener(e: string, f: () => void): void }).removeListener(ev, fn)); };
    on("lock-screen", () => { locked = true; });
    on("unlock-screen", () => { locked = false; });
    publishGame(g, true);
  },
  stop() {
    const g = game; game = undefined;
    for (const u of gameUnsub) u();
    gameUnsub = [];
    if (!g) return;
    clearInterval(g.timer);
    if (g.hudTimer) clearInterval(g.hudTimer);
    try { g.hud.stop(); } catch { /* đang tắt */ }
    try { g.pad?.stop(); } catch { /* đang tắt */ }
    saveGame(g);
  },
};

// ---------------------------------------------------------------- Chip tiến độ

let chips: ChipsService | undefined;
let chipsMctx: ModuleContext | undefined;
export const chipsModule: MainModule = {
  id: "chips",
  requiredPermissions: ["Chip tiến độ: chỉ đọc tên và dung lượng tệp trong thư mục Tải xuống (không đọc nội dung)."],
  start(mctx: ModuleContext) {
    chipsMctx = mctx;
    chips = createChipsService({
      defaultDownloadsDir: app.getPath("downloads"),
      onChange: (list) => {
        cast("chips:changed", list);
        mctx.setData(list);
        const active = list.filter((c) => c.state === "active");
        if (!active.length) { mctx.remove("downloads"); return; }
        const c = active[0]!;
        const pct = c.pct !== undefined ? ` ${Math.round(c.pct)}%` : "";
        mctx.emit({ key: "downloads", priority: 1, persistent: true, summary: { icon: "download", text: `${c.name}${pct}`, sub: active.length > 1 ? `+${active.length - 1}` : undefined, tone: "info" }, data: { count: active.length } });
      },
    });
    const c = entSettings().chips;
    chips.configure({ downloads: c.downloads, downloadsDir: c.downloadsDir });
  },
  stop() { try { chips?.stop(); } catch { /* đang tắt */ } chips = undefined; chipsMctx?.remove("downloads"); chipsMctx = undefined; },
};

// ---------------------------------------------------------------- Học tập

let study: StudyService | undefined;
let studyTimer: NodeJS.Timeout | undefined;
export const studyActiveSubject = (): string | undefined => study?.activeSubject();
export const studyModule: MainModule = {
  id: "study",
  requiredPermissions: ["Học tập: lưu thẻ ghi nhớ và hạn nộp trên máy này; đọc (không sửa) ghi chú .md/.txt trong thư mục ghi chú khi bạn bấm nhập."],
  start(mctx: ModuleContext) {
    const dir = join(app.getPath("userData"), "study");
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const svc = createStudyService({
      dir,
      getCalendarItems: () => { try { return getCalendarService().state().items ?? []; } catch { return []; } },
      deadlinesFromCalendar: () => entSettings().study.deadlinesFromCalendar,
      onChange: () => { cast("study:changed", svc.state()); mctx.setData(svc.state()); refresh(); },
      onSubjectsChanged: (subjects) => { binding?.patchSettings({ study: { ...entSettings().study, subjects } }); },
    });
    study = svc;
    svc.seedSubjects(entSettings().study.subjects);
    mods.pomodoroMod.setOnFocusDone((subject, ms) => svc.recordFocus(subject, ms));
    // Hạn nộp gần nhất trong 24 giờ hiện thành hoạt động có đếm ngược.
    const refresh = () => {
      const now = Date.now();
      const next = svc.state().deadlines.filter((d) => d.at > now && d.at - now < 24 * 3600_000)[0];
      if (!next) { mctx.remove("deadline"); return; }
      mctx.emit({ key: "deadline", priority: 1, persistent: true, summary: { icon: "calendar", text: next.title, tone: "wait", countdownTo: next.at }, data: { key: next.key } });
    };
    studyTimer = setInterval(refresh, 60_000);
    studyTimer.unref?.();
    refresh();
  },
  stop() {
    if (studyTimer) clearInterval(studyTimer);
    studyTimer = undefined; study = undefined;
    try { mods.pomodoroMod.setOnFocusDone(undefined); } catch { /* đang tắt */ }
  },
};

// ---------------------------------------------------------------- API cho features/ent.ts

export const entApi = {
  audio: {
    state: () => audioEnsure()?.state() ?? null,
    setVolume: (id: string, v: number) => audioEnsure()?.setVolume(id, v) ?? false,
    setMute: (id: string, m: boolean) => audioEnsure()?.setMute(id, m) ?? false,
    setDevice: async (id: string) => (await audioEnsure()?.setDevice(id)) ?? { ok: false, error: "off" },
    meter: (on: boolean) => (on ? audioEnsure()?.meter(true) : audio?.meter(false)) ?? false,
  },
  game: {
    state: (): GameState | null => (game ? gameState(game, Date.now()) : null),
    hud(on: boolean): boolean {
      const g = game;
      if (!g) return false;
      const want = on && entSettings().game.hud;
      if (want && !g.hud.running()) {
        g.hud.start();
        g.hudTimer = setInterval(() => { g.hudData = g.hud.read(); cast("game:changed", gameState(g, Date.now())); }, 2000);
        g.hudTimer.unref?.();
      } else if (!want && g.hud.running()) {
        g.hud.stop();
        if (g.hudTimer) clearInterval(g.hudTimer);
        g.hudTimer = undefined; g.hudData = undefined;
      }
      return want;
    },
    snoozeBreak: (k: BreakKind, min: number) => !!game && game.sched.snooze(k, min, Date.now()),
    doneBreak: (k: BreakKind) => !!game && game.sched.done(k, Date.now()),
    history: (): PlayRecord[] => (game && entSettings().game.keepHistory ? game.tracker.history() : []),
    clearHistory(): boolean { if (!game) return false; game.tracker.clearHistory(); saveGame(game); publishGame(game, true); return true; },
  },
  chips: {
    state: () => chips?.state() ?? [],
    dismiss: (id: unknown) => chips?.dismiss(id) ?? false,
    openDir(id: unknown): boolean { const p = chips?.pathOf(id); if (!p) return false; shell.showItemInFolder(p); return true; },
  },
  study: {
    svc: (): StudyService | undefined => study,
    notesDir: () => appCtx.settings.notesDir || defaultNotesDir(),
  },
  /** Áp cài đặt khi đổi (gọi từ features/ent.ts qua onSettings). */
  applySettings(): void {
    const s = entSettings();
    audio?.applySettings();
    chips?.configure({ downloads: s.chips.downloads, downloadsDir: s.chips.downloadsDir });
    if (game) {
      game.sched.configure(s.game.breaks);
      if (!s.game.keepHistory) game.tracker.clearHistory();
      if (!s.game.hud && game.hud.running()) entApi.game.hud(false);
      syncPad(game);
      publishGame(game, true);
    }
    try { mods.mediaMod.setAuto(s.media.autoPrimary); } catch { /* module media chưa chạy */ }
  },
};

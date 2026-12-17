import { powerMonitor, screen } from "electron";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "../paths";

const PROFILE_OVERRIDE_FILE = join(DATA_DIR, "profile-override.json");
import { buildAftercare } from "../../core/profile-aftercare";
import { mergeProfiles } from "../../core/profile-detect";
import { clearOverride, cycleOverride, excludeApp, explainBecause, initialEngineState, learnWrong, profileView as viewFrom, restoreOverride, setOverride, step, type BecauseLine, type EngineState } from "../../core/profile-engine";
import type { AftercareCard, Profile, ProfileId, ProfileSettings, ProfileSnapshot, ProfileState, ProfileView, Signals } from "../../core/profile-types";
import { ctx as appCtx, mods } from "../app/context";
import { alive } from "../integrate";
import { foregroundIntervalMs } from "../../core/poll-pace";
import { isPowerSaving, onPowerSaving } from "../power";
import { createSignalCollector, type SignalCollector } from "../profiles/collector";
import { fragmentOf } from "../settings-fragments";
import profilesFragment from "../settings-fragments/profiles";
import { getMeetingCertainty } from "./calendar";
import { getInbox } from "./inbox";
import type { MainModule, ModuleContext } from "./host";

/**
 * Module "profile" (M4): thu tín hiệu (collector) → bộ nhận diện (core/profile-engine) → hồ sơ hiện tại + chính sách.
 * Đây là chỗ DUY NHẤT của hồ sơ biết tới electron; lõi và bộ thu tín hiệu chạy được ngoài Electron.
 * Trọng tài (app/snapshot.ts) đọc `profileView()`; hộp thư và lịch đọc `profileQuiet()`. Module tắt → trả undefined/false: hành vi cũ.
 */
export interface ProfileBinding {
  broadcast(channel: string, data?: unknown): void;
  patchSettings(p: Partial<ProfileSettings>): ProfileSettings;
}
/** Ghi đè thủ công sống qua khởi động lại (A3-03): lưu {profile, until, setAt}; khi nạp chỉ nhận nếu còn hạn. Lỗi đĩa không làm hỏng hồ sơ. */
function saveOverride(e: EngineState): void {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    const tmp = PROFILE_OVERRIDE_FILE + ".tmp";
    writeFileSync(tmp, JSON.stringify(e.override ?? null));
    renameSync(tmp, PROFILE_OVERRIDE_FILE);
  } catch { /* không lưu được: chỉ mất khả năng giữ qua khởi động lại */ }
}
function loadOverride(profiles: Profile[], now: number) {
  try { return restoreOverride(JSON.parse(readFileSync(PROFILE_OVERRIDE_FILE, "utf8")), profiles, now); } catch { return undefined; }
}
let binding: ProfileBinding | undefined;
export const bindProfile = (b: ProfileBinding) => { binding = b; };

interface Runtime {
  collector: SignalCollector;
  engine: EngineState;
  state: ProfileState;
  signals: Signals;
  profiles: Profile[];
  snap: ProfileSnapshot;
  cards: AftercareCard[];
  dismissed: Set<string>;
  seenEnded: number;
  hidden: number;
  mctx: ModuleContext;
  timer?: NodeJS.Timeout;
  key: string;
}
let rt: Runtime | undefined;

const settingsNow = (): ProfileSettings => fragmentOf(appCtx.settings, profilesFragment);
const lang = (): "vi" | "en" => (appCtx.settings.language === "en" ? "en" : "vi");

const VI: Record<string, (d: string) => string> = {
  calendar: () => "lịch có cuộc họp", "call-app": (d) => (d ? `mic/camera đang dùng (${d})` : "mic/camera đang dùng"), "meeting-app-foreground": (d) => `đang dùng ${d}`,
  pomodoro: () => "phiên tập trung đang chạy", "qns-presentation": () => "Windows ở chế độ trình chiếu", "slideshow-window": () => "PowerPoint đang trình chiếu",
  "capture-app": (d) => (d ? `đang chia sẻ màn hình (${d})` : "đang chia sẻ màn hình"), "fullscreen-video": (d) => `video toàn màn hình (${d})`, "media-playing": () => "đang phát media",
  "player-app": (d) => `trình phát ${d}`, "game-app": (d) => `game ${d}`, "qns-d3d": () => "ứng dụng đồ họa toàn màn hình", schedule: () => "đến khung giờ ngủ", idle: () => "không thao tác",
  locked: () => "máy đã khóa", battery: () => "pin yếu", "manual-privacy": () => "bạn bật che riêng tư", "windows-focus": () => "Windows đang ở giờ yên lặng", override: () => "bạn đặt thủ công", default: () => "không có ngữ cảnh đặc biệt",
};
const EN: Record<string, (d: string) => string> = {
  calendar: () => "calendar meeting", "call-app": (d) => (d ? `mic/camera in use (${d})` : "mic/camera in use"), "meeting-app-foreground": (d) => `using ${d}`,
  pomodoro: () => "focus session running", "qns-presentation": () => "Windows presentation mode", "slideshow-window": () => "PowerPoint slideshow",
  "capture-app": (d) => (d ? `sharing screen (${d})` : "sharing screen"), "fullscreen-video": (d) => `fullscreen video (${d})`, "media-playing": () => "media playing",
  "player-app": (d) => `player ${d}`, "game-app": (d) => `game ${d}`, "qns-d3d": () => "fullscreen graphics app", schedule: () => "sleep hours", idle: () => "idle",
  locked: () => "PC locked", battery: () => "low battery", "manual-privacy": () => "you turned on privacy", "windows-focus": () => "Windows quiet hours", override: () => "set by you", default: () => "no special context",
};
export function becauseText(lines: BecauseLine[], l: "vi" | "en"): string {
  const t = l === "en" ? EN : VI;
  const parts = lines.map((x) => (t[x.kind] ?? (() => x.kind))(x.detail ?? ""));
  return (l === "en" ? "Because: " : "Bật vì: ") + (parts.length ? [...new Set(parts)].join(l === "en" ? ", " : ", ") : t.default!(""));
}

function meta(profiles: Profile[], id: ProfileId) {
  const p = profiles.find((x) => x.id === id);
  return { id, name: p?.name ?? id, icon: p?.icon ?? "sparkle" };
}

function build(r: Pick<Runtime, "state" | "engine" | "profiles" | "cards" | "hidden">): ProfileSnapshot {
  const st = r.state;
  const lines = explainBecause(st);
  return {
    state: st, policy: viewFrom(st, r.profiles).policy, primary: meta(r.profiles, st.primary), overlays: st.overlays.map((o) => meta(r.profiles, o)),
    because: becauseText(lines, lang()), aftercare: r.cards.filter((c) => !c.dismissed), hiddenCount: r.hidden,
  };
}

const NEUTRAL_SIGNALS = (now: number): Signals => ({
  now, minuteOfDay: 0, weekday: 0, calendarMeeting: "none", callApps: [], foreground: null, qns: 0, media: null, focusSession: false, screenShare: "no", captureApps: [],
  idleSec: null, locked: false, battery: null, manualPrivacy: false,
});

const exeOf = (s: string) => s.toLowerCase().replace(/\.exe$/, "");

async function aftercareFor(r: Runtime, ended: NonNullable<ProfileState["ended"]>, s: ProfileSettings): Promise<void> {
  if (!s.aftercare) return;
  let total = 0, important = 0;
  try {
    const res = await getInbox()?.list({ filter: "all", limit: 500, includeHandled: true });
    for (const it of res?.items ?? []) if (it.receivedAt >= ended.from && it.receivedAt <= ended.to) { total++; if (it.vip || it.priority >= 3) important++; }
  } catch { /* hộp thư tắt: không có thống kê */ }
  const p = r.profiles.find((x) => x.id === ended.id);
  const card = buildAftercare(ended, { total, important }, { ...(p ? { policy: p.policy } : {}), morning: ended.id === "sleep" });
  if (!card || r.cards.some((c) => c.id === card.id)) return;
  r.cards = [card, ...r.cards].slice(0, 20);
  publish(r, true);
}

function compute(r: Runtime): void {
  const s = settingsNow();
  const sig = r.collector.snapshot();
  r.signals = sig;
  r.profiles = mergeProfiles(s);
  const res = step(r.engine, sig, s, r.collector.getLibraries());
  r.engine = res.next;
  r.state = res.state;
  const e = res.next.ended;
  if (e && e.to !== r.seenEnded) { r.seenEnded = e.to; void aftercareFor(r, e, s); }
  publish(r, false);
  if (r.timer) clearTimeout(r.timer);
  if (res.wakeAt) { r.timer = setTimeout(() => { if (rt === r) compute(r); }, Math.max(100, res.wakeAt - Date.now() + 20)); r.timer.unref?.(); }
}

function publish(r: Runtime, force: boolean): void {
  r.snap = build(r);
  // Chỉ phát khi có gì đổi (bỏ `since` thay đổi mỗi lần tính lại vẫn cùng hồ sơ không xảy ra, nhưng tín hiệu nhịp tim không được làm island vẽ lại).
  const key = JSON.stringify([r.snap.state.primary, r.snap.state.overlays, r.snap.state.override, r.snap.state.pending, r.snap.state.reasons, r.snap.because, r.snap.aftercare.map((c) => c.id), r.snap.hiddenCount]);
  if (!force && key === r.key) return;
  r.key = key;
  r.mctx.setData(r.snap);
  binding?.broadcast("profile:changed", r.snap);
}

export const mainModule: MainModule = {
  id: "profile",
  requiredPermissions: ["Hồ sơ ngữ cảnh chỉ đọc: cửa sổ đang dùng, trạng thái mic/camera/chia sẻ màn hình, phiên phát media, thư mục game đã cài, thời gian không thao tác. Không cần quyền thêm."],
  start(mctx: ModuleContext) {
    const now = Date.now();
    const s0 = settingsNow();
    const profiles = mergeProfiles(s0);
    const engine = initialEngineState(now);
    const restored = loadOverride(profiles, now);
    if (restored) engine.override = restored;
    const collector = createSignalCollector({
      inputs: {
        calendarMeeting: () => getMeetingCertainty(),
        callApps: () => {
          const d = mods.host.dataOf("calls") as { apps?: Array<{ app: string; kind: "mic" | "cam" }> } | undefined;
          return (d?.apps ?? []).map((a) => ({ exe: exeOf(a.app), kind: a.kind }));
        },
        media: () => {
          const m = mods.host.dataOf("media") as { app?: string; status?: string } | undefined;
          return m ? { playing: m.status === "Playing", ...(m.app ? { exe: exeOf(m.app) } : {}), hasVideo: undefined } : null;
        },
        focusSession: () => (mods.host.dataOf("pomodoro") as { mode?: string } | undefined)?.mode === "focus",
        idleSec: () => { try { return powerMonitor.getSystemIdleTime(); } catch { return null; } },
        locked: () => locked,
        battery: () => {
          const b = (mods.host.dataOf("system") as { battery?: { pct: number; charging: boolean } } | undefined)?.battery;
          return b ? { percent: b.pct, charging: b.charging } : null;
        },
        manualPrivacy: () => !!appCtx.settings.privacyMode,
        scanLibraries: () => settingsNow().scanLibraries,
        meetingApps: () => settingsNow().meetingApps,
      },
      // Chụp màn hình đọc registry mỗi 5 s: tiết kiệm pin thì tạm dừng (hồ sơ Riêng tư khi chia sẻ vẫn có nút che thủ công).
      captureEnabled: () => !isPowerSaving(),
      islandMonitor: () => {
        if (!appCtx.island || !alive(appCtx.island)) return undefined;
        const r = screen.dipToScreenRect(null, screen.getDisplayMatching(appCtx.island.getBounds()).bounds);
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      },
      onSignals: () => { if (rt) compute(rt); },
      log: (m) => mctx.log(m),
    });
    const r: Runtime = {
      collector, engine, signals: NEUTRAL_SIGNALS(now), profiles, cards: [], dismissed: new Set(), seenEnded: 0, hidden: 0, mctx, key: "",
      state: { primary: "normal", overlays: [], since: now, reasons: [{ kind: "default" }] },
      snap: undefined as unknown as ProfileSnapshot,
    };
    rt = r;
    const on = (ev: string, fn: () => void) => { (powerMonitor as unknown as { on(e: string, f: () => void): void }).on(ev, fn); unsub.push(() => (powerMonitor as unknown as { removeListener(e: string, f: () => void): void }).removeListener(ev, fn)); };
    // Nhịp poll cửa sổ trước mặt: 500 ms thường; nới khi tiết kiệm pin / rảnh tay / khóa màn hình; dừng khi máy ngủ.
    let suspended = false;
    const retune = () => {
      let idleSec = 0;
      try { idleSec = powerMonitor.getSystemIdleTime(); } catch { /* không đọc được: coi như đang dùng */ }
      collector.setForegroundPace(foregroundIntervalMs({ saving: isPowerSaving(), locked, idleSec, suspended }));
    };
    on("lock-screen", () => { locked = true; retune(); collector.poke(); });
    on("unlock-screen", () => { locked = false; retune(); collector.poke(); });
    on("suspend", () => { suspended = true; retune(); });
    on("resume", () => { suspended = false; retune(); collector.poke(); });
    const retuneTimer = setInterval(retune, 30_000);
    (retuneTimer as { unref?: () => void }).unref?.();
    unsub.push(() => clearInterval(retuneTimer), onPowerSaving(retune));
    const onDisplay = () => collector.refreshForeground();
    screen.on("display-metrics-changed", onDisplay);
    unsub.push(() => screen.removeListener("display-metrics-changed", onDisplay));
    retune();
    collector.start();
    compute(r);
  },
  stop() {
    const r = rt; rt = undefined;
    if (r?.timer) clearTimeout(r.timer);
    try { r?.collector.stop(); } catch { /* đang tắt */ }
    for (const u of unsub) u();
    unsub = [];
    locked = false;
  },
};
let locked = false;
let unsub: Array<() => void> = [];

// ---------------------------------------------------------------- Đọc cho phần còn lại của app

/** Hồ sơ cho trọng tài; undefined khi module tắt hoặc người dùng tắt hồ sơ → trọng tài chạy đúng như cũ. */
export function profileView(): ProfileView | undefined {
  if (!rt || settingsNow().enabled === false) return undefined;
  return viewFrom(rt.state, rt.profiles);
}
export const profileSnapshot = (): ProfileSnapshot | undefined => (rt && settingsNow().enabled !== false ? rt.snap : undefined);
/** Hồ sơ chính hiện tại ("normal" khi tắt). */
export const currentProfileId = (): ProfileId => (rt && settingsNow().enabled !== false ? rt.state.primary : "normal");
/** Hồ sơ đang yên lặng với tin thường (hộp thư không chen vào island). */
export function profileQuiet(): boolean {
  const v = profileView();
  return !!v && v.policy.normal !== "show";
}
/** Hồ sơ đủ "nặng" để lịch hoãn lời nhắc: không tính Họp/Tập trung (chính lịch tạo ra chúng). */
export function profileQuietForCalendar(): boolean {
  const id = currentProfileId();
  return id === "presenting" || id === "movie" || id === "game" || id === "sleep";
}
export const profileScreenShare = (): boolean => !!rt && settingsNow().enabled !== false && (rt.signals.screenShare === "yes" || rt.state.overlays.includes("private-share"));
export function noteHidden(n: number): void { if (rt && rt.hidden !== n) { rt.hidden = n; rt.snap = build(rt); } }

// ---------------------------------------------------------------- Lệnh từ renderer (features/profile.ts)

export const profileApi = {
  state: (): ProfileSnapshot | undefined => rt?.snap,
  list: (): Profile[] => mergeProfiles(settingsNow()),
  setOverride(id: ProfileId, minutes: number): boolean {
    if (!rt || !rt.profiles.some((p) => p.id === id && p.kind === "primary")) return false;
    rt.engine = setOverride(rt.engine, id, minutes, Date.now()); saveOverride(rt.engine); compute(rt); return true;
  },
  clearOverride(): boolean { if (!rt) return false; rt.engine = clearOverride(rt.engine); saveOverride(rt.engine); compute(rt); return true; },
  cycle(): ProfileSnapshot | undefined { if (!rt) return undefined; rt.engine = cycleOverride(rt.engine, settingsNow(), Date.now()); saveOverride(rt.engine); compute(rt); return rt.snap; },
  excludeApp(id: ProfileId, exe: string): boolean {
    if (!rt || !binding) return false;
    const s = settingsNow();
    binding.patchSettings({ excludedApps: excludeApp(s, id, exe) });
    compute(rt); return true;
  },
  wrong(): boolean {
    if (!rt || !binding) return false;
    const s = settingsNow();
    const fg = rt.signals.foreground?.exe ?? "";
    const next = learnWrong(s, rt.state, fg, Date.now());
    binding.patchSettings({ corrections: next });
    compute(rt); return true;
  },
  aftercare: (): AftercareCard[] => rt?.cards.filter((c) => !c.dismissed) ?? [],
  dismissAftercare(id: string): boolean {
    const c = rt?.cards.find((x) => x.id === id);
    if (!rt || !c) return false;
    c.dismissed = true; publish(rt, true); return true;
  },
  /** Tính lại ngay (cài đặt đổi). */
  recompute(): void { if (rt) compute(rt); },
  foregroundExe: (): string => rt?.signals.foreground?.exe ?? "",
};

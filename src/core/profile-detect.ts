/**
 * M4 (hồ sơ ngữ cảnh, Prompt mục 8.1 và 8.3): bộ nhận diện THUẦN.
 * Dựng danh sách hồ sơ (dựng sẵn đã vá + riêng) và trả "bằng chứng" cho từng hồ sơ từ một lần chụp tín hiệu.
 * Không Electron, không I/O, không Date.now() (mốc thời gian nằm trong `signals`), không đổi đầu vào, cùng đầu vào cùng đầu ra
 * (kể cả khi đảo thứ tự các mảng đầu vào: bằng chứng luôn được sắp theo thứ tự cố định).
 */
import {
  DEFAULT_PROFILE_SETTINGS,
  type BuiltinOverlayId, type BuiltinPrimaryId, type Evidence, type EvidenceKind, type ForegroundFacts, type Profile,
  type ProfilePolicy, type ProfileRule, type ProfileSettings, type Signals,
} from "./profile-types";

// ---------------------------------------------------------------- Chuẩn hóa tên

/** Tên tiến trình: chữ thường, bỏ đường dẫn thừa và ".exe". */
export function normApp(s: string): string {
  let t = String(s ?? "").trim().toLowerCase();
  const slash = Math.max(t.lastIndexOf("\\"), t.lastIndexOf("/"));
  if (slash >= 0) t = t.slice(slash + 1);
  return t.endsWith(".exe") ? t.slice(0, -4) : t;
}

/** Đường dẫn: chữ thường, dấu "/" và không có "/" ở cuối (để so khớp thư mục thư viện game). */
export function normPath(s: string): string {
  return String(s ?? "").trim().toLowerCase().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/+$/, "");
}

/** Trình duyệt (không bao giờ là game, và mặc định cũng không phải "xem phim": xem YouTube island vẫn hiện). */
export const BROWSER_APPS: readonly string[] = [
  "chrome", "msedge", "firefox", "brave", "opera", "opera_gx", "operagx", "vivaldi", "iexplore", "chromium", "arc", "zen", "waterfox", "librewolf", "yandex", "browser",
];
export function isBrowser(exe: string): boolean { return BROWSER_APPS.includes(normApp(exe)); }
/** Trình duyệt hoặc trình phát video mặc định (vlc, mpv, PotPlayer…): xem video, không bao giờ là "game toàn màn hình". */
export function isMediaApp(exe: string): boolean {
  const n = normApp(exe);
  return n !== "" && (BROWSER_APPS.includes(n) || DEFAULT_PROFILE_SETTINGS.playerApps.includes(n));
}

// ---------------------------------------------------------------- Hồ sơ dựng sẵn (bảng 8.3)

const BASE_POLICY: ProfilePolicy = { display: "full", urgent: "show", normal: "show", aftercare: "none", permission: "auto-expand", hidePrivate: false, sound: "normal" };
const pol = (p: Partial<ProfilePolicy>): ProfilePolicy => ({ ...BASE_POLICY, ...p });
const rule = (r: Partial<ProfileRule> = {}): ProfileRule => ({ apps: [], ...r });

interface BuiltinDef { id: BuiltinPrimaryId | BuiltinOverlayId; name: string; icon: string; kind: Profile["kind"]; rule: ProfileRule; policy: ProfilePolicy; enterMs: number; exitMs: number }

/**
 * Giá trị mặc định (bảng 8.3 + trễ mục 8.2). Các cột Prompt không nêu (permission, hidePrivate, sound) chọn theo tinh thần bảng:
 * permission = chip ở phim/game/trình chiếu (mục "Agent xin quyền"); hidePrivate ở Họp; sound nhẹ dần theo mức yên lặng.
 * Ngủ: chưa có khung giờ (do người dùng đặt) nên mặc định không bao giờ khớp.
 */
const DEFS: readonly BuiltinDef[] = [
  { id: "normal", name: "Bình thường", icon: "sparkle", kind: "primary", rule: rule(), policy: pol({}), enterMs: 0, exitMs: 0 },
  { id: "meeting", name: "Họp", icon: "camera", kind: "primary", rule: rule(),
    policy: pol({ display: "meeting-tools", urgent: "name-only", normal: "inbox-silent", aftercare: "after-meeting", hidePrivate: true, sound: "minimal" }), enterMs: 0, exitMs: 30_000 },
  { id: "focus", name: "Tập trung", icon: "focus", kind: "primary", rule: rule(),
    policy: pol({ display: "timer-only", urgent: "brief", normal: "inbox-silent", aftercare: "after-focus", sound: "minimal" }), enterMs: 0, exitMs: 0 },
  { id: "presenting", name: "Trình chiếu", icon: "expand", kind: "primary", rule: rule(),
    policy: pol({ display: "hidden", urgent: "flag-only", normal: "inbox-silent", aftercare: "after-presentation", permission: "chip", hidePrivate: true, sound: "off" }), enterMs: 0, exitMs: 30_000 },
  { id: "movie", name: "Xem phim", icon: "play", kind: "primary", rule: rule(),
    policy: pol({ display: "edge-reveal", urgent: "chip", normal: "inbox-silent", aftercare: "after-movie", permission: "chip", sound: "minimal" }), enterMs: 3_000, exitMs: 10_000 },
  { id: "game", name: "Chơi game", icon: "keyboard", kind: "primary", rule: rule(),
    policy: pol({ display: "hud-optional", urgent: "sound-chip", normal: "inbox-silent", aftercare: "after-game", permission: "chip", sound: "minimal" }), enterMs: 3_000, exitMs: 10_000 },
  { id: "sleep", name: "Ngủ", icon: "moon", kind: "primary", rule: rule(),
    policy: pol({ display: "hidden", urgent: "alarm-only", normal: "inbox-silent", aftercare: "morning", sound: "off" }), enterMs: 0, exitMs: 0 },
  { id: "away", name: "Vắng mặt", icon: "pause", kind: "primary", rule: rule({ idleMinutes: 5 }),
    policy: pol({ display: "hidden", urgent: "per-settings", normal: "inbox", aftercare: "on-return" }), enterMs: 0, exitMs: 0 },
  { id: "low-battery", name: "Pin yếu", icon: "battery", kind: "overlay", rule: rule({ batteryBelow: 20 }),
    policy: pol({ sound: "minimal" }), enterMs: 0, exitMs: 0 },
  { id: "private-share", name: "Riêng tư khi chia sẻ", icon: "shield", kind: "overlay", rule: rule(),
    policy: pol({ hidePrivate: true, sound: "minimal" }), enterMs: 0, exitMs: 10_000 },
];

function cloneRule(r: ProfileRule): ProfileRule {
  return { ...r, apps: [...(r.apps ?? [])], schedule: r.schedule ? { ...r.schedule, days: [...(r.schedule.days ?? [])] } : undefined };
}
function cloneProfile(p: Profile): Profile {
  const rl = cloneRule(p.rule);
  if (rl.schedule === undefined) delete rl.schedule;
  return { ...p, rule: rl, policy: { ...p.policy } };
}

/**
 * Phần người dùng thật sự đổi so với hồ sơ dựng sẵn gốc (giống hệt → {}). Chỉ lưu phần này: lưu cả hồ sơ sẽ đóng băng mọi giá trị
 * mặc định và làm nhãn "Đã chỉnh" không bao giờ mất dù đã đưa về như cũ.
 */
export function builtinPatchOf(p: Partial<Pick<Profile, "id" | "name" | "enabled" | "enterMs" | "exitMs" | "rule" | "policy">>): Record<string, unknown> {
  const base = builtinProfiles({ builtinPatch: {} } as unknown as ProfileSettings).find((x) => x.id === p.id);
  const out: Record<string, unknown> = {};
  if (!base) return out;
  for (const k of ["name", "enabled", "enterMs", "exitMs"] as const) if (p[k] !== undefined && p[k] !== base[k]) out[k] = p[k];
  for (const k of ["rule", "policy"] as const) if (p[k] !== undefined && !sameValue(p[k], base[k])) out[k] = p[k];
  return out;
}
/** So sánh sâu, không phụ thuộc thứ tự khóa; khóa `undefined` coi như không có. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => sameValue(x[k], y[k]));
}

/** 8 hồ sơ chính + 2 lớp phủ dựng sẵn, đã áp `builtinPatch` (kể cả hồ sơ bị tắt, để danh sách cài đặt còn hiện). "normal" luôn bật, không trễ. */
export function builtinProfiles(settings: ProfileSettings): Profile[] {
  return DEFS.map((d) => {
    const base: Profile = {
      id: d.id, name: d.name, icon: d.icon, kind: d.kind, builtin: true, enabled: true,
      rule: cloneRule(d.rule), policy: { ...d.policy }, enterMs: d.enterMs, exitMs: d.exitMs,
    };
    if (base.rule.schedule === undefined) delete base.rule.schedule;
    const patch = settings.builtinPatch?.[d.id];
    if (patch) {
      if (typeof patch.name === "string" && patch.name.trim()) base.name = patch.name;
      if (typeof patch.enabled === "boolean") base.enabled = patch.enabled;
      if (Number.isFinite(patch.enterMs)) base.enterMs = Math.max(0, patch.enterMs as number);
      if (Number.isFinite(patch.exitMs)) base.exitMs = Math.max(0, patch.exitMs as number);
      if (patch.rule) base.rule = cloneRule({ ...base.rule, ...patch.rule });
      if (patch.policy) base.policy = { ...base.policy, ...patch.policy };
    }
    if (d.id === "normal") { base.enabled = true; base.enterMs = 0; base.exitMs = 0; }
    return base;
  });
}

/** Danh sách đầy đủ cho "profile:list": dựng sẵn đã vá + hồ sơ riêng (kể cả bị tắt). Hồ sơ riêng luôn `builtin:false`; trùng id thì bản đầu thắng. */
export function mergeProfiles(settings: ProfileSettings): Profile[] {
  const out = builtinProfiles(settings);
  const seen = new Set<string>(out.map((p) => p.id));
  for (const c of settings.custom ?? []) {
    if (!c || typeof c.id !== "string" || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push({ ...cloneProfile(c), builtin: false, kind: c.kind === "overlay" ? "overlay" : "primary", enterMs: Math.max(0, c.enterMs || 0), exitMs: Math.max(0, c.exitMs || 0) });
  }
  return out;
}

/** Chỉ hồ sơ đang bật (đầu vào của bộ máy trạng thái). */
export function enabledProfiles(settings: ProfileSettings): Profile[] {
  return mergeProfiles(settings).filter((p) => p.enabled);
}

/**
 * Hồ sơ chính theo thứ tự ưu tiên: `settings.priority` (bỏ id lạ/tắt/lớp phủ), rồi hồ sơ dựng sẵn thiếu theo DEFAULT_PRIORITY, rồi hồ sơ riêng thiếu (theo id),
 * và "normal" luôn có mặt (nối cuối nếu người dùng bỏ sót). Kết quả không phụ thuộc thứ tự mảng `custom`.
 */
export function orderedPrimaries(settings: ProfileSettings, profiles?: Profile[]): Profile[] {
  const all = (profiles ?? enabledProfiles(settings)).filter((p) => p.kind === "primary" && p.enabled);
  const byId = new Map(all.map((p) => [p.id as string, p]));
  const out: Profile[] = [];
  const used = new Set<string>();
  const push = (id: string): void => {
    const p = byId.get(id);
    if (p && !used.has(id)) { used.add(id); out.push(p); }
  };
  for (const id of settings.priority ?? []) push(id);
  const defaults: readonly string[] = ["presenting", "meeting", "game", "movie", "focus", "sleep", "away"];
  for (const id of defaults) push(id);
  for (const id of [...byId.keys()].filter((k) => k.startsWith("custom:")).sort()) push(id);
  push("normal");
  return out;
}

// ---------------------------------------------------------------- Bằng chứng

const KIND_RANK: Record<EvidenceKind, number> = {
  "override": 0, "calendar": 1, "call-app": 2, "meeting-app-foreground": 3, "pomodoro": 4, "qns-presentation": 5, "slideshow-window": 6, "capture-app": 7,
  "player-app": 8, "media-playing": 9, "fullscreen-video": 10, "game-app": 11, "qns-d3d": 12, "schedule": 13, "locked": 14, "idle": 15, "battery": 16,
  "manual-privacy": 17, "windows-focus": 18, "default": 19,
};

const cut = (s: string): string => (s.length > 60 ? s.slice(0, 60) : s);
function ev(kind: EvidenceKind, detail?: string): Evidence { return detail === undefined || detail === "" ? { kind } : { kind, detail: cut(detail) }; }
function setOf(...lists: Array<readonly string[] | undefined>): Set<string> {
  const s = new Set<string>();
  for (const l of lists) for (const x of l ?? []) { const n = normApp(x); if (n) s.add(n); }
  return s;
}
function sortedUnique(items: string[]): string[] { return [...new Set(items)].sort(); }

function inSchedule(sch: NonNullable<ProfileRule["schedule"]>, minuteOfDay: number, weekday: number): boolean {
  const { startMin, endMin } = sch;
  const days = sch.days ?? [];
  if (!Number.isFinite(startMin) || !Number.isFinite(endMin) || startMin === endMin) return false;
  if (startMin < endMin) return minuteOfDay >= startMin && minuteOfDay < endMin && days.includes(weekday);
  // Qua nửa đêm: phần buổi tối thuộc ngày bắt đầu; phần sáng sớm thuộc ngày hôm trước (ngày đã bắt đầu đêm đó).
  if (minuteOfDay >= startMin) return days.includes(weekday);
  if (minuteOfDay < endMin) return days.includes((weekday + 6) % 7);
  return false;
}
const hhmm = (m: number): string => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function scheduleEv(r: ProfileRule, s: Signals): Evidence[] {
  const sch = r.schedule;
  return sch && inSchedule(sch, s.minuteOfDay, s.weekday) ? [ev("schedule", `${hhmm(sch.startMin)}-${hhmm(sch.endMin)}`)] : [];
}
function idleEv(r: ProfileRule, s: Signals): Evidence[] {
  const out: Evidence[] = [];
  const minutes = typeof r.idleMinutes === "number" && r.idleMinutes > 0 ? r.idleMinutes : 5;
  if (s.locked) out.push(ev("locked"));
  if (s.idleSec !== null && s.idleSec >= minutes * 60) out.push(ev("idle", `${minutes}`));
  return out;
}

interface Ctx { s: Signals; settings: ProfileSettings; libs: string[]; fg: ForegroundFacts | null; fgExe: string }

function isGameApp(c: Ctx, extra: Set<string>): boolean {
  const { fg, fgExe } = c;
  if (!fg || !fgExe) return false;
  if (isBrowser(fgExe) || setOf(c.settings.playerApps).has(fgExe)) return false; // trình duyệt/trình phát phim không bao giờ là game
  if (extra.has(fgExe)) return true;
  const p = normPath(fg.path);
  if (!p) return false;
  return c.libs.some((l) => { const n = normPath(l); return n !== "" && (p === n || p.startsWith(n + "/")); });
}

function movieEv(c: Ctx, rl: ProfileRule, gameExtra: Set<string>): Evidence[] {
  const { fg, fgExe, s } = c;
  if (!fg || !fg.covers || isGameApp(c, gameExtra)) return [];
  const players = setOf(c.settings.playerApps, rl.apps);
  const out: Evidence[] = [];
  const playing = !!s.media?.playing;
  const videoPlaying = playing && !!s.media?.hasVideo;
  const playerApp = players.has(fgExe);
  // Trình duyệt (YouTube, Netflix web…) KHÔNG phải "xem phim": hồ sơ Xem phim làm island mờ gần như tàng hình (edge-reveal), nên chỉ trình phát
  // chuyên dụng (danh sách playerApps, người dùng sửa được) mới kích hoạt. Muốn tính trình duyệt là trình phát thì thêm nó vào playerApps.
  if (isBrowser(fgExe) && !playerApp) return [];
  if (!(videoPlaying || playerApp)) return [];
  if (playerApp) out.push(ev("player-app", fgExe));
  if (playing) out.push(ev("media-playing", s.media?.exe ? normApp(s.media.exe) : fgExe));
  out.push(ev("fullscreen-video", fgExe));
  return out;
}

function rawEvidence(p: Profile, c: Ctx): Evidence[] {
  const { s, settings, fg, fgExe } = c;
  const rl = p.rule;
  switch (p.id) {
    case "normal": return [ev("default")];
    case "meeting": {
      const apps = setOf(settings.meetingApps, rl.apps);
      const out: Evidence[] = [];
      const anyCall = s.callApps.length > 0;
      if (s.calendarMeeting === "certain") out.push(ev("calendar", "certain"));
      else if (s.calendarMeeting === "possible" && anyCall) out.push(ev("calendar", "possible")); // "possible" chỉ tính khi có thêm mic/cam
      for (const a of sortedUnique(s.callApps.map((x) => normApp(x.exe)).filter((x) => apps.has(x)))) out.push(ev("call-app", a));
      if (fg && apps.has(fgExe) && anyCall) out.push(ev("meeting-app-foreground", fgExe));
      return out;
    }
    case "focus": return s.focusSession ? [ev("pomodoro")] : [];
    case "presenting": {
      const out: Evidence[] = [];
      if (s.qns === 4) out.push(ev("qns-presentation"));
      if (fg && fg.cls.toLowerCase() === "screenclass") out.push(ev("slideshow-window", fgExe));
      if (s.screenShare === "yes") for (const a of sortedUnique(s.captureApps.map(normApp).filter(Boolean))) out.push(ev("capture-app", a));
      // Màn hình mở rộng + cửa sổ toàn màn hình: Signals không có cờ màn hình mở rộng và tự nó không đủ làm bằng chứng (chỉ khi có tín hiệu khác, mà các tín hiệu đó đã khớp ở trên).
      return out;
    }
    case "movie": return movieEv(c, rl, setOf(settings.gameApps, settings.builtinPatch?.game?.rule?.apps));
    case "game": {
      const extra = setOf(settings.gameApps, rl.apps);
      const out: Evidence[] = [];
      if (isGameApp(c, extra)) out.push(ev("game-app", fgExe));
      else if (s.qns === 3 && fg && fg.covers && !isBrowser(fgExe) && !setOf(settings.playerApps).has(fgExe)
        && movieEv(c, rule({ apps: settings.builtinPatch?.movie?.rule?.apps ?? [] }), extra).length === 0) out.push(ev("qns-d3d", fgExe));
      return out;
    }
    case "sleep": return scheduleEv(rl, s);
    case "away": return idleEv(rl, s);
    case "low-battery": {
      const below = typeof rl.batteryBelow === "number" ? rl.batteryBelow : 20;
      return s.battery && s.battery.percent < below && !s.battery.charging ? [ev("battery", `${Math.round(s.battery.percent)}`)] : [];
    }
    case "private-share": {
      const out: Evidence[] = [];
      if (s.manualPrivacy) out.push(ev("manual-privacy"));
      if (s.screenShare === "yes" || s.screenShare === "maybe") {
        const apps = sortedUnique(s.captureApps.map(normApp).filter(Boolean));
        if (apps.length) for (const a of apps) out.push(ev("capture-app", a)); else out.push(ev("capture-app", s.screenShare));
      }
      return out;
    }
    default: { // hồ sơ riêng: khớp khi MỘT trong các điều kiện đã khai báo thỏa (tiền cảnh thuộc `apps`, khung giờ, vắng mặt, pin yếu)
      const out: Evidence[] = [];
      const apps = setOf(rl.apps);
      if (fg && apps.has(fgExe)) out.push(ev("player-app", fgExe)); // chưa có EvidenceKind "custom-app": mượn "player-app" (xem NOTES)
      if (rl.schedule) out.push(...scheduleEv(rl, s));
      if (typeof rl.idleMinutes === "number" && rl.idleMinutes > 0) out.push(...idleEv(rl, s));
      if (typeof rl.batteryBelow === "number" && s.battery && s.battery.percent < rl.batteryBelow && !s.battery.charging) out.push(ev("battery", `${Math.round(s.battery.percent)}`));
      return out;
    }
  }
}
/**
 * Bằng chứng để `profile` khớp trong lần chụp `signals`. RỖNG = KHÔNG khớp. Bằng chứng đầu tiên là "bằng chứng chính".
 * `libraries` là các thư mục gốc thư viện game (Steam/Epic/Xbox/GOG) do người tích hợp quét; đường dẫn tiền cảnh nằm trong đó thì là game.
 * Bỏ qua `foreground.ignored`. Ứng dụng nằm trong `settings.excludedApps[id]`, hoặc trúng một `corrections` (cùng hồ sơ + cùng exe tiền cảnh
 * hoặc exe rỗng + cùng bằng chứng chính, count ≥ 1) thì không khớp.
 */
export function evidenceFor(profile: Profile, signals: Signals, settings: ProfileSettings, libraries: string[] = []): Evidence[] {
  const fg = signals.foreground && !signals.foreground.ignored ? signals.foreground : null;
  const fgExe = fg ? normApp(fg.exe) : "";
  const excluded = new Set((settings.excludedApps?.[profile.id] ?? []).map(normApp));
  if (fgExe && excluded.has(fgExe)) return [];
  const c: Ctx = { s: signals, settings, libs: libraries, fg, fgExe };
  const seen = new Set<string>();
  const list = rawEvidence(profile, c)
    .filter((e) => !(e.detail && excluded.has(normApp(e.detail))))
    .filter((e) => { const k = `${e.kind}|${e.detail ?? ""}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || (a.detail ?? "").localeCompare(b.detail ?? ""));
  const first = list[0];
  if (!first) return [];
  const primary = first.kind;
  for (const cr of settings.corrections ?? []) {
    if (cr.profile !== profile.id || !(cr.count >= 1) || cr.evidence !== primary) continue;
    const ce = normApp(cr.exe);
    if (ce === "" || ce === fgExe) return [];
  }
  return list;
}

/** Tiện ích: có khớp không. */
export function matches(profile: Profile, signals: Signals, settings: ProfileSettings, libraries: string[] = []): boolean {
  return evidenceFor(profile, signals, settings, libraries).length > 0;
}

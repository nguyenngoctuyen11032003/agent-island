import {
  BUILTIN_OVERLAYS, BUILTIN_PRIMARY, DEFAULT_PROFILE_SETTINGS,
  type Aftercare, type DisplayPolicy, type EvidenceKind, type NormalPolicy, type PermissionPolicy, type Profile, type ProfileCorrection, type ProfileId,
  type ProfilePolicy, type ProfileRule, type ProfileSettings, type UrgentPolicy,
} from "../../core/profile-types";
import { defineFragment } from "./types";
import { bool, int, oneOf, record, str, strList } from "./validate";

/** Cài đặt "profiles" (M4): hồ sơ ngữ cảnh. Renderer đọc settings.features.profiles; đổi qua profile:setSettings hoặc settings:set. */
export type ProfilesFragment = ProfileSettings;

const DISPLAY: readonly DisplayPolicy[] = ["full", "meeting-tools", "timer-only", "hidden", "edge-reveal", "hud-optional"];
const URGENT: readonly UrgentPolicy[] = ["show", "name-only", "brief", "flag-only", "chip", "sound-chip", "alarm-only", "per-settings"];
const NORMAL: readonly NormalPolicy[] = ["show", "inbox-silent", "inbox"];
const AFTER: readonly Aftercare[] = ["none", "after-meeting", "after-focus", "after-presentation", "after-movie", "after-game", "morning", "on-return"];
const PERM: readonly PermissionPolicy[] = ["auto-expand", "chip"];
const SOUND: ReadonlyArray<ProfilePolicy["sound"]> = ["normal", "minimal", "off"];
const EVIDENCE: readonly EvidenceKind[] = [
  "calendar", "call-app", "meeting-app-foreground", "pomodoro", "qns-presentation", "slideshow-window", "capture-app", "fullscreen-video", "media-playing",
  "player-app", "game-app", "qns-d3d", "schedule", "idle", "locked", "battery", "manual-privacy", "windows-focus", "override", "default",
];
const BUILTIN_IDS: readonly string[] = [...BUILTIN_PRIMARY, ...BUILTIN_OVERLAYS];
const CUSTOM_ID = /^custom:[0-9a-f]{8}$/;
const ICON = /^[a-z0-9-]{1,24}$/;
const EXE = /^[a-z0-9][a-z0-9 ._&-]{0,63}$/;
const ACCEL = /^[A-Za-z0-9+_ ]{0,40}$/;

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, "").trim();
const exeList = (v: unknown, max: number, d: string[]): string[] => {
  const out = strList(v, max, 64, d).map((x) => clean(x).toLowerCase().replace(/\.exe$/, "")).filter((x) => EXE.test(x));
  return [...new Set(out)];
};
const isProfileId = (s: unknown): s is ProfileId => typeof s === "string" && (BUILTIN_IDS.includes(s) || CUSTOM_ID.test(s));

function policyOf(raw: unknown, fb: ProfilePolicy): ProfilePolicy {
  const r = record(raw);
  return {
    display: oneOf(r.display, DISPLAY, fb.display), urgent: oneOf(r.urgent, URGENT, fb.urgent), normal: oneOf(r.normal, NORMAL, fb.normal),
    aftercare: oneOf(r.aftercare, AFTER, fb.aftercare), permission: oneOf(r.permission, PERM, fb.permission),
    hidePrivate: bool(r.hidePrivate, fb.hidePrivate), sound: oneOf(r.sound, SOUND, fb.sound),
  };
}
function ruleOf(raw: unknown, fb: ProfileRule): ProfileRule {
  const r = record(raw);
  const out: ProfileRule = { apps: exeList(r.apps, 200, fb.apps) };
  const s = record(r.schedule);
  if (r.schedule !== undefined && Object.keys(s).length) {
    const days = Array.isArray(s.days) ? [...new Set((s.days as unknown[]).filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))].sort() : [0, 1, 2, 3, 4, 5, 6];
    out.schedule = { startMin: int(s.startMin, 0, 1439, 0), endMin: int(s.endMin, 0, 1439, 0), days: days.length ? days : [0, 1, 2, 3, 4, 5, 6] };
  } else if (fb.schedule && r.schedule === undefined) out.schedule = fb.schedule;
  if (r.idleMinutes !== undefined) out.idleMinutes = int(r.idleMinutes, 1, 1440, fb.idleMinutes ?? 5); else if (fb.idleMinutes !== undefined) out.idleMinutes = fb.idleMinutes;
  if (r.batteryBelow !== undefined) out.batteryBelow = int(r.batteryBelow, 1, 99, fb.batteryBelow ?? 20); else if (fb.batteryBelow !== undefined) out.batteryBelow = fb.batteryBelow;
  return out;
}

const NEUTRAL: ProfilePolicy = { display: "full", urgent: "show", normal: "show", aftercare: "none", permission: "auto-expand", hidePrivate: false, sound: "normal" };
const EMPTY_RULE: ProfileRule = { apps: [] };

function customOf(raw: unknown): Profile | null {
  const r = record(raw);
  if (typeof r.id !== "string" || !CUSTOM_ID.test(r.id)) return null;
  const name = clean(str(r.name, 40, ""));
  if (!name) return null;
  return {
    id: r.id as ProfileId, name, icon: typeof r.icon === "string" && ICON.test(r.icon) ? r.icon : "star", kind: "primary", builtin: false,
    enabled: bool(r.enabled, true), rule: ruleOf(r.rule, EMPTY_RULE), policy: policyOf(r.policy, NEUTRAL),
    enterMs: int(r.enterMs, 0, 600_000, 0), exitMs: int(r.exitMs, 0, 600_000, 0),
  };
}

function patchOf(raw: unknown): ProfileSettings["builtinPatch"] {
  const out: ProfileSettings["builtinPatch"] = {};
  for (const [id, v] of Object.entries(record(raw))) {
    if (!BUILTIN_IDS.includes(id)) continue;
    const r = record(v);
    const p: NonNullable<ProfileSettings["builtinPatch"][ProfileId]> = {};
    if (typeof r.name === "string" && clean(r.name)) p.name = clean(r.name).slice(0, 40);
    if (typeof r.enabled === "boolean") p.enabled = id === "normal" ? true : r.enabled;
    if (r.enterMs !== undefined) p.enterMs = int(r.enterMs, 0, 600_000, 0);
    if (r.exitMs !== undefined) p.exitMs = int(r.exitMs, 0, 600_000, 0);
    if (r.rule !== undefined) p.rule = ruleOf(r.rule, EMPTY_RULE);
    if (r.policy !== undefined) p.policy = policyOf(r.policy, NEUTRAL);
    if (Object.keys(p).length) out[id as ProfileId] = p;
  }
  return out;
}

const profiles = defineFragment<ProfilesFragment>({
  ns: "profiles",
  defaults: structuredClone(DEFAULT_PROFILE_SETTINGS),
  validate: (raw, fb) => {
    const r = record(raw);
    const custom: Profile[] = [];
    const seen = new Set<string>();
    for (const c of Array.isArray(r.custom) ? (r.custom as unknown[]).slice(0, 20) : fb.custom) {
      const p = customOf(c);
      if (p && !seen.has(p.id)) { seen.add(p.id); custom.push(p); }
    }
    const prio = Array.isArray(r.priority) ? (r.priority as unknown[]).filter(isProfileId).filter((x, i, a) => a.indexOf(x) === i && (BUILTIN_IDS.includes(x) ? !(BUILTIN_OVERLAYS as readonly string[]).includes(x) : seen.has(x))) : fb.priority;
    const excluded: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(r.excludedApps === undefined ? fb.excludedApps : record(r.excludedApps))) if (isProfileId(k)) excluded[k] = exeList(v, 100, []);
    const corr: ProfileCorrection[] = [];
    for (const c of (Array.isArray(r.corrections) ? (r.corrections as unknown[]) : fb.corrections).slice(0, 200)) {
      const x = record(c);
      if (!isProfileId(x.profile) || !isProfileId(x.instead) || typeof x.exe !== "string" || !EVIDENCE.includes(x.evidence as EvidenceKind)) continue;
      const exe = clean(x.exe).toLowerCase().replace(/\.exe$/, "");
      if (exe && !EXE.test(exe)) continue;
      corr.push({ profile: x.profile, exe, instead: x.instead, count: int(x.count, 1, 1_000_000, 1), evidence: x.evidence as EvidenceKind, at: int(x.at, 0, Number.MAX_SAFE_INTEGER, 0) });
    }
    const hk = typeof r.hotkey === "string" ? clean(r.hotkey) : fb.hotkey;
    return {
      enabled: bool(r.enabled, fb.enabled), priority: prio, custom, builtinPatch: r.builtinPatch === undefined ? fb.builtinPatch : patchOf(r.builtinPatch),
      gameApps: exeList(r.gameApps, 500, fb.gameApps), playerApps: exeList(r.playerApps, 200, fb.playerApps), meetingApps: exeList(r.meetingApps, 200, fb.meetingApps),
      scanLibraries: bool(r.scanLibraries, fb.scanLibraries), excludedApps: excluded, corrections: corr,
      hotkey: ACCEL.test(hk) ? hk : fb.hotkey, aftercare: bool(r.aftercare, fb.aftercare),
    };
  },
  dataNotice: {
    vi: "Hồ sơ ngữ cảnh: đọc cửa sổ đang dùng (tên chương trình, đường dẫn, loại cửa sổ), trạng thái mic/camera/chia sẻ màn hình, phiên phát media, thư mục game đã cài (Steam, Epic, Xbox, GOG) và thời gian không thao tác để tự chọn hồ sơ (Họp, Xem phim, Chơi game…). Chỉ đọc, xử lý trên máy này, không gửi đi đâu, không ghi nhật ký nội dung. Không can thiệp vào tiến trình game hay trình phát.",
    en: "Context profiles: reads the foreground window (program name, path, window class), mic/camera/screen-share state, media playback, installed game folders (Steam, Epic, Xbox, GOG) and idle time to pick a profile automatically (Meeting, Movie, Game…). Read-only, processed on this PC, never sent anywhere, no content logged. It never touches game or player processes.",
  },
});
export default profiles;

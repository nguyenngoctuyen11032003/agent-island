/**
 * Xuất/nhập cấu hình và đặt lại theo mục (Prompt 16.3). Hàm thuần: không I/O, không Electron; mặc định và các mảnh cài đặt
 * do bên gọi đưa vào (`ConfigEnv`) để lõi không phụ thuộc src/main.
 *
 * AN TOÀN (ưu tiên số một):
 *  - XUẤT theo DANH SÁCH CHO PHÉP tường minh (TOP_EXPORT, FEATURE_EXPORT): trường nào không được liệt kê thì không bao giờ ra file.
 *    Không có danh sách đen: thêm trường mới vào Settings/mảnh không tự động lọt vào file xuất.
 *  - Lớp chặn thứ hai: mọi chuỗi (kể cả trong trường được phép) trông giống khóa/token/đường dẫn/email/URL có khóa đều bị bỏ.
 *  - NHẬP chỉ nhận đúng các trường trong danh sách cho phép, kiểm chặt kiểu và khoảng giá trị; `features.*` luôn đi qua validate của mảnh.
 *    Không bao giờ nhập bí mật, token, đồng ý (consent), đường dẫn, danh sách lệnh an toàn, thiết bị ghép đôi.
 *  - ĐẶT LẠI không xóa bí mật/tài khoản đã đăng nhập/đường dẫn/dữ liệu người dùng (PROTECTED_*).
 */
import { redact } from "./redact";
import { isValidAccelerator } from "./hotkey";
import type { SettingsGroup, SettingsSection } from "./m7-types";
import { LAUNCHER_GROUPS } from "./m8-types";

// ---------------------------------------------------------------- Kiểu

/** Phần của một mảnh cài đặt (src/main/settings-fragments/types.ts) mà lõi dùng. */
export interface FragmentLike { ns: string; defaults: object; validate(raw: unknown, fallback: never): unknown }
export interface ConfigEnv {
  /** DEFAULTS của Settings (src/main/settings.ts). */
  defaults: Record<string, unknown>;
  /** Các mảnh đã đăng ký (FRAGMENTS). */
  fragments: readonly FragmentLike[];
}
/** Settings đang dùng (hoặc phần cần thiết của nó). */
export type SettingsLike = Record<string, unknown>;

export const EXPORT_VERSION = 1;
/** Giới hạn kích thước tệp nhập (byte). Tệp xuất thật chỉ vài KB. */
export const MAX_IMPORT_BYTES = 256 * 1024;
const MAX_STRING = 200;
const MAX_ARRAY = 500;
const MAX_SKIPPED = 100;

export interface ExportedConfig { version: number; exportedAt: string; data: Record<string, unknown> }
export type SkipReason = "unknown" | "forbidden" | "invalid" | "sensitive" | "unsupported-version" | "too-large" | "bad-format";
export interface SkippedKey { key: string; reason: SkipReason }
export interface ImportResult {
  /** Bản vá cho settings:set (modules gộp từng khóa; features: mỗi ns chỉ có các khóa gốc bị đổi, đã qua validate của mảnh). */
  patch: Record<string, unknown>;
  accepted: string[];
  skipped: SkippedKey[];
}
export interface ResetResult { patch: Record<string, unknown>; /** Các khóa thật sự đổi (để hiển thị). */ changed: string[] }

// ---------------------------------------------------------------- Tiện ích thuần

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const clone = <T>(v: T): T => structuredClone(v);

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  const ao = a as Record<string, unknown>, bo = b as Record<string, unknown>;
  const ka = Object.keys(ao), kb = Object.keys(bo);
  return ka.length === kb.length && ka.every((k) => hasOwn(bo, k) && deepEqual(ao[k], bo[k]));
}

function getPath(o: unknown, path: readonly string[]): unknown {
  let cur: unknown = o;
  for (const p of path) { if (!isObj(cur) || !hasOwn(cur, p)) return undefined; cur = cur[p]; }
  return cur;
}
function setPath(o: Record<string, unknown>, path: readonly string[], v: unknown): void {
  let cur = o;
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i]!;
    if (!isObj(cur[k])) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[path[path.length - 1]!] = v;
}

// ---------------------------------------------------------------- Chuỗi nhạy cảm (lớp chặn thứ hai)

const SENSITIVE_PATTERNS: readonly RegExp[] = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{6,}/i, // OpenAI / Anthropic / Stripe
  /\bBearer\s+\S+/i,
  /\bBasic\s+[A-Za-z0-9+/=]{8,}/i,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{4,}/, /\bgithub_pat_[A-Za-z0-9_]{4,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{3,}/, // Slack
  /\bAIza[0-9A-Za-z_-]{6,}/, /\bya29\.[0-9A-Za-z_-]{4,}/, /\bGOCSPX-[0-9A-Za-z_-]{4,}/, /\b1\/\/[0-9A-Za-z_-]{20,}/, // Google
  /\bAKIA[0-9A-Z]{12,}/, // AWS
  /\beyJ[A-Za-z0-9_-]{6,}/, // JWT (cả khi bị cắt mất dấu chấm)
  /\b[A-Za-z0-9_-]{16,}\.apps\.googleusercontent\.com/i, // id ứng dụng Google
  /[?&](?:token|key|api_?key|apikey|secret|sig|signature|auth|access_token|password|pwd)=/i,
  /\/\/[^/\s:@]+:[^/\s@]+@/, // user:pass@host
  /private-[0-9a-f]{12,}/i, // URL lịch bí mật của Google
  /\.ics(?:[?#]|$)/i,
  /[A-Za-z0-9+/_=-]{32,}/, // chuỗi đặc dài, không khoảng trắng: gần như chắc là khóa
  /^[A-Za-z]:[\\/]/, /\\\\[^\\\s]/, /(?:^|\s)\/(?:Users|home|root|etc|var|mnt)\//, /[A-Za-z]:\\[^\s]/, // đường dẫn
  /[^\s@]+@[^\s@]+\.[A-Za-z]{2,}/, // email / id tài khoản
  /https?:\/\//i, // mọi URL: URL không nằm trong danh sách cho phép
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/,
];

/** Chuỗi trông giống bí mật, đường dẫn, địa chỉ hay tài khoản: không bao giờ xuất, không bao giờ nhập. */
export function looksSensitive(s: string): boolean {
  if (s.length > MAX_STRING) return true;
  // Phím tắt dài ("CommandOrControl+Alt+Shift+Space" = 32 ký tự liền) không phải khóa: từng bị rơi khi xuất/nhập vì mẫu "chuỗi đặc dài" bên dưới.
  if (s.includes("+") && isValidAccelerator(s)) return false;
  if (SENSITIVE_PATTERNS.some((re) => re.test(s))) return true;
  try { return redact(s) !== s; } catch { return true; }
}

const SECRET_NAME = /(?:secret|token|password|passwd|credential|api_?key|apikey|client_?id|clientid|private|cookie|bearer|auth|consent|path|dir$|url|account|email|iban)/i;

// ---------------------------------------------------------------- Trường cấp gốc của Settings

type Check = (v: unknown) => boolean;
const bool: Check = (v) => typeof v === "boolean";
const int = (lo: number, hi: number): Check => (v) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const oneOf = (...a: readonly string[]): Check => (v) => typeof v === "string" && a.includes(v);
const pattern = (re: RegExp): Check => (v) => typeof v === "string" && re.test(v);
const accel: Check = (v) => isValidAccelerator(v);
const tabIds: Check = (v) => Array.isArray(v) && v.length <= 64 && new Set(v).size === v.length && v.every((x) => typeof x === "string" && /^[\w-]{1,40}$/.test(x) && x !== "home");

/** DANH SÁCH CHO PHÉP cấp gốc: khóa → kiểm tra giá trị. Khóa không có ở đây thì không xuất, không nhập. */
export const TOP_EXPORT: Readonly<Record<string, Check>> = {
  sound: bool, collapseSec: int(2, 60), staleSec: int(30, 3600), storePrompt: bool,
  hotkey: accel, assistantHotkey: accel, liveHotkey: accel, voiceHotkey: accel, launcherHotkey: accel,
  autostart: bool, display: oneOf("primary", "cursor"), notchOffset: int(-300, 300),
  language: oneOf("vi", "en"), languageAuto: bool, accent: pattern(/^#[0-9a-fA-F]{6}$/), theme: pattern(/^[a-z][a-z0-9-]{0,31}$/),
  privacyMode: bool, hideFromCapture: bool, cpuThreshold: int(50, 100), ramThreshold: int(50, 100),
  focusMinutes: int(1, 180), breakMinutes: int(1, 60),
  assistantProvider: oneOf("cli", "api"), assistantModel: pattern(/^[A-Za-z0-9._:/[\]-]{0,100}$/), assistantDailyTokens: int(0, 1e9),
  assistantWithAgents: bool, assistantWeb: bool, bargeIn: bool, speak: bool,
  voiceLang: oneOf("vi", "en"), voiceQuality: oneOf("auto", "fast", "accurate"), voiceEngine: oneOf("auto", "windows", "whisper"), voiceNoise: bool, voiceGpu: bool,
  glass: bool, glassBlur: int(0, 40), glassTint: int(35, 100), glassShine: int(0, 100), artTint: bool,
  openOnHover: bool, passThrough: bool, motion: oneOf("system", "reduced", "full"),
  tabOrder: tabIds, hiddenTabs: tabIds, pinnedTabs: tabIds, shelfKeep: bool, doubleCtrl: bool, powerSaver: oneOf("auto", "on", "off"),
};

/**
 * Khóa cấp gốc BIẾT RÕ là không được xuất/nhập (và không bị đặt lại nếu là dữ liệu/trạng thái của máy).
 * Chỉ để báo "forbidden" thay vì "unknown" và để test; xuất vẫn theo danh sách cho phép ở trên.
 */
export const TOP_FORBIDDEN: readonly string[] = [
  "port", "approveFromIsland", "notesDir", "hiddenProjects", "projectNames", "voiceMic", "dndUntil", "systemAlertSnoozeUntil",
  "onboarded", "hotkeysReset1", "hotkeysDefaults2", "fullscreenAvoidOff1", "pinnedTabsInit1", "workLimits1", "captureOptIn1", "assistantModel1", "schemaVersion", "features", "modules",
];
/** Khóa cấp gốc không bao giờ bị đặt lại (đường dẫn, dữ liệu người dùng, cờ trạng thái máy). */
export const PROTECTED_TOP: readonly string[] = ["port", "notesDir", "hiddenProjects", "projectNames", "dndUntil", "systemAlertSnoozeUntil", "onboarded", "hotkeysReset1", "hotkeysDefaults2", "fullscreenAvoidOff1", "pinnedTabsInit1", "workLimits1", "captureOptIn1", "assistantModel1", "schemaVersion", "features", "modules"];

// ---------------------------------------------------------------- Trường trong `features.<ns>`

/**
 * DANH SÁCH CHO PHÉP cho từng namespace: đường dẫn chấm tới LÁ (giá trị đơn hoặc mảng đơn giản).
 * Cố ý KHÔNG có: khóa/ID/mật khẩu ứng dụng (calendar.google*, msClientId), đường dẫn (assistant.claudePath/codexPath),
 * đồng ý (notifications.mirrorConsent/mirrorWindows, media.lyricsConsent), danh sách cá nhân (vipList, mutedApps, vipNames, keywords, subjects,
 * aliases, pinned, custom, corrections, excludedApps), lệnh an toàn (agents.safeList), điều khiển từ xa/ghép đôi (agents.remote, pairing).
 */
export const FEATURE_EXPORT: Readonly<Record<string, readonly string[]>> = {
  calendar: ["remindMin", "refreshMin", "hideTitlesPrivate", "dndInMeeting", "prepareCard", "afterMeetingHints",
    "reminders.offsets", "reminders.respectAlarms", "reminders.escalate", "reminders.meetingBreaksProfiles", "reminders.travelMin",
    "workHours.days", "workHours.startMin", "workHours.endMin"],
  codex: ["readUsage", "quietMin", "permissions"],
  controls: ["wifiScan", "appVolumes"],
  orbchat: ["enabled", "hotkey", "listen", "quickEnd", "rate"],
  smart: ["enabled", "hideOnCapture", "captureKeys", "captureAction", "orbOnGame", "orbOnAssistantUnpinned"],
  peeks: ["power", "audio", "locks", "volume", "showMs", "avoidFullscreen", "fullscreenIncludeMedia", "fullscreenExceptions"],
  notifications: ["showBody", "vipBreakDnd", "missedSummary", "remindersBreakDnd"],
  media: ["lyricsCacheDays"],
  updates: ["intervalHours", "allowPrerelease"],
  inbox: ["retentionDaysMessages", "retentionDaysCalendar", "maxItems", "sensitiveKeywords", "remindMinutes", "maskWhenSharing", "showSensitive"],
  profiles: ["enabled", "priority", "gameApps", "playerApps", "meetingApps", "scanLibraries", "hotkey", "aftercare"],
  ent: ["media.autoPrimary", "media.tintFromCover", 
    "movie.summaryOnPause"],
  agents: ["rules.defaultExpiry", "rules.defaultScope", "decisionLog.enabled", "decisionLog.keepDays",
    "insight.completionSummary", "insight.contextWarnPct", "insight.usageWarn",
    "insight.anomaly.enabled", "insight.anomaly.repeatFail", "insight.anomaly.longRunMin",
    "sessions.groupByProject", "sessions.hideOlderHours", "sessions.onlyNeedsMe", "sessions.sortMode", "sessions.nextNeedsHotkey", "notify.onDone"],
  assistant: ["provider", "models.claude", "models.codex", "effort", "timeoutSec"],
  // M7 (mảnh `ui` do người tích hợp thêm; nếu chưa đăng ký thì các đường dẫn này bị bỏ qua).
  // Công cụ và phần nhỏ khác. Bỏ có chủ đích: đường dẫn (lnc.folders, notes.dir/exportDir, quick.shotDir), kết nối tài khoản (tasks.google/microsoft),
  // và việc GHI LẠI clipboard (clip.enabled/persist, bộ lọc bí mật): phải tự bật trên từng máy. `cu` và `work` (quyền cho trợ lý) cũng vậy nên không có ở đây.
  lnc: ["enabled", "indexFiles", "scanDrives", "frecency", "zones", ...LAUNCHER_GROUPS.map((g) => `sources.${g}`)],
  focus: ["enabled", "blockApps", "muteNotifications", "dailyGoalMin", "weeklyStats", "autoBreak", "askTask"],
  tasks: ["enabled", "remindersEnabled", "appReminders", "showInToday"],
  notes: ["enabled", "autoTagApp", "quickHotkey", "voice"],
  clip: ["maxItems", "ttlMinutes", "skipOtp"],
  shelf: ["enabled", "mode", "autoCleanMinutes", "maxCopyMB", "showSize"],
  quick: ["enabled", "groups", "clocks"],
  startup: ["delaySec"],
  sound: ["volume", "need", "done", "error", "stopped", "limit", "reminder", "repeatNeed", "awayRecap", "doneMinSec"],
  priv: ["otpTtlMin", "maskOnShare"],
  symbi: ["pet", "hideCursor", "kind", "mode", "size", "tendrils", "energy", "sound", "sleepSec", "hideFullscreen"],
  ui: ["textScale", "scheme", "bubbles", "venom", "urgentSound", "haptics", "hotzone.widthPx", "hotzone.heightPx", "hotzone.delayMs",
    "gestures.touchpad", "gestures.wheelVolume", "gestures.touch", "focusHotkey",
    "placement.align", "placement.offsetY", "placement.offsetX", "placement.avoidNotch", "placement.pushWindows"],
};
/** Namespace không bao giờ xuất/nhập/đặt lại (thiết bị ghép đôi, nhật ký, khóa). */
export const NEVER_NS: readonly string[] = ["pairing"];

/** Khóa gốc trong ns không bao giờ bị đặt lại: bí mật/tài khoản, đường dẫn, dữ liệu do người dùng tự tạo. Đường dẫn chấm. */
export const PROTECTED_FEATURE: Readonly<Record<string, readonly string[]>> = {
  calendar: ["googleClientId", "googleClientSecret", "msClientId"],
  assistant: ["claudePath", "codexPath", "customModels", "modelOverrides"],
  profiles: ["custom"],
  agents: ["sessions.pinned", "sessions.aliases"],
  notes: ["dir", "exportDir"],
  lnc: ["folders"],
  quick: ["shotDir"],
  ent: ["media.lyricsOffsets"],
  clip: ["enabled", "persist"], // tắt là xóa lịch sử đã lưu: chỉ người dùng tự tắt
};

const MODULE_KEY = (env: ConfigEnv) => Object.keys(isObj(env.defaults.modules) ? env.defaults.modules : {});

function fragOf(env: ConfigEnv, ns: string): FragmentLike | undefined { return env.fragments.find((f) => f.ns === ns); }

/** Mảng đơn giản: tối đa MAX_ARRAY phần tử, mỗi phần tử là số hữu hạn hoặc chuỗi không nhạy cảm. */
function simpleValue(v: unknown): boolean {
  if (typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string") return !looksSensitive(v);
  if (Array.isArray(v)) return v.length <= MAX_ARRAY && v.every((x) => (typeof x === "number" && Number.isFinite(x)) || (typeof x === "string" && !looksSensitive(x)));
  return false;
}
/** Cùng kiểu với giá trị mặc định (số/chuỗi/bool/mảng). */
function sameKind(v: unknown, d: unknown): boolean {
  if (Array.isArray(d)) return Array.isArray(v);
  return typeof v === typeof d && !Array.isArray(v) && v !== null;
}

// ---------------------------------------------------------------- Xuất

/** Cấu hình để ghi ra tệp. Không chứa bí mật/token/đường dẫn/tài khoản (xem phần đầu tệp). */
export function exportConfig(settings: SettingsLike, env: ConfigEnv, now: number = Date.now()): ExportedConfig {
  const data: Record<string, unknown> = {};
  for (const [k, ok] of Object.entries(TOP_EXPORT)) {
    if (!hasOwn(settings, k)) continue;
    const v = settings[k];
    if (!ok(v) || !simpleValue(v)) continue;
    data[k] = clone(v);
  }
  const mods = isObj(settings.modules) ? settings.modules : {};
  const modOut: Record<string, boolean> = {};
  for (const id of MODULE_KEY(env)) if (typeof mods[id] === "boolean") modOut[id] = mods[id] as boolean;
  if (Object.keys(modOut).length) data.modules = modOut;

  const feats = isObj(settings.features) ? settings.features : {};
  const featOut: Record<string, unknown> = {};
  for (const f of env.fragments) {
    const paths = FEATURE_EXPORT[f.ns];
    if (!paths || NEVER_NS.includes(f.ns) || !isObj(feats[f.ns])) continue;
    const out: Record<string, unknown> = {};
    for (const p of paths) {
      const path = p.split(".");
      const v = getPath(feats[f.ns], path);
      const d = getPath(f.defaults, path);
      if (v === undefined || d === undefined || !sameKind(v, d)) continue;
      // Mảng: bỏ riêng phần tử nhạy cảm thay vì bỏ cả mảng.
      const val = Array.isArray(v) ? v.filter((x) => typeof x === "number" ? Number.isFinite(x) : typeof x === "string" && !looksSensitive(x)).slice(0, MAX_ARRAY) : v;
      if (!simpleValue(val)) continue;
      setPath(out, path, clone(val));
    }
    if (Object.keys(out).length) featOut[f.ns] = out;
  }
  if (Object.keys(featOut).length) data.features = featOut;
  return { version: EXPORT_VERSION, exportedAt: new Date(now).toISOString(), data };
}

// ---------------------------------------------------------------- Nhập

/** Dò đệ quy `src` theo danh sách lá cho phép; thu giá trị lá hợp lệ vào `out`, báo phần còn lại. */
function collectLeaves(src: Record<string, unknown>, allowed: readonly string[], prefix: string[], out: Array<{ path: string[]; value: unknown }>, skipped: SkippedKey[], label: string): void {
  for (const k of Object.keys(src)) {
    if (!hasOwn(src, k)) continue;
    const path = [...prefix, k];
    const dotted = path.join(".");
    const key = `${label}.${dotted}`;
    if (allowed.includes(dotted)) { out.push({ path, value: src[k] }); continue; }
    if (allowed.some((a) => a.startsWith(dotted + "."))) {
      if (isObj(src[k])) collectLeaves(src[k] as Record<string, unknown>, allowed, path, out, skipped, label);
      else skipped.push({ key, reason: "invalid" });
      continue;
    }
    skipped.push({ key, reason: SECRET_NAME.test(k) ? "forbidden" : "unknown" });
  }
}

function skipPush(skipped: SkippedKey[], key: string, reason: SkipReason): void {
  if (skipped.length < MAX_SKIPPED) skipped.push({ key, reason });
}

/**
 * Nhập cấu hình từ JSON (chuỗi hoặc đối tượng đã đọc). Không bao giờ ném lỗi. `current` là Settings đang dùng (làm dự phòng cho validate).
 * Trả bản vá gửi settings:set; renderer/main áp dụng, lõi không tự ghi.
 */
export function importConfig(json: unknown, current: SettingsLike, env: ConfigEnv): ImportResult {
  const skipped: SkippedKey[] = [];
  const accepted: string[] = [];
  const patch: Record<string, unknown> = {};
  const fail = (reason: SkipReason): ImportResult => ({ patch: {}, accepted: [], skipped: [{ key: "(tệp)", reason }] });

  let doc: unknown = json;
  if (typeof json === "string") {
    if (new TextEncoder().encode(json).length > MAX_IMPORT_BYTES) return fail("too-large");
    try { doc = JSON.parse(json.replace(/^﻿/, "")); } catch { return fail("bad-format"); }
  } else {
    let size = 0;
    try { size = JSON.stringify(json)?.length ?? 0; } catch { return fail("bad-format"); }
    if (size > MAX_IMPORT_BYTES) return fail("too-large");
  }
  if (!isObj(doc)) return fail("bad-format");
  const version = doc.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return fail("bad-format");
  if (version > EXPORT_VERSION) return fail("unsupported-version");
  if (!isObj(doc.data)) return fail("bad-format");
  const data = doc.data;

  for (const k of Object.keys(data)) {
    if (k === "modules" || k === "features") continue;
    if (!hasOwn(TOP_EXPORT, k)) { skipPush(skipped, k, TOP_FORBIDDEN.includes(k) || SECRET_NAME.test(k) ? "forbidden" : "unknown"); continue; }
    const v = data[k];
    if (!TOP_EXPORT[k]!(v)) { skipPush(skipped, k, "invalid"); continue; }
    if (!simpleValue(v)) { skipPush(skipped, k, "sensitive"); continue; }
    patch[k] = clone(v);
    accepted.push(k);
  }

  if (data.modules !== undefined) {
    if (!isObj(data.modules)) skipPush(skipped, "modules", "invalid");
    else {
      const known = MODULE_KEY(env);
      const mp: Record<string, boolean> = {};
      for (const id of Object.keys(data.modules)) {
        const key = `modules.${id}`;
        if (!known.includes(id)) skipPush(skipped, key, "unknown");
        else if (typeof data.modules[id] !== "boolean") skipPush(skipped, key, "invalid");
        else { mp[id] = data.modules[id] as boolean; accepted.push(key); }
      }
      if (Object.keys(mp).length) patch.modules = mp;
    }
  }

  if (data.features !== undefined) {
    if (!isObj(data.features)) skipPush(skipped, "features", "invalid");
    else {
      const fp: Record<string, Record<string, unknown>> = {};
      const curFeatures = isObj(current.features) ? current.features : {};
      for (const ns of Object.keys(data.features)) {
        const label = `features.${ns}`;
        const frag = fragOf(env, ns);
        if (NEVER_NS.includes(ns)) { skipPush(skipped, label, "forbidden"); continue; }
        const allowed = FEATURE_EXPORT[ns];
        if (!frag || !allowed) { skipPush(skipped, label, "unknown"); continue; }
        const src = data.features[ns];
        if (!isObj(src)) { skipPush(skipped, label, "invalid"); continue; }

        const leaves: Array<{ path: string[]; value: unknown }> = [];
        const local: SkippedKey[] = [];
        collectLeaves(src, allowed, [], leaves, local, label);
        for (const s of local) skipPush(skipped, s.key, s.reason);

        const cur = isObj(curFeatures[ns]) ? (curFeatures[ns] as Record<string, unknown>) : (clone(frag.defaults) as Record<string, unknown>);
        const cand = clone(cur);
        const ok: Array<{ path: string[]; value: unknown }> = [];
        for (const l of leaves) {
          const key = `${label}.${l.path.join(".")}`;
          const d = getPath(frag.defaults, l.path);
          if (d === undefined || !sameKind(l.value, d)) { skipPush(skipped, key, "invalid"); continue; }
          if (!simpleValue(l.value)) { skipPush(skipped, key, typeof l.value === "string" || Array.isArray(l.value) ? "sensitive" : "invalid"); continue; }
          setPath(cand, l.path, clone(l.value));
          ok.push(l);
        }
        if (!ok.length) continue;

        // validate của mảnh là cửa cuối: giá trị sai/ngoài khoảng bị trả về dự phòng, ta phát hiện bằng so sánh.
        let valid: Record<string, unknown>;
        try { const r = frag.validate(cand, cur as never); valid = isObj(r) ? r : cur; } catch { valid = cur; }
        const touched = new Set<string>();
        for (const l of ok) {
          const key = `${label}.${l.path.join(".")}`;
          const got = getPath(valid, l.path);
          // Chặt: chỉ nhận khi validate giữ NGUYÊN giá trị. Giá trị bị kẹp/chuẩn hóa/trả về dự phòng đều bị từ chối (không nhận "gần đúng").
          if (deepEqual(got, l.value)) { accepted.push(key); touched.add(l.path[0]!); }
          else skipPush(skipped, key, "invalid");
        }
        if (touched.size) {
          fp[ns] = {};
          for (const top of touched) fp[ns]![top] = clone(valid[top]);
        }
      }
      if (Object.keys(fp).length) patch.features = fp;
    }
  }
  return { patch, accepted, skipped };
}

// ---------------------------------------------------------------- Mục Cài đặt và đặt lại

export interface SectionInfo extends SettingsSection { group: SettingsGroup }
interface SectionDef {
  id: string; group: SettingsGroup; keywords: string[]; advanced?: boolean;
  top?: string[]; modules?: string[];
  /** ns → khóa gốc trong ns, hoặc "*" (cả ns, trừ phần được bảo vệ). */
  features?: Record<string, string[] | "*">;
}

/** Tên hiển thị mặc định cho khóa i18n `cfg.sec.<id>` (người tích hợp đưa vào i18n.ts). */
export const SECTION_I18N: Readonly<Record<string, { vi: string; en: string }>> = {
  general: { vi: "Chung", en: "General" },
  position: { vi: "Vị trí và cử chỉ", en: "Position and gestures" },
  timer: { vi: "Tập trung và nghỉ", en: "Focus and breaks" },
  controls: { vi: "Điều khiển nhanh", en: "Quick controls" },
  appearance: { vi: "Giao diện", en: "Appearance" },
  smart: { vi: "Island thông minh", en: "Smart island" },
  notifications: { vi: "Thông báo", en: "Notifications" },
  inbox: { vi: "Hộp thư hợp nhất", en: "Unified inbox" },
  calendar: { vi: "Lịch và cuộc họp", en: "Calendar and meetings" },
  profiles: { vi: "Hồ sơ ngữ cảnh", en: "Context profiles" },
  media: { vi: "Media", en: "Media" },
  agent: { vi: "Agent", en: "Agents" },
  assistant: { vi: "Trợ lý và giọng nói", en: "Assistant and voice" },
  hotkeys: { vi: "Phím tắt", en: "Hotkeys" },
  privacy: { vi: "Quyền riêng tư", en: "Privacy" },
  modules: { vi: "Tính năng bật/tắt", en: "Feature toggles" },
  advanced: { vi: "Nâng cao", en: "Advanced" },
};

const SECTIONS: readonly SectionDef[] = [
  { id: "general", group: "general", keywords: ["ngôn ngữ", "language", "khởi động", "autostart", "startup", "màn hình", "display", "pin", "battery", "power"],
    top: ["language", "languageAuto", "autostart", "display", "notchOffset", "powerSaver"], features: { startup: ["delaySec"] } },
  { id: "position", group: "general", keywords: ["vị trí", "position", "notch", "tai thỏ", "màn hình", "display", "vùng nóng", "hot zone", "cử chỉ", "gesture", "touchpad"],
    top: ["notchOffset"], features: { ui: ["placement", "hotzone", "gestures"] } },
  { id: "timer", group: "general", keywords: ["tập trung", "focus", "pomodoro", "nghỉ", "break", "hẹn giờ", "timer"], top: ["focusMinutes", "breakMinutes"], modules: ["pomodoro"], features: { focus: "*" } },
  { id: "controls", group: "general", keywords: ["wifi", "bluetooth", "âm lượng", "volume", "điều khiển", "controls"], modules: ["controls"], features: { controls: "*" } },
  { id: "appearance", group: "appearance", keywords: ["màu", "accent", "giao diện", "theme", "chủ đề", "kính", "glass", "liquid", "cỡ chữ", "text size", "chuyển động", "motion", "sáng", "tối", "dark", "light", "tab", "dock", "rê chuột", "hover", "venom", "sợi", "hiệu ứng", "thú cưng", "pet", "mèo", "cat", "con trỏ", "cursor"],
    top: ["accent", "theme", "glass", "glassBlur", "glassTint", "glassShine", "artTint", "motion", "openOnHover", "passThrough", "tabOrder", "hiddenTabs", "pinnedTabs"],
    features: { ui: ["textScale", "scheme", "bubbles", "venom", "placement", "hotzone", "gestures"], symbi: "*" } },
  { id: "smart", group: "appearance", keywords: ["island thông minh", "smart island", "orb", "ẩn khi chụp", "hide on capture", "chụp màn hình", "screenshot", "quay màn hình", "screen recording", "chơi game", "game"], features: { smart: "*" } },
  { id: "notifications", group: "notifications", keywords: ["thông báo", "notification", "âm thanh", "sound", "tự thu", "collapse", "peek", "sạc", "charging", "tai nghe", "headphones", "không làm phiền", "dnd"],
    top: ["collapseSec"], modules: ["notifications", "peeks"], features: { notifications: "*", peeks: "*", ui: ["urgentSound", "haptics"] } },
  { id: "inbox", group: "notifications", keywords: ["hộp thư", "inbox", "tin nhắn", "message", "otp", "từ khóa", "keyword", "nhắc", "remind"], modules: ["inbox"], features: { inbox: "*" } },
  { id: "calendar", group: "calendar", keywords: ["lịch", "calendar", "họp", "meeting", "nhắc", "reminder", "giờ làm việc", "work hours", "ical"], modules: ["calendar"], features: { calendar: "*" } },
  { id: "profiles", group: "profiles", keywords: ["hồ sơ", "profile", "game", "xem phim", "movie", "trình chiếu", "presenting", "tập trung", "focus", "ngữ cảnh", "context"], modules: ["profile"], features: { profiles: "*" } },
  { id: "media", group: "media", keywords: ["nhạc", "music", "media", "lời bài hát", "lyrics", "phim", "movie"],
    modules: ["media", "lyrics"], features: { media: "*", ent: "*" } },
  { id: "agent", group: "agent", keywords: ["agent", "claude code", "codex", "quyền", "permission", "duyệt", "approve", "phiên", "session", "nhật ký", "log"],
    top: ["approveFromIsland", "staleSec", "sound"], modules: ["agents", "codex"], features: { agents: "*", codex: "*", sound: "*" } },
  { id: "assistant", group: "agent", keywords: ["trợ lý", "assistant", "giọng nói", "voice", "mic", "model", "mô hình", "token", "đọc to", "speak"],
    top: ["assistantProvider", "assistantModel", "assistantDailyTokens", "assistantWithAgents", "assistantWeb", "bargeIn", "speak", "voiceLang", "voiceQuality", "voiceEngine", "voiceNoise", "voiceGpu"],
    modules: ["assistant"], features: { assistant: "*" } },
  { id: "hotkeys", group: "hotkeys", keywords: ["phím tắt", "hotkey", "shortcut", "bàn phím", "keyboard"], top: ["hotkey", "assistantHotkey", "liveHotkey", "voiceHotkey", "launcherHotkey", "doubleCtrl"], features: { ui: ["focusHotkey"], orbchat: ["enabled", "hotkey", "listen", "quickEnd", "rate"] } },
  { id: "privacy", group: "privacy", keywords: ["riêng tư", "privacy", "ghi hình", "capture", "chia sẻ màn hình", "screen share", "lưu", "store", "dữ liệu", "data"], top: ["privacyMode", "hideFromCapture", "storePrompt", "shelfKeep"], features: { priv: "*" } },
  { id: "modules", group: "advanced", advanced: true, keywords: ["module", "tính năng", "feature", "bật", "tắt", "toggle"], modules: ["*"] },
  { id: "advanced", group: "advanced", advanced: true, keywords: ["nâng cao", "advanced", "cổng", "port", "cập nhật", "update"],
    // Nút "Đặt lại" của mục này nằm ở Tính năng › Hiệu năng máy: chỉ gồm thứ hiện ở đó (cổng kết nối không bao giờ bị đặt lại).
    top: ["cpuThreshold", "ramThreshold"], modules: ["system"] },
];

export const SECTION_IDS: readonly string[] = SECTIONS.map((s) => s.id);

/** Danh sách mục cho trang Cài đặt (tìm kiếm, nhóm, nút Đặt lại). `label` là KHÓA i18n `cfg.sec.<id>`. */
export function sections(): SectionInfo[] {
  return SECTIONS.map((s) => ({ id: s.id, label: `cfg.sec.${s.id}`, keywords: [...s.keywords], group: s.group, ...(s.advanced ? { advanced: true } : {}) }));
}

/** Đặt `top` của ns về mặc định, giữ lại phần được bảo vệ (bí mật/đường dẫn/dữ liệu người dùng). */
function resetNsKey(env: ConfigEnv, ns: string, key: string, cur: Record<string, unknown>): { value: unknown; skip: boolean } {
  const frag = fragOf(env, ns);
  const def = frag ? (frag.defaults as Record<string, unknown>)[key] : undefined;
  if (!frag || def === undefined) return { value: undefined, skip: true };
  const prot = (PROTECTED_FEATURE[ns] ?? []).map((p) => p.split("."));
  if (prot.some((p) => p.length === 1 && p[0] === key)) return { value: undefined, skip: true };
  const value = clone(def);
  for (const p of prot) {
    if (p[0] !== key || p.length < 2 || !isObj(value)) continue;
    const keep = getPath(cur, p);
    if (keep !== undefined) setPath(value, p.slice(1), clone(keep));
  }
  return { value, skip: false };
}

function buildReset(def: Pick<SectionDef, "top" | "modules" | "features">, current: SettingsLike, env: ConfigEnv): ResetResult {
  const patch: Record<string, unknown> = {};
  const changed: string[] = [];
  for (const k of def.top ?? []) {
    if (PROTECTED_TOP.includes(k) || !hasOwn(env.defaults, k)) continue;
    if (!deepEqual(current[k], env.defaults[k])) { patch[k] = clone(env.defaults[k]); changed.push(k); }
  }
  const dm = isObj(env.defaults.modules) ? env.defaults.modules : {};
  const cm = isObj(current.modules) ? current.modules : {};
  const mp: Record<string, boolean> = {};
  const ids = (def.modules ?? []).includes("*") ? Object.keys(dm) : (def.modules ?? []);
  for (const id of ids) if (typeof dm[id] === "boolean" && cm[id] !== dm[id]) { mp[id] = dm[id] as boolean; changed.push(`modules.${id}`); }
  if (Object.keys(mp).length) patch.modules = mp;

  const cf = isObj(current.features) ? current.features : {};
  const fp: Record<string, Record<string, unknown>> = {};
  for (const [ns, keys] of Object.entries(def.features ?? {})) {
    const frag = fragOf(env, ns);
    if (!frag || NEVER_NS.includes(ns)) continue;
    const cur = isObj(cf[ns]) ? (cf[ns] as Record<string, unknown>) : {};
    const list = keys === "*" ? Object.keys(frag.defaults) : keys;
    for (const k of list) {
      const r = resetNsKey(env, ns, k, cur);
      if (r.skip) continue;
      if (!deepEqual(cur[k], r.value)) { (fp[ns] ??= {})[k] = r.value; changed.push(`features.${ns}.${k}`); }
    }
  }
  if (Object.keys(fp).length) patch.features = fp;
  return { patch, changed };
}

/** Bản vá đặt MỘT mục về mặc định. id lạ → bản vá rỗng. Không đụng bí mật/tài khoản/đường dẫn/dữ liệu người dùng. */
export function resetSection(id: string, current: SettingsLike, env: ConfigEnv): ResetResult {
  const def = SECTIONS.find((s) => s.id === id);
  return def ? buildReset(def, current, env) : { patch: {}, changed: [] };
}

/** Bản vá đặt TOÀN BỘ về mặc định, trừ phần được bảo vệ (PROTECTED_*). */
export function resetAll(current: SettingsLike, env: ConfigEnv): ResetResult {
  const features: Record<string, "*"> = {};
  for (const f of env.fragments) if (!NEVER_NS.includes(f.ns)) features[f.ns] = "*";
  return buildReset({ top: Object.keys(env.defaults).filter((k) => !PROTECTED_TOP.includes(k)), modules: ["*"], features }, current, env);
}

// View-model THUẦN của hồ sơ ngữ cảnh (M4-ui): không React, không IPC, không đồng hồ ẩn → test thẳng được.
// Mọi chuỗi đi qua hàm tra `t` (profiles/i18n.ts) nên chạy được ở cả hai ngôn ngữ.
import {
  BUILTIN_OVERLAYS, BUILTIN_PRIMARY, DEFAULT_PRIORITY,
  type Aftercare, type AftercareCard, type DisplayPolicy, type Evidence, type EvidenceKind, type NormalPolicy, type PermissionPolicy,
  type Profile, type ProfileId, type ProfilePolicy, type ProfileSnapshot, type UrgentPolicy,
} from "../../core/profile-types";
import { profileName, type ProfKey, type Tp } from "./i18n";

export const MIN = 60_000;
export const MAX_NAME = 40;
export const MAX_EXE = 64;
export const MAX_APPS = 200;

// ---------------------------------------------------------------- Tên ứng dụng (tên tiến trình, chữ thường, bỏ .exe)

const PRETTY: Record<string, string> = {
  teams: "Teams", "ms-teams": "Teams", zoom: "Zoom", webex: "Webex", webexmta: "Webex", slack: "Slack", skype: "Skype", discord: "Discord",
  vlc: "VLC", mpv: "mpv", "mpc-hc": "MPC-HC", "mpc-hc64": "MPC-HC", "mpc-be": "MPC-BE", "mpc-be64": "MPC-BE", potplayermini: "PotPlayer", potplayermini64: "PotPlayer",
  netflix: "Netflix", wmplayer: "Windows Media Player", powerpnt: "PowerPoint", obs64: "OBS", obs: "OBS", chrome: "Chrome", msedge: "Edge", firefox: "Firefox",
};

/** Tên hiển thị cho tên tiến trình: có bảng tên quen thuộc, còn lại viết hoa chữ đầu. Rỗng → "". */
export function prettyApp(exe: string | undefined): string {
  const e = (exe ?? "").trim().toLowerCase().replace(/\.exe$/, "");
  if (!e) return "";
  return PRETTY[e] ?? e.charAt(0).toUpperCase() + e.slice(1);
}

/** Chuẩn hóa một tên tiến trình người dùng gõ: bỏ khoảng trắng đầu/cuối, chữ thường, bỏ .exe. Không đoán đường dẫn: chứa \ hoặc / là không hợp lệ. */
export function normalizeExe(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.exe$/, "").trim();
}

const EXE_RE = /^[a-z0-9][a-z0-9 ._&+()-]*$/;
export function isValidExe(raw: string): boolean {
  const e = normalizeExe(raw);
  return e.length > 0 && e.length <= MAX_EXE && EXE_RE.test(e);
}

/** Tách chuỗi "vlc, zoom; teams" thành danh sách hợp lệ (không trùng, giữ thứ tự) và danh sách tên hỏng. */
export function parseExeList(text: string): { ok: string[]; bad: string[] } {
  const ok: string[] = [];
  const bad: string[] = [];
  for (const part of text.split(/[,;\n]/)) {
    const raw = part.trim();
    if (!raw) continue;
    if (!isValidExe(raw)) { if (!bad.includes(raw)) bad.push(raw.slice(0, MAX_EXE)); continue; }
    const e = normalizeExe(raw);
    if (!ok.includes(e)) ok.push(e);
  }
  return { ok, bad };
}

/** Thêm tên vào danh sách (đã hợp lệ, không trùng, tối đa MAX_APPS). */
export function addApps(list: readonly string[], add: readonly string[]): string[] {
  const out = [...list];
  for (const e of add) if (!out.includes(e) && out.length < MAX_APPS) out.push(e);
  return out;
}
export const removeApp = (list: readonly string[], exe: string): string[] => list.filter((x) => x !== exe);

// ---------------------------------------------------------------- Thời lượng

/** "1 giờ 12 phút", "35 phút", "dưới 1 phút" từ mili-giây (làm tròn xuống phút). */
export function formatDuration(ms: number, t: Tp): string {
  const total = Math.max(0, Math.floor(ms / MIN));
  if (total < 1) return t("dur_lt1");
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return t("dur_m", { m });
  return m === 0 ? t("dur_h", { h }) : t("dur_hm", { h, m });
}

/** Thời gian còn lại của ghi đè (làm tròn LÊN phút để không hiện "0 phút" khi còn vài giây). */
export function formatLeft(until: number, now: number, t: Tp): string {
  const ms = Math.max(0, until - now);
  return formatDuration(Math.ceil(ms / MIN) * MIN, t);
}

export function clockText(ms: number, lang: "vi" | "en"): string {
  return new Date(ms).toLocaleTimeString(lang === "vi" ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit" });
}

// ---------------------------------------------------------------- "Bật vì: …"

type BecauseGroup = "override" | "present" | "meeting" | "game" | "movie" | "focus" | "wfocus" | "sleep" | "away" | "locked" | "capture" | "privacy" | "battery" | "default";
/** Thứ tự ưu tiên để chọn "đầu câu": cái đứng trước thắng. */
const GROUPS: Array<{ id: BecauseGroup; kinds: EvidenceKind[]; appKinds: EvidenceKind[] }> = [
  { id: "override", kinds: ["override"], appKinds: [] },
  { id: "present", kinds: ["slideshow-window", "qns-presentation"], appKinds: ["slideshow-window"] },
  { id: "meeting", kinds: ["calendar", "call-app", "meeting-app-foreground"], appKinds: ["call-app", "meeting-app-foreground"] },
  { id: "game", kinds: ["game-app", "qns-d3d"], appKinds: ["game-app"] },
  { id: "movie", kinds: ["player-app", "fullscreen-video", "media-playing"], appKinds: ["player-app", "media-playing"] },
  { id: "focus", kinds: ["pomodoro"], appKinds: [] },
  { id: "sleep", kinds: ["schedule"], appKinds: [] },
  { id: "away", kinds: ["idle"], appKinds: [] },
  { id: "locked", kinds: ["locked"], appKinds: [] },
  { id: "wfocus", kinds: ["windows-focus"], appKinds: [] },
  { id: "capture", kinds: ["capture-app"], appKinds: ["capture-app"] },
  { id: "privacy", kinds: ["manual-privacy"], appKinds: [] },
  { id: "battery", kinds: ["battery"], appKinds: [] },
  { id: "default", kinds: ["default"], appKinds: [] },
];
/** Nhóm có câu riêng khi biết tên ứng dụng (khóa because_<nhóm>_app). */
const APP_GROUPS = new Set<BecauseGroup>(["present", "meeting", "game", "movie", "capture"]);
/** Nhãn ngắn trong ngoặc: bỏ các mã không mang thông tin ("default", "override"). */
const SILENT_SIGNALS = new Set<EvidenceKind>(["default", "override"]);

/** Nối danh sách kiểu "a, b và c". */
export function joinList(items: string[], t: Tp): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${t("because_and")} ${items[items.length - 1]}`;
}

/**
 * Dựng cụm sau "Bật vì:" từ bằng chứng của trọng tài. Ví dụ [calendar, call-app "teams"] → "đang họp Teams (lịch và mic)".
 * Chỉ dùng mã bằng chứng và tên ứng dụng; không bao giờ có nội dung riêng tư. Rỗng → "không có tín hiệu đặc biệt nào".
 */
export function becauseText(reasons: readonly Evidence[], t: Tp): string {
  const kinds = new Set(reasons.map((r) => r.kind));
  const group = GROUPS.find((g) => g.kinds.some((k) => kinds.has(k))) ?? GROUPS[GROUPS.length - 1]!;
  const app = reasons.filter((r) => group.appKinds.includes(r.kind) && r.detail).map((r) => prettyApp(r.detail))[0] ?? "";
  const head = app && APP_GROUPS.has(group.id) ? t(`because_${group.id}_app` as ProfKey, { app }) : t(`because_${group.id}` as ProfKey);
  const sigs: string[] = [];
  for (const r of reasons) {
    if (SILENT_SIGNALS.has(r.kind)) continue;
    const label = t(`sig_${r.kind}` as ProfKey);
    if (!sigs.includes(label)) sigs.push(label);
  }
  const shown = sigs.slice(0, 3);
  return shown.length >= 2 ? `${head} (${joinList(shown, t)})` : head;
}

const LEAD_RE = /^\s*(bật vì|because)\s*:\s*/i;
/**
 * Dòng "Bật vì: …" cho popover. Ưu tiên dựng lại từ state.reasons (đúng ngôn ngữ giao diện); thiếu thì dùng snap.because đã dựng ở main
 * (bỏ tiền tố cũ nếu có để không lặp). Hồ sơ Bình thường không có lý do → null (popover hiện câu "không có hồ sơ đặc biệt").
 */
export function becauseLine(snap: ProfileSnapshot, t: Tp): string | null {
  if (snap.state.primary === "normal" && snap.state.overlays.length === 0 && !snap.state.override) return null;
  const reasons = snap.state.reasons ?? [];
  if (reasons.length > 0) return t("because", { why: becauseText(reasons, t) });
  const main = (snap.because ?? "").replace(LEAD_RE, "").trim();
  return main ? t("because", { why: main }) : t("because", { why: becauseText([], t) });
}

// ---------------------------------------------------------------- Huy hiệu và popover

export interface BadgeModel {
  visible: boolean;
  icon: string;
  name: string;
  /** Có lớp phủ (pin yếu, chia sẻ riêng tư) cần chấm nhỏ. */
  dot: boolean;
  manual: boolean;
  label: string;
}

/** Huy hiệu ẩn khi hồ sơ Bình thường và không có lớp phủ, trừ khi đang mở rộng. Chính Bình thường + lớp phủ: dùng icon của lớp phủ. */
export function badgeModel(snap: ProfileSnapshot | null | undefined, expanded: boolean, t: Tp): BadgeModel {
  if (!snap) return { visible: false, icon: "agent", name: "", dot: false, manual: false, label: "" };
  const overlays = snap.overlays ?? [];
  const normal = snap.primary.id === "normal";
  const shown = normal && overlays.length > 0 ? overlays[0]! : snap.primary;
  const visible = !normal || overlays.length > 0 || expanded;
  const manual = !!snap.state.override;
  const parts = [t("badgeLabel", { name: profileName(shown, t) })];
  if (!normal && overlays.length > 0) parts.push(t("badgeOverlays", { names: overlays.map((o) => profileName(o, t)).join(", ") }));
  if (manual) parts.push(t("badgeManual"));
  return { visible, icon: shown.icon || "agent", name: profileName(shown, t), dot: !normal && overlays.length > 0, manual, label: parts.join(". ") };
}

export interface PopoverModel {
  because: string | null;
  canWrong: boolean;
  /** "Không áp hồ sơ này cho ứng dụng này nữa": chỉ khi biết exe tiền cảnh và hồ sơ không phải Bình thường. */
  canExclude: boolean;
  exe: string;
  app: string;
  /** Nhận diện chia sẻ màn hình chỉ là ước đoán: nhắc khi có dấu hiệu chia sẻ hoặc lớp phủ riêng tư. */
  shareWarn: boolean;
  overrideActive: boolean;
}

const SHARE_KINDS = new Set<EvidenceKind>(["capture-app", "qns-presentation"]);
export function popoverModel(snap: ProfileSnapshot, foregroundExe: string | undefined, t: Tp): PopoverModel {
  const exe = normalizeExe(foregroundExe ?? "");
  const normal = snap.state.primary === "normal";
  return {
    because: becauseLine(snap, t),
    canWrong: !normal,
    canExclude: !normal && exe.length > 0 && isValidExe(exe),
    exe,
    app: prettyApp(exe),
    shareWarn: (snap.state.overlays ?? []).includes("private-share") || (snap.state.reasons ?? []).some((r) => SHARE_KINDS.has(r.kind)),
    overrideActive: !!snap.state.override,
  };
}

// ---------------------------------------------------------------- Ghi đè 1 giờ

export type OverrideChoice = "30" | "60" | "120" | "eod";
export const OVERRIDE_CHOICES: readonly OverrideChoice[] = ["30", "60", "120", "eod"];
export const MAX_OVERRIDE_MIN = 720;

/** Số phút gửi cho profile:setOverride (1..720). "Đến hết ngày" = tới 24:00 giờ máy, kẹp trong khoảng cho phép. */
export function overrideMinutes(choice: OverrideChoice, now: number): number {
  if (choice !== "eod") return Number(choice);
  const end = new Date(now);
  end.setHours(24, 0, 0, 0);
  const min = Math.ceil((end.getTime() - now) / MIN);
  return Math.max(1, Math.min(MAX_OVERRIDE_MIN, min));
}
export const overrideLabelKey = (c: OverrideChoice): ProfKey => `dur_${c}` as ProfKey;

/** Hồ sơ chọn được cho ghi đè: hồ sơ chính đang bật, theo thứ tự ưu tiên. */
export function overrideChoices(profiles: readonly Profile[], priority: readonly ProfileId[]): Profile[] {
  return orderProfiles(profiles.filter((p) => p.kind === "primary" && p.enabled), priority);
}

// ---------------------------------------------------------------- Thứ tự ưu tiên

/** Danh sách id hồ sơ chính đầy đủ theo thứ tự: theo `priority`, hồ sơ chưa có nối cuối (dựng sẵn theo mặc định, riêng theo thứ tự danh sách). Bỏ id lạ và trùng. */
export function effectivePriority(profiles: readonly Profile[], priority: readonly ProfileId[]): ProfileId[] {
  const primary = profiles.filter((p) => p.kind === "primary").map((p) => p.id);
  const known = new Set<ProfileId>(primary);
  const out: ProfileId[] = [];
  for (const id of priority) if (known.has(id) && !out.includes(id)) out.push(id);
  const rest = primary.filter((id) => !out.includes(id));
  const builtin = DEFAULT_PRIORITY.filter((id) => rest.includes(id));
  return [...out, ...builtin, ...rest.filter((id) => !builtin.some((b) => b === id))];
}

export function orderProfiles(profiles: readonly Profile[], priority: readonly ProfileId[]): Profile[] {
  const by = new Map(profiles.map((p) => [p.id, p] as const));
  return effectivePriority(profiles, priority).map((id) => by.get(id)!).filter(Boolean);
}

/** "Bình thường" luôn là lưới đỡ cuối cùng: không cho đổi chỗ. */
export const isPinnedLast = (id: ProfileId): boolean => id === "normal";

export function canMove(order: readonly ProfileId[], id: ProfileId, dir: -1 | 1): boolean {
  const i = order.indexOf(id);
  if (i < 0 || isPinnedLast(id)) return false;
  const j = i + dir;
  if (j < 0 || j >= order.length) return false;
  return !isPinnedLast(order[j]!);
}

/** Đổi chỗ một bước; không đổi được thì trả đúng bản cũ (cùng tham chiếu). */
export function movePriority(order: readonly ProfileId[], id: ProfileId, dir: -1 | 1): ProfileId[] {
  if (!canMove(order, id, dir)) return order as ProfileId[];
  const out = [...order];
  const i = out.indexOf(id);
  [out[i], out[i + dir]] = [out[i + dir]!, out[i]!];
  return out;
}

// ---------------------------------------------------------------- Chính sách: nhãn dễ hiểu

export const DISPLAY_VALUES = ["full", "meeting-tools", "timer-only", "hidden", "edge-reveal", "hud-optional"] as const satisfies readonly DisplayPolicy[];
export const URGENT_VALUES = ["show", "name-only", "brief", "flag-only", "chip", "sound-chip", "alarm-only", "per-settings"] as const satisfies readonly UrgentPolicy[];
export const NORMAL_VALUES = ["show", "inbox-silent", "inbox"] as const satisfies readonly NormalPolicy[];
export const AFTERCARE_VALUES = ["none", "after-meeting", "after-focus", "after-presentation", "after-movie", "after-game", "morning", "on-return"] as const satisfies readonly Aftercare[];
export const PERMISSION_VALUES = ["auto-expand", "chip"] as const satisfies readonly PermissionPolicy[];
export const SOUND_VALUES = ["normal", "minimal", "off"] as const satisfies readonly ProfilePolicy["sound"][];

export type SelectField = "display" | "urgent" | "normal" | "aftercare" | "permission" | "sound";
export const POLICY_VALUES: Record<SelectField, readonly string[]> = {
  display: DISPLAY_VALUES, urgent: URGENT_VALUES, normal: NORMAL_VALUES, aftercare: AFTERCARE_VALUES, permission: PERMISSION_VALUES, sound: SOUND_VALUES,
};
export const SELECT_FIELDS: readonly SelectField[] = ["display", "urgent", "normal", "aftercare", "permission", "sound"];

export const policyFieldKey = (f: SelectField): ProfKey => `pf_${f}` as ProfKey;
export const policyValueKey = (f: SelectField, v: string): ProfKey => `pol_${f}_${v}` as ProfKey;
export function policyLabel(f: SelectField, v: string, t: Tp): string { return t(policyValueKey(f, v)); }
export function policyOptions(f: SelectField, t: Tp): Array<{ value: string; label: string }> {
  return POLICY_VALUES[f].map((value) => ({ value, label: policyLabel(f, value, t) }));
}

/** Đổi một trường chính sách, trả bản hồ sơ mới (không sửa bản cũ). Giá trị lạ → giữ nguyên. */
export function withPolicy(p: Profile, field: SelectField | "hidePrivate", value: string | boolean): Profile {
  if (field === "hidePrivate") return { ...p, policy: { ...p.policy, hidePrivate: value === true } };
  if (typeof value !== "string" || !POLICY_VALUES[field].includes(value)) return p;
  return { ...p, policy: { ...p.policy, [field]: value } };
}

// ---------------------------------------------------------------- Hồ sơ riêng: tạo và kiểm hợp lệ

/** Icon người dùng chọn được cho hồ sơ riêng: chỉ tên có trong bộ icon của renderer (icons.tsx). */
export const PROFILE_ICONS: readonly string[] = ["agent", "focus", "coffee", "timer", "bell", "mic", "camera", "play", "music", "moon", "battery", "shield", "sparkle", "tools", "calendar", "speaker", "live", "keyboard", "palette", "system"];

export type DraftError = "name_empty" | "name_long" | "name_dup" | "id_dup" | "exe_invalid";
export const draftErrorKey = (e: DraftError): ProfKey => `err_${e}` as ProfKey;

export interface ProfileDraft { id?: string; name: string; apps: readonly string[] | string }

/**
 * Kiểm hồ sơ riêng. `others` là các hồ sơ KHÁC (khi sửa thì bỏ chính nó ra). Trả danh sách lỗi (rỗng = hợp lệ) kèm tên exe hỏng.
 * Tên trùng so không phân biệt hoa thường và dấu cách thừa, với cả hồ sơ dựng sẵn.
 */
export function validateDraft(d: ProfileDraft, others: readonly Pick<Profile, "id" | "name">[]): { errors: DraftError[]; badApps: string[] } {
  const errors: DraftError[] = [];
  const name = d.name.trim().replace(/\s+/g, " ");
  if (!name) errors.push("name_empty");
  else if ([...name].length > MAX_NAME) errors.push("name_long");
  else if (others.some((o) => o.name.trim().replace(/\s+/g, " ").toLowerCase() === name.toLowerCase())) errors.push("name_dup");
  if (d.id && others.some((o) => o.id === d.id)) errors.push("id_dup");
  const badApps = typeof d.apps === "string" ? parseExeList(d.apps).bad : d.apps.filter((a) => !isValidExe(a));
  if (badApps.length > 0) errors.push("exe_invalid");
  return { errors, badApps };
}

/** Chuỗi lỗi hiển thị (mỗi lỗi một câu). */
export function draftErrorTexts(v: { errors: DraftError[]; badApps: string[] }, t: Tp): string[] {
  return v.errors.map((e) => t(draftErrorKey(e), e === "exe_invalid" ? { bad: v.badApps.join(", ") } : undefined));
}

export const CUSTOM_ID_RE = /^custom:[0-9a-f]{8}$/;
export function newCustomId(rand: () => number = Math.random): ProfileId {
  let hex = "";
  for (let i = 0; i < 8; i++) hex += Math.floor(rand() * 16).toString(16);
  return `custom:${hex}`;
}

/** Chính sách mặc định của hồ sơ riêng mới: hành xử như bình thường, người dùng chỉnh sau. */
export const NEW_PROFILE_POLICY: ProfilePolicy = { display: "full", urgent: "show", normal: "show", aftercare: "none", permission: "auto-expand", hidePrivate: false, sound: "normal" };

export function newCustomProfile(input: { name: string; icon?: string; apps?: readonly string[] }, id: ProfileId = newCustomId()): Profile {
  return {
    id, name: input.name.trim().replace(/\s+/g, " "), icon: input.icon && PROFILE_ICONS.includes(input.icon) ? input.icon : "agent",
    kind: "primary", builtin: false, enabled: true, rule: { apps: [...(input.apps ?? [])] }, policy: { ...NEW_PROFILE_POLICY }, enterMs: 0, exitMs: 0,
  };
}

export const isBuiltinId = (id: ProfileId): boolean => (BUILTIN_PRIMARY as readonly string[]).includes(id) || (BUILTIN_OVERLAYS as readonly string[]).includes(id);
/** Chỉ hồ sơ riêng xóa được; hồ sơ dựng sẵn chỉ khôi phục mặc định. */
export const canRemove = (p: Pick<Profile, "id" | "builtin">): boolean => !p.builtin && !isBuiltinId(p.id);

// ---------------------------------------------------------------- Giờ ngủ

export const minToHHMM = (m: number): string => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};
/** "23:30" → 1410; sai định dạng → null. */
export function hhmmToMin(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h > 23 || mi > 59 ? null : h * 60 + mi;
}
export function toggleDay(days: readonly number[], d: number): number[] {
  const set = new Set(days);
  if (set.has(d)) set.delete(d); else set.add(d);
  return [...set].filter((x) => x >= 0 && x <= 6).sort((a, b) => a - b);
}
export const ALL_DAYS: readonly number[] = [0, 1, 2, 3, 4, 5, 6];

// ---------------------------------------------------------------- Thẻ tóm tắt sau hồ sơ

const WHAT: Record<Aftercare, ProfKey> = {
  none: "ac_what_other", "after-meeting": "ac_what_meeting", "after-focus": "ac_what_focus", "after-presentation": "ac_what_presentation",
  "after-movie": "ac_what_movie", "after-game": "ac_what_game", morning: "ac_what_morning", "on-return": "ac_what_return",
};
/** Hồ sơ phim/game có thể có kind "after-movie"…; thiếu thì suy từ id hồ sơ. */
function whatKey(c: AftercareCard): ProfKey {
  if (c.kind !== "none") return WHAT[c.kind];
  const byProfile: Record<string, ProfKey> = { movie: "ac_what_movie", game: "ac_what_game", meeting: "ac_what_meeting", presenting: "ac_what_presentation", focus: "ac_what_focus", sleep: "ac_what_morning", away: "ac_what_return" };
  return byProfile[c.profile] ?? "ac_what_other";
}

/** "Trong 1 giờ 12 phút phim: 7 tin mới, 2 quan trọng". */
export function aftercareText(c: AftercareCard, t: Tp): string {
  const dur = formatDuration(c.to - c.from, t);
  const what = t(whatKey(c));
  const total = Math.max(0, Math.round(c.total));
  const important = Math.max(0, Math.min(total, Math.round(c.important)));
  if (total === 0) return t("ac_line_empty", { dur, what });
  return important === 0 ? t("ac_line_none", { dur, what, total }) : t("ac_line", { dur, what, total, important });
}

/** Thẻ hiển thị: chưa bỏ qua và có ít nhất một tin; mới nhất trước; tối đa `max`. */
export function visibleAftercare(cards: readonly AftercareCard[] | null | undefined, max = 3): AftercareCard[] {
  return (cards ?? []).filter((c) => !c.dismissed && c.total > 0).sort((a, b) => b.to - a.to).slice(0, max);
}

// ---------------------------------------------------------------- Danh sách "đã học"

export interface LearnedRow { key: string; line: string; profile: ProfileId; exe: string }
export const nameOf = (profiles: readonly Pick<Profile, "id" | "name">[], id: ProfileId, t: Tp): string => { const p = profiles.find((x) => x.id === id); return p ? profileName(p, t) : String(id); };

export function excludedRows(excluded: Record<string, string[]>, profiles: readonly Pick<Profile, "id" | "name">[], t: Tp): LearnedRow[] {
  const rows: LearnedRow[] = [];
  for (const [pid, exes] of Object.entries(excluded ?? {})) for (const exe of exes ?? []) {
    rows.push({ key: `${pid}|${exe}`, profile: pid as ProfileId, exe, line: t("s_excludedRow", { app: prettyApp(exe) || exe, profile: nameOf(profiles, pid as ProfileId, t) }) });
  }
  return rows;
}
export function withoutExcluded(excluded: Record<string, string[]>, pid: string, exe: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(excluded ?? {})) {
    const rest = k === pid ? v.filter((x) => x !== exe) : v;
    if (rest.length > 0) out[k] = rest;
  }
  return out;
}

export function correctionLine(c: { profile: ProfileId; exe: string; instead: ProfileId; count: number }, profiles: readonly Pick<Profile, "id" | "name">[], t: Tp): string {
  const vars = { from: nameOf(profiles, c.profile, t), to: nameOf(profiles, c.instead, t), n: c.count, app: prettyApp(c.exe) || c.exe };
  return c.exe ? t("s_correctionRow", vars) : t("s_correctionRowAny", vars);
}

// ---------------------------------------------------------------- Bàn phím

/** Mũi tên trong nhóm lựa chọn (radiogroup/menu): vòng tròn trong [0, n). n = 0 → -1. */
export function stepIndex(i: number, delta: number, n: number): number {
  if (n <= 0) return -1;
  return (((i + delta) % n) + n) % n;
}

/** Khung sửa có gì chưa lưu? `enabled` do công tắc ở đầu hàng lưu ngay nên không tính. */
export function isDraftDirty(draft: Profile, p: Profile, apps: string, custom: boolean): boolean {
  const norm = (x: Profile) => JSON.stringify({ ...x, enabled: true, rule: { ...x.rule, apps: [] } });
  return norm(draft) !== norm(p) || (custom && apps.trim() !== p.rule.apps.join(", "));
}

/** Đặt lại mọi hồ sơ dựng sẵn đã chỉnh + thứ tự ưu tiên; false nếu có bước nào không thành. */
export async function resetAllProfiles(actions: { reset(id: ProfileId): Promise<boolean>; setPriority(order: ProfileId[]): Promise<boolean> }, ids: readonly ProfileId[]): Promise<boolean> {
  let ok = true;
  for (const id of ids) ok = (await actions.reset(id)) && ok;
  return (await actions.setPriority([...DEFAULT_PRIORITY])) && ok;
}

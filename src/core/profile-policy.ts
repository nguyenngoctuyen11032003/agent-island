/**
 * Chính sách hồ sơ ngữ cảnh (M4, Prompt mục 8.3): hợp chính sách, dựng ProfileView, phân loại hoạt động.
 * Thuần: không Electron, không fs, không Date.now().
 */
import type { Activity } from "./activity";
import type {
  ActivityClass, BuiltinOverlayId, BuiltinPrimaryId, DisplayPolicy, NormalPolicy, Profile, ProfileId, ProfilePolicy, ProfileState, ProfileView,
} from "./profile-types";

// ---------------------------------------------------------------- Bảng chính sách 8.3 (nguồn tham chiếu cho test và hồ sơ dựng sẵn)

/** Chính sách trung tính: island hoạt động như trước khi có hồ sơ. */
export const NEUTRAL_POLICY: ProfilePolicy = {
  display: "full", urgent: "show", normal: "show", aftercare: "none", permission: "auto-expand", hidePrivate: false, sound: "normal",
};

/** Bảng 8.3 dạng dữ liệu. Hồ sơ dựng sẵn nên lấy từ đây để không lệch với trọng tài. */
export const POLICY_TABLE: Readonly<Record<BuiltinPrimaryId, ProfilePolicy>> = {
  normal: { ...NEUTRAL_POLICY },
  meeting: { display: "meeting-tools", urgent: "name-only", normal: "inbox-silent", aftercare: "after-meeting", permission: "auto-expand", hidePrivate: true, sound: "minimal" },
  focus: { display: "timer-only", urgent: "brief", normal: "inbox-silent", aftercare: "after-focus", permission: "auto-expand", hidePrivate: false, sound: "minimal" },
  presenting: { display: "hidden", urgent: "flag-only", normal: "inbox-silent", aftercare: "after-presentation", permission: "auto-expand", hidePrivate: true, sound: "minimal" },
  movie: { display: "edge-reveal", urgent: "chip", normal: "inbox-silent", aftercare: "after-movie", permission: "chip", hidePrivate: false, sound: "minimal" },
  game: { display: "hud-optional", urgent: "sound-chip", normal: "inbox-silent", aftercare: "after-game", permission: "chip", hidePrivate: false, sound: "minimal" },
  sleep: { display: "hidden", urgent: "alarm-only", normal: "inbox-silent", aftercare: "morning", permission: "auto-expand", hidePrivate: true, sound: "off" },
  away: { display: "hidden", urgent: "per-settings", normal: "inbox", aftercare: "on-return", permission: "auto-expand", hidePrivate: false, sound: "minimal" },
};

/** Lớp phủ dựng sẵn: chỉ siết thêm, các trường khác trung tính để không nới hồ sơ chính. */
export const OVERLAY_POLICY_TABLE: Readonly<Record<BuiltinOverlayId, ProfilePolicy>> = {
  "low-battery": { ...NEUTRAL_POLICY, sound: "minimal" },
  "private-share": { ...NEUTRAL_POLICY, hidePrivate: true },
};

// ---------------------------------------------------------------- Hợp chính sách

/** Thứ tự kín dần của display. */
export const DISPLAY_ORDER: readonly DisplayPolicy[] = ["full", "meeting-tools", "hud-optional", "timer-only", "edge-reveal", "hidden"];
export const NORMAL_ORDER: readonly NormalPolicy[] = ["show", "inbox-silent", "inbox"];
const SOUND_ORDER: ReadonlyArray<ProfilePolicy["sound"]> = ["normal", "minimal", "off"];

function strictest<T>(order: readonly T[], values: T[]): T {
  let best: T = values[0] as T;
  let bi = order.indexOf(best);
  for (const v of values) { const i = order.indexOf(v); if (i > bi) { best = v; bi = i; } }
  return best;
}

/**
 * Hợp hồ sơ chính với các lớp phủ. Lớp phủ chỉ SIẾT: hidePrivate OR; sound yên lặng hơn; display, normal kín hơn;
 * permission thành "chip" nếu bất kỳ bên nào đòi chip. urgent và aftercare lấy từ hồ sơ chính. Không đột biến đầu vào.
 */
export function mergePolicy(primary: ProfilePolicy, overlays: ProfilePolicy[]): ProfilePolicy {
  const all = [primary, ...overlays];
  return {
    display: strictest(DISPLAY_ORDER, all.map((p) => p.display)),
    urgent: primary.urgent,
    normal: strictest(NORMAL_ORDER, all.map((p) => p.normal)),
    aftercare: primary.aftercare,
    permission: all.some((p) => p.permission === "chip") ? "chip" : "auto-expand",
    hidePrivate: all.some((p) => p.hidePrivate),
    sound: strictest(SOUND_ORDER, all.map((p) => p.sound)),
  };
}

function policyOf(id: ProfileId, profiles: Profile[]): ProfilePolicy {
  const found = profiles.find((p) => p.id === id);
  if (found) return found.policy;
  if (id in POLICY_TABLE) return POLICY_TABLE[id as BuiltinPrimaryId];
  if (id in OVERLAY_POLICY_TABLE) return OVERLAY_POLICY_TABLE[id as BuiltinOverlayId];
  return NEUTRAL_POLICY;
}

/** Dựng phần dữ liệu mà arbitrate() cần từ trạng thái hồ sơ và danh sách hồ sơ (dựng sẵn đã vá + riêng). Hồ sơ lạ rơi về bảng 8.3 hoặc trung tính. */
export function viewOf(state: ProfileState, profiles: Profile[]): ProfileView {
  const policy = mergePolicy(policyOf(state.primary, profiles), state.overlays.map((o) => policyOf(o, profiles)));
  return { primary: state.primary, overlays: [...state.overlays], policy, overridden: state.override !== undefined };
}

// ---------------------------------------------------------------- Phân loại hoạt động

/** Module "công cụ họp" và "đồng hồ" được phép hiện trong display tương ứng dù tin thường bị chặn. */
export const MEETING_TOOL_MODULES: ReadonlySet<string> = new Set(["calls", "calendar", "controls"]);
export const TIMER_MODULES: ReadonlySet<string> = new Set(["pomodoro", "timer"]);

const AGENT_MODULES = new Set(["agents", "agent", "codex"]);
const CALL_MODULES = new Set(["calls", "phone"]);
const MESSAGE_MODULES = new Set(["inbox", "notifications", "messages"]);
const SYSTEM_MODULES = new Set(["system", "power", "battery"]);

function percentOf(data: unknown): number | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const p = (data as { percent?: unknown }).percent;
  return typeof p === "number" && Number.isFinite(p) ? p : undefined;
}

/**
 * Lớp của hoạt động cho chính sách "việc khẩn". Có `class` thì dùng; thiếu thì suy từ moduleId/key/priority/breakThrough:
 * báo thức → alarm; cuộc gọi đến → vip-call; tin breakThrough của hộp thư → vip-message; agent mức 4 → agent-permission;
 * pin dưới 5% hoặc mức 4 từ nguồn khác → system-critical; lịch sắp họp → meeting-soon; còn lại normal.
 */
export function classify(a: Activity): ActivityClass {
  if (a.class) return a.class;
  const m = a.moduleId.toLowerCase();
  const k = a.key.toLowerCase();
  if (m === "alarm" || m === "alarms") return "alarm";
  if ((m === "timer" || m === "clock") && /alarm|ring|fire|elapsed|due/.test(k)) return "alarm";
  if (AGENT_MODULES.has(m) && a.priority >= 4) return "agent-permission";
  if (CALL_MODULES.has(m) && a.priority >= 3 && k !== "incall") return "vip-call";
  if (MESSAGE_MODULES.has(m) && a.breakThrough === true) return "vip-message";
  if (SYSTEM_MODULES.has(m) && a.priority >= 3) {
    const pct = percentOf(a.data);
    if ((pct !== undefined && pct < 5) || /\bbatt|\bpin\b|\bpower/.test(k)) return "system-critical";
  }
  if (a.priority >= 4) return "system-critical";
  if (m === "calendar" && a.priority >= 3) return "meeting-soon";
  return "normal";
}

/** Việc không được bỏ rơi ở bất kỳ hồ sơ nào: mức 4, system-critical, agent-permission. */
export function isMustSee(a: Activity, cls: ActivityClass = classify(a)): boolean {
  return a.priority >= 4 || cls === "system-critical" || cls === "agent-permission";
}

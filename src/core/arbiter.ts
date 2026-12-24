import type { Activity, ArbiterInput, ArbiterResult } from "./activity";
import { NOTICE_MS } from "./activity";
import { classify, isMustSee, MEETING_TOOL_MODULES, NEUTRAL_POLICY, TIMER_MODULES } from "./profile-policy";
import type { ActivityClass, ActivityExplanation, ArbiterOverrides, ArbiterRule, HideReason, ProfileId, ProfilePolicy, ProfileView } from "./profile-types";

// ---------------------------------------------------------------- Kiểu mở rộng (M4)

/** Đầu vào cũ (không hồ sơ). */
export type ArbiterInputLegacy = ArbiterInput & {
  /** Module đã bật DND (vd pomodoro, cuộc gọi): hoạt động của chính nó vẫn hiện. */
  dndOwners?: string[];
};
/** Đầu vào M4: thêm hồ sơ ngữ cảnh (dữ liệu thuần) và ghi đè theo người/ứng dụng/nguồn. */
export type ArbiterInputM4 = ArbiterInputLegacy & {
  profile?: ProfileView;
  overrides?: ArbiterOverrides;
};
/** Giải thích kèm cờ hiển thị (cờ này cũng có ở các danh sách `chips`, `redact`, `brief` của kết quả). */
export interface ActivityExplanationM4 extends ActivityExplanation {
  /** Hiện nhưng phải ẩn nội dung (tên người/tiêu đề) theo hồ sơ. */
  redact: boolean;
  /** Hiện ngắn rồi thu, không bung giữ. */
  brief: boolean;
}
export interface ArbiterResultM4 extends ArbiterResult {
  /** Mọi hoạt động còn sống nhưng không hiện (profile/ghi đè/DND/mức 0), kèm lý do và việc có vào hộp thư không. */
  hidden: ActivityExplanationM4[];
  /** Giải thích cho MỌI hoạt động còn sống (hiện lẫn ẩn), sắp ổn định theo mức, thời gian, moduleId, key. */
  explanations: ActivityExplanationM4[];
  /** Key các hoạt động hiện dưới dạng chip nhỏ (không tự bung). */
  chips: string[];
  /** Key các hoạt động hiện nhưng cần che nội dung. */
  redact: string[];
  /** Key các hoạt động hiện ngắn (không giữ). */
  brief: string[];
  /** Có việc khẩn bị gộp thành cờ "có việc khẩn" không nội dung (hồ sơ flag-only). primary/secondary có thể là hoạt động tổng hợp `URGENT_FLAG_KEY`. */
  urgentFlag?: { count: number; keys: string[] };
}

export const URGENT_FLAG_KEY = "urgent-flag";
export const URGENT_FLAG_MODULE = "profile";

// ---------------------------------------------------------------- Trọng tài cũ (giữ nguyên hành vi từng chữ)

/** Người dùng đã nhấp xem thẻ chờ này (snapshot.ts gắn `data.seen`). */
const seenWait = (a: Activity): number => Number(!!(a.data as { seen?: boolean } | undefined)?.seen);

/**
 * Thứ tự theo thời điểm tạo: mới nhất trước (mọi nơi). NGOẠI LỆ (audit B4): các phiên agent đang CHỜ (mức 4) — phiên chờ LÂU nhất làm thẻ chính
 * và đứng yên, không nhảy sang phiên vừa có động tĩnh mới (khớp thứ tự bảng Agent, nơi chờ lâu nhất đứng đầu).
 * Phiên đã xem (AG-05) nhường thẻ cho phiên chưa xem, nếu không các phiên chờ sau không bao giờ hiện.
 */
const byCreated = (a: Activity, b: Activity): number =>
  a.priority >= 4 && b.priority >= 4 && a.moduleId === "agents" && b.moduleId === "agents" ? seenWait(a) - seenWait(b) || a.createdAt - b.createdAt : b.createdAt - a.createdAt;

function arbitrateLegacy({ activities, now, dnd, manual = false, noticeMs = NOTICE_MS, dndOwners = [] }: ArbiterInputLegacy): ArbiterResult {
  let live = activities.filter((a) => a.persistent || a.expiresAt === undefined || a.expiresAt > now);
  if (dnd) live = live.filter((a) => a.priority >= 4 || a.breakThrough === true || dndOwners.includes(a.moduleId));
  // Mức 0 (số liệu nền) chỉ hiện khi bung thủ công.
  const visible = live.filter((a) => manual || a.priority >= 1);
  const sorted = [...visible].sort((a, b) => b.priority - a.priority || byCreated(a, b));
  const primary = sorted[0];
  if (!primary) return { overflow: 0, mode: "none", queue: [] };

  // Hai chip phải khác module để không lặp (hai agent -> đã gộp bên module).
  const secondary = sorted.slice(1).find((a) => a.moduleId !== primary.moduleId);
  const shown = new Set([primary, secondary]);
  const queue = sorted.filter((a) => !shown.has(a));

  const urgent = primary.priority >= 4;
  const fresh = primary.priority === 2 && now - primary.createdAt < noticeMs;
  return { primary, secondary, overflow: queue.length, mode: urgent || fresh ? "notice" : "compact", queue };
}

// ---------------------------------------------------------------- Quyết định theo chính sách

interface Decision {
  show: boolean;
  chip: boolean;
  redact: boolean;
  brief: boolean;
  /** Gộp vào cờ "có việc khẩn" thay vì hiện. */
  flag: boolean;
  reason?: HideReason;
}
const hideBy = (reason: HideReason): Decision => ({ show: false, chip: false, redact: false, brief: false, flag: false, reason });
const showFull = (redact: boolean): Decision => ({ show: true, chip: false, redact, brief: false, flag: false, ...(redact ? { reason: "private-content" as HideReason } : {}) });
const showChip = (): Decision => ({ show: true, chip: true, redact: false, brief: false, flag: false, reason: "profile-chip-only" });

function urgentDecision(cls: ActivityClass, p: ProfilePolicy, allowed: boolean, must: boolean): Decision {
  let d: Decision;
  switch (p.urgent) {
    case "show": case "per-settings": d = showFull(p.hidePrivate); break;
    case "name-only": d = showFull(true); break;
    case "brief": d = { ...showFull(p.hidePrivate), brief: true }; break;
    case "chip": case "sound-chip": d = showChip(); break;
    case "flag-only": d = { ...hideBy("profile-hidden"), flag: true }; break;
    case "alarm-only": d = cls === "alarm" ? showFull(p.hidePrivate) : hideBy("profile-hidden"); break;
  }
  if (!d.show) {
    // allow cho qua hồ sơ yên lặng; việc không được bỏ rơi thì tối thiểu là chip.
    if (allowed) d = showFull(p.hidePrivate);
    else if (must && !d.flag) d = showChip();
  }
  return d;
}

function normalDecision(a: Activity, p: ProfilePolicy, allowed: boolean): Decision {
  if (allowed) return showFull(p.hidePrivate);
  const tool = (p.display === "meeting-tools" && MEETING_TOOL_MODULES.has(a.moduleId)) || (p.display === "timer-only" && TIMER_MODULES.has(a.moduleId));
  if (tool) return showFull(p.hidePrivate);
  if (p.display === "full" && p.normal === "show") return showFull(p.hidePrivate);
  if (p.normal === "inbox") return hideBy("profile-inbox");
  if (p.normal === "inbox-silent") return hideBy("profile-inbox-silent");
  return hideBy("profile-hidden");
}

function decide(a: Activity, cls: ActivityClass, p: ProfilePolicy, allowed: boolean): Decision {
  const must = isMustSee(a, cls);
  // Việc mức 4 lớp "normal" (hiếm) coi như system-critical: không bao giờ chỉ vào hộp thư.
  const eff: ActivityClass = cls === "normal" && must ? "system-critical" : cls;
  if (eff === "agent-permission") {
    // Luồng hook: yêu cầu duyệt quyền luôn còn nhìn thấy. allow không nới chip thành đầy đủ; deny không áp dụng.
    return p.permission === "chip" ? showChip() : showFull(p.hidePrivate);
  }
  if (eff === "normal") return normalDecision(a, p, allowed);
  return urgentDecision(eff, p, allowed, must);
}

// ---------------------------------------------------------------- Ghi đè theo người, ứng dụng, nguồn

function ruleMatches(r: ArbiterRule, a: Activity): boolean {
  const v = r.value.toLowerCase();
  if (r.kind === "source") return a.moduleId.toLowerCase() === v;
  if (r.kind === "app") return a.app !== undefined && a.app.toLowerCase() === v;
  return a.person !== undefined && a.person.toLowerCase() === v;
}
const anyMatch = (rules: ArbiterRule[] | undefined, a: Activity) => (rules ?? []).some((r) => ruleMatches(r, a));

// ---------------------------------------------------------------- Giải thích

const PROFILE_NAME_VI: Record<string, string> = {
  normal: "Bình thường", meeting: "Họp", focus: "Tập trung", presenting: "Trình chiếu", movie: "Xem phim", game: "Chơi game",
  sleep: "Ngủ", away: "Vắng mặt", "low-battery": "Pin yếu", "private-share": "Riêng tư khi chia sẻ",
};

/** Khóa i18n và tham số cho một giải thích (người tích hợp dịch; không có chuỗi cứng người dùng thấy). */
export function explanationI18n(e: Pick<ActivityExplanation, "reason" | "profile" | "toInbox" | "shown" | "asChip">): { key: string; params: { profile: ProfileId; inbox: boolean } } {
  const base = e.reason ? `arbiter.explain.${e.reason}` : "arbiter.explain.shown";
  return { key: base, params: { profile: e.profile, inbox: e.toInbox } };
}

/** Câu tiếng Việt mặc định (chỉ để gỡ lỗi). */
function debugText(e: { reason?: HideReason; profile: ProfileId; toInbox: boolean; shown: boolean }): string {
  const name = PROFILE_NAME_VI[e.profile] ?? e.profile;
  const tail = e.toInbox ? ", đã vào hộp thư" : "";
  switch (e.reason) {
    case "profile-hidden": return `Bị ẩn vì hồ sơ ${name}${tail}`;
    case "profile-inbox-silent": return `Bị ẩn vì hồ sơ ${name}, vào hộp thư im lặng`;
    case "profile-inbox": return `Bị ẩn vì hồ sơ ${name}${tail}`;
    case "profile-chip-only": return `Chỉ hiện chip nhỏ vì hồ sơ ${name}`;
    case "private-content": return `Hiện nhưng ẩn nội dung riêng tư vì hồ sơ ${name}`;
    case "dnd": return "Bị ẩn vì Không làm phiền";
    case "override-deny": return `Bị ẩn do quy tắc chặn${tail}`;
    case "expired": return "Đã hết hạn";
    case "low-priority": return "Bị ẩn vì mức ưu tiên nền";
    default: return "Đang hiện";
  }
}

/** Giải thích của một hoạt động trong kết quả. `moduleId` để phân biệt khi hai module trùng key. */
export function explain(result: Pick<ArbiterResultM4, "explanations">, activityKey: string, moduleId?: string): ActivityExplanationM4 | undefined {
  return result.explanations.find((e) => e.key === activityKey && (moduleId === undefined || e.moduleId === moduleId));
}

// ---------------------------------------------------------------- Trọng tài M4

const byOrder = (a: Activity, b: Activity) =>
  b.priority - a.priority || byCreated(a, b) || (a.moduleId < b.moduleId ? -1 : a.moduleId > b.moduleId ? 1 : 0) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

const PROFILE_TO_INBOX: ReadonlySet<HideReason> = new Set<HideReason>(["profile-hidden", "profile-inbox-silent", "profile-inbox", "override-deny"]);

/** Trọng tài có hồ sơ: luôn trả ArbiterResultM4. Không đột biến đầu vào. */
export function arbitrateM4(input: ArbiterInputM4): ArbiterResultM4 {
  const { activities, now, dnd, manual = false, noticeMs = NOTICE_MS, dndOwners = [], overrides } = input;
  const profile: ProfileView = input.profile ?? { primary: "normal", overlays: [], policy: NEUTRAL_POLICY, overridden: false };
  const policy = profile.policy;
  const pid = profile.primary;

  const live = activities.filter((a) => a.persistent || a.expiresAt === undefined || a.expiresAt > now).sort(byOrder);
  const explanations: ActivityExplanationM4[] = [];
  const shownActs: Activity[] = [];
  const flagged: Activity[] = [];
  const chips: string[] = [];
  const redact: string[] = [];
  const brief: string[] = [];
  const briefSet = new Set<Activity>();
  const chipSet = new Set<Activity>();

  const push = (a: Activity, shown: boolean, o: { reason?: HideReason; chip?: boolean; redact?: boolean; brief?: boolean; toInbox?: boolean }) => {
    const toInbox = o.toInbox ?? (o.reason !== undefined && PROFILE_TO_INBOX.has(o.reason) && !shown);
    const e: ActivityExplanationM4 = {
      key: a.key, moduleId: a.moduleId, shown, asChip: o.chip === true, ...(o.reason ? { reason: o.reason } : {}),
      profile: pid, toInbox, text: "", redact: o.redact === true, brief: o.brief === true,
    };
    e.text = debugText(e);
    explanations.push(e);
  };

  for (const a of live) {
    if (dnd && !(a.priority >= 4 || a.breakThrough === true || dndOwners.includes(a.moduleId))) { push(a, false, { reason: "dnd" }); continue; }
    if (!manual && a.priority < 1) { push(a, false, { reason: "low-priority" }); continue; }
    const cls = classify(a);
    const must = isMustSee(a, cls);
    // deny thắng allow; việc không được bỏ rơi thì deny không áp dụng.
    if (!must && anyMatch(overrides?.deny, a)) { push(a, false, { reason: "override-deny" }); continue; }
    const allowed = anyMatch(overrides?.allow, a);
    const d = decide(a, cls, policy, allowed);
    if (d.flag) { flagged.push(a); push(a, false, { reason: d.reason }); continue; }
    if (!d.show) { push(a, false, { reason: d.reason }); continue; }
    shownActs.push(a);
    if (d.chip) { chips.push(a.key); chipSet.add(a); }
    if (d.redact) redact.push(a.key);
    if (d.brief) { brief.push(a.key); briefSet.add(a); }
    push(a, true, { reason: d.reason, chip: d.chip, redact: d.redact, brief: d.brief });
  }

  // Hồ sơ flag-only: gộp việc khẩn thành một hoạt động tổng hợp không nội dung.
  let urgentFlag: ArbiterResultM4["urgentFlag"];
  const candidates = [...shownActs];
  if (flagged.length > 0) {
    const keys = flagged.map((a) => a.key).sort();
    urgentFlag = { count: flagged.length, keys };
    candidates.push({
      moduleId: URGENT_FLAG_MODULE, key: URGENT_FLAG_KEY, priority: 3, persistent: true,
      createdAt: Math.max(...flagged.map((a) => a.createdAt)),
      summary: { icon: "warn", text: "", tone: "warn" },
      data: { i18n: "profile.urgentFlag", count: flagged.length, keys },
    });
    redact.push(URGENT_FLAG_KEY);
  }

  const hidden = explanations.filter((e) => !e.shown);
  const base = { hidden, explanations, chips, redact, brief, ...(urgentFlag ? { urgentFlag } : {}) };
  const sorted = candidates.sort(byOrder);
  const primary = sorted[0];
  if (!primary) return { overflow: 0, mode: "none", queue: [], ...base };

  const secondary = sorted.slice(1).find((a) => a.moduleId !== primary.moduleId);
  const shown = new Set([primary, secondary]);
  const queue = sorted.filter((a) => !shown.has(a));

  const isChip = chipSet.has(primary);
  const isBrief = briefSet.has(primary);
  const isFlag = primary.key === URGENT_FLAG_KEY && primary.moduleId === URGENT_FLAG_MODULE;
  const fresh = now - primary.createdAt < noticeMs;
  // chip và cờ khẩn không tự bung; brief chỉ bung trong thời gian ngắn; còn lại như trọng tài cũ.
  const notice = isChip || isFlag ? false : isBrief ? fresh : primary.priority >= 4 || (primary.priority === 2 && fresh);
  return { primary, secondary, overflow: queue.length, mode: notice ? "notice" : "compact", queue, ...base };
}

// ---------------------------------------------------------------- Điểm vào chung

/** Có hồ sơ hoặc ghi đè → kết quả M4. */
export function arbitrate(input: ArbiterInputM4 & ({ profile: ProfileView } | { overrides: ArbiterOverrides })): ArbiterResultM4;
/** Không hồ sơ, không ghi đè → trọng tài cũ y nguyên, kết quả y hệt (không có trường M4). */
export function arbitrate(input: ArbiterInputLegacy & { profile?: undefined; overrides?: undefined }): ArbiterResult;
export function arbitrate(input: ArbiterInputM4): ArbiterResult | ArbiterResultM4;
export function arbitrate(input: ArbiterInputM4): ArbiterResult | ArbiterResultM4 {
  if (input.profile === undefined && input.overrides === undefined) return arbitrateLegacy(input);
  return arbitrateM4(input);
}

/** Thời điểm kế tiếp trạng thái cần được tính lại (hết hạn / hết bung ngắn). */
export function nextWake(activities: Activity[], now: number, noticeMs = NOTICE_MS): number | undefined {
  let t: number | undefined;
  const take = (x: number) => { if (x > now && (t === undefined || x < t)) t = x; };
  for (const a of activities) {
    if (a.expiresAt !== undefined) take(a.expiresAt);
    // Mức 2 bung ngắn; việc mức 3/4 cũng bung ngắn rồi thu khi hồ sơ cho phép chỉ "brief" (Tập trung): phải tính lại đúng lúc hết bung.
    if (a.priority >= 2) take(a.createdAt + noticeMs);
  }
  return t;
}

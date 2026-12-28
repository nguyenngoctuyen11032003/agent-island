/**
 * Quyết định hiển thị cho một item hộp thư (NOTES/inbox-design.md mục 3, 6.4 Prompt; NOTES/inbox-core.md).
 * Thuần và xác định: cùng (item, ctx, rules, seq) ⇒ cùng Decision. Không đọc đồng hồ, không ngẫu nhiên, không I/O.
 * Verdict KHÔNG bao giờ xóa item. Mọi kết quả có ≥ 1 lý do; lý do không chứa nội dung tin (chỉ mã, ruleId, số).
 */
import type { Priority } from "./activity";
import type { InboxExplain } from "./inbox-ipc";
import type {
  Decision, DecisionContext, DecisionReason, InboxKind, ReasonCode, Reliability, Sensitivity, SourceStatus, Verdict,
} from "./inbox-types";
import type { NormalizedItem } from "./inbox-normalize";
import { sourceLabel } from "./inbox-normalize";
import { dndReason, fold, vipMatch } from "./notif-rules";

/** Mọi ReasonCode (kiểm đủ lúc biên dịch bằng Record). */
const REASONS: Record<ReasonCode, true> = {
  vip: true, keyword: true, mention: true, "repeat-sender": true, "missed-call": true, call: true, "calendar-soon": true, "agent-permission": true,
  "noise-aumid": true, promo: true, "low-engagement": true, dnd: true, meeting: true, focus: true, fullscreen: true, "screen-share": true, locked: true,
  "profile:quiet": true, "muted-conversation": true, "muted-source": true, "muted-account": true, "muted-app": true, snoozed: true, "user-rule": true,
  "storm-throttle": true, "conversation-cooldown": true, grouped: true, "sensitive-redacted": true, "source-unreliable": true, "source-degraded": true,
  "default-show": true, "default-inbox-only": true,
};
export const REASON_CODES = Object.keys(REASONS) as ReasonCode[];

export interface DecideItem {
  id: string;
  sourceId: string;
  logicalSource: string;
  aumid?: string;
  accountId?: string;
  kind: InboxKind;
  conversationId?: string;
  senderKey?: string;
  senderName?: string;
  /** Bí danh/VIP đã giải ở tầng trên (vd cùng người trên nhiều nền tảng). */
  vip?: boolean;
  /** Đã redact; rỗng nếu nhạy cảm. Chỉ dùng để khớp từ khóa, không bao giờ vào lý do. */
  title: string;
  preview: string;
  sensitivity: Sensitivity;
  reliability?: Reliability;
  mentionsMe?: boolean;
  isCall?: boolean;
  hintPriority?: Priority;
  alreadyReadAtSource?: boolean;
  snoozedUntil?: number;
  receivedAt: number;
}

export function toDecideItem(n: NormalizedItem, extra: Partial<DecideItem> = {}): DecideItem {
  const d: DecideItem = {
    id: n.id, sourceId: n.sourceId, logicalSource: n.logicalSource, kind: n.kind, title: n.title, preview: n.preview, sensitivity: n.sensitivity,
    receivedAt: n.receivedAt, mentionsMe: n.mentionsMe, isCall: n.isCall, alreadyReadAtSource: n.alreadyReadAtSource,
  };
  if (n.aumid) d.aumid = n.aumid;
  if (n.conversation) d.conversationId = n.conversation.id;
  if (n.sender) { d.senderKey = n.sender.key; if (n.sender.name) d.senderName = n.sender.name; }
  if (n.hintPriority !== undefined) d.hintPriority = n.hintPriority;
  return { ...d, ...extra };
}

export interface MuteEntry { scope: "conversation" | "source" | "account" | "app" | "logical_source"; target: string; /** epoch ms; không có = vĩnh viễn */ until?: number }

/**
 * DecisionContext (inbox-types) + các đầu vào khác của quyết định. Lưu NGUYÊN đối tượng này vào decisions.ctx (JSON)
 * để chạy lại cho cùng kết quả (P9).
 */
export interface DecideContext extends DecisionContext {
  /** profileId hiện tại là hồ sơ yên lặng (phim, game, ngủ…). */
  quietProfile?: boolean;
  /** Số tin KHÁC từ cùng người gửi trong 2 phút trước (tầng trên đếm). */
  recentFromSender2m?: number;
  mutes?: MuteEntry[];
  sourceStatus?: SourceStatus;
  /** Tỉ lệ người dùng tương tác với nguồn logic này (0..1), học từ lịch sử. */
  engagement?: number;
}

export type RuleOrigin = "user" | "builtin" | "learned";
export interface RuleCondition {
  logicalSource?: string[]; sourceId?: string[]; aumid?: string[]; accountId?: string[]; senderKey?: string[]; conversationId?: string[];
  kind?: InboxKind[];
  /** Cụm từ (so sau fold) có trong tiêu đề/nội dung đã redact. */
  textAny?: string[];
}
export interface RuleAction { verdict?: "show" | "inbox-only" | "silent"; priority?: Priority; boost?: number }
export interface InboxRule { id: string; origin: RuleOrigin; enabled: boolean; position: number; cond: RuleCondition; action: RuleAction }

export interface DecideRules {
  rules: InboxRule[];
  vipNames: readonly string[];
  keywords: readonly string[];
  noisyAumids?: readonly string[];
  caps?: { perSourcePerMin: number; perConversationPerMin: number };
}
export const DEFAULT_CAPS = { perSourcePerMin: 6, perConversationPerMin: 3 } as const;

const BASE: Record<InboxKind, number> = { message: 40, mention: 50, email: 25, invite: 30, reminder: 40, agent: 40, system: 10, "missed-call": 70 };
const W = { vip: 40, keyword: 25, mention: 25, repeat: 20, missedCall: 20, call: 60, calendarSoon: 30, agentPermission: 50, noise: -30, promo: -30, lowEngagement: -15 } as const;
const PROMO = /(^|[^a-z0-9])(khuyen mai|giam gia|uu dai|voucher|flash sale|sale off|ma giam|freeship|promotion|discount|unsubscribe|limited offer|\d{1,2} ?% off)($|[^a-z0-9])/;
const ORIGIN_RANK: Record<RuleOrigin, number> = { user: 0, builtin: 1, learned: 2 };

/** Điểm → mức 0..4: <20, <35, <60, <85, còn lại. */
export function scoreToPriority(score: number): Priority {
  return score < 20 ? 0 : score < 35 ? 1 : score < 60 ? 2 : score < 85 ? 3 : 4;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasPhrase = (hay: string, needle: string) => needle.length >= 2 && new RegExp(`(^|[^a-z0-9])${esc(needle)}($|[^a-z0-9])`).test(hay);
const inList = (list: readonly string[] | undefined, v: string | undefined) => v !== undefined && !!list?.some((x) => fold(x) === fold(v));

function ruleMatches(r: InboxRule, it: DecideItem, text: string): boolean {
  const c = r.cond;
  const keys = Object.keys(c).filter((k) => (c as Record<string, unknown[] | undefined>)[k]?.length);
  if (keys.length === 0) return false; // luật không điều kiện không bao giờ khớp (an toàn)
  if (c.logicalSource?.length && !inList(c.logicalSource, it.logicalSource)) return false;
  if (c.sourceId?.length && !c.sourceId.includes(it.sourceId)) return false;
  if (c.aumid?.length && !inList(c.aumid, it.aumid)) return false;
  if (c.accountId?.length && !(it.accountId && c.accountId.includes(it.accountId))) return false;
  if (c.senderKey?.length && !(it.senderKey && c.senderKey.includes(it.senderKey))) return false;
  if (c.conversationId?.length && !(it.conversationId && c.conversationId.includes(it.conversationId))) return false;
  if (c.kind?.length && !c.kind.includes(it.kind)) return false;
  if (c.textAny?.length && !c.textAny.some((p) => hasPhrase(text, fold(p)))) return false;
  return true;
}

/**
 * Tắt tiếng lưu từ bản trước, khi Cốc Cốc / Firefox còn là "app:<tên>" và toast không AUMID dồn vào "windows-toast": vẫn áp đúng
 * cho những tin đó (không lan sang trình duyệt hay app khác).
 */
function legacyMute(target: string, it: DecideItem): boolean {
  if (target === fold("windows-toast")) return it.sourceId === "windows-toast" && it.aumid === undefined;
  if (it.logicalSource !== "browser") return false;
  if (target === fold("app:Cốc Cốc")) return /^browser($|\.)/i.test(it.aumid ?? "");
  return target === fold("app:Firefox") && /^(308046b0af4a39cb|e7cf176e110c211b)$/i.test(it.aumid ?? "");
}

function activeMute(it: DecideItem, ctx: DecideContext): ReasonCode | undefined {
  for (const m of ctx.mutes ?? []) {
    if (m.until !== undefined && m.until <= ctx.at) continue;
    const t = fold(m.target);
    if (m.scope === "conversation" && it.conversationId === m.target) return "muted-conversation";
    if (m.scope === "source" && it.sourceId === m.target) return "muted-source";
    if (m.scope === "logical_source" && (fold(it.logicalSource) === t || legacyMute(t, it))) return "muted-source";
    if (m.scope === "account" && it.accountId === m.target) return "muted-account";
    if (m.scope === "app" && it.aumid !== undefined && fold(it.aumid) === t) return "muted-app";
  }
  return undefined;
}

/**
 * Quyết định. Thứ tự: điểm (tín hiệu tăng/giảm + boost luật) → mức (luật priority ghi đè) → verdict:
 * luật user có verdict > mute > hoãn > đã đọc ở nguồn > luật builtin/learned có verdict > mặc định (mức ≥ 2 ⇒ show);
 * show rồi mới xét ngữ cảnh yên lặng (⇒ hold) và chống bão (⇒ inbox-only + grouped).
 */
export function decide(it: DecideItem, ctx: DecideContext, rules: DecideRules, seq = 1): Decision {
  const reasons: DecisionReason[] = [];
  const text = fold(`${it.title} ${it.preview}`);
  let score = BASE[it.kind];
  const add = (code: ReasonCode, weight?: number, extra: Partial<DecisionReason> = {}) => {
    reasons.push(weight === undefined ? { code, ...extra } : { code, weight, ...extra });
    if (weight !== undefined) score += weight;
  };

  // ---- tín hiệu
  const vip = it.vip === true || vipMatch(rules.vipNames, { app: sourceLabel(it.logicalSource), title: it.senderName ?? "" }) !== undefined;
  if (vip) add("vip", W.vip);
  const kwIdx = rules.keywords.findIndex((k) => hasPhrase(text, fold(k)));
  if (kwIdx >= 0) add("keyword", W.keyword, { params: { index: kwIdx } });
  if (it.mentionsMe) add("mention", W.mention);
  if ((ctx.recentFromSender2m ?? 0) >= 1) add("repeat-sender", W.repeat, { params: { count: ctx.recentFromSender2m ?? 0 } });
  if (it.kind === "missed-call") add("missed-call", W.missedCall);
  if (it.isCall) add("call", W.call);
  if ((it.kind === "invite" || it.kind === "reminder") && (it.hintPriority ?? 0) >= 3) add("calendar-soon", W.calendarSoon);
  if (it.kind === "agent" && (it.hintPriority ?? 0) >= 3) add("agent-permission", W.agentPermission);
  if (it.aumid !== undefined && inList(rules.noisyAumids, it.aumid)) add("noise-aumid", W.noise);
  if (PROMO.test(text)) add("promo", W.promo);
  if (ctx.engagement !== undefined && ctx.engagement < 0.1) add("low-engagement", W.lowEngagement);

  // ---- luật: user > builtin > learned; trong cùng nguồn gốc theo position rồi id
  const matched = rules.rules
    .filter((r) => r.enabled && ruleMatches(r, it, text))
    .sort((a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin] || a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const boostOrigin = matched.find((r) => typeof r.action.boost === "number")?.origin;
  for (const r of matched) {
    if (r.origin === boostOrigin && typeof r.action.boost === "number" && Number.isFinite(r.action.boost)) {
      add("user-rule", r.action.boost, { ruleId: r.id, params: { origin: r.origin } });
    }
  }
  const prioRule = matched.find((r) => r.action.priority !== undefined);
  const verdictRule = matched.find((r) => r.action.verdict !== undefined);
  let priority = scoreToPriority(score);
  // Tin của agent: "đã xong việc" chỉ là thông tin (tối đa mức 2) và "đang chờ bạn" tối đa mức 3; chỉ yêu cầu duyệt quyền (hint 4) mới được "Rất khẩn".
  // Tránh việc bonus "gửi lặp" cộng dồn khi agent báo xong liên tục làm cả loạt tin "xong việc" thành khẩn.
  if (it.kind === "agent") priority = Math.min(priority, ((it.hintPriority ?? 2) >= 4 ? 4 : (it.hintPriority ?? 2) === 3 ? 3 : 2)) as Priority;
  if (prioRule) {
    priority = prioRule.action.priority!;
    if (!reasons.some((x) => x.ruleId === prioRule.id)) add("user-rule", undefined, { ruleId: prioRule.id, params: { origin: prioRule.origin } });
  }
  const ruleReason = (r: InboxRule) => { if (!reasons.some((x) => x.ruleId === r.id)) add("user-rule", undefined, { ruleId: r.id, params: { origin: r.origin } }); };

  // ---- verdict gốc
  let verdict: Verdict;
  const mute = activeMute(it, ctx);
  if (verdictRule?.origin === "user") { verdict = verdictRule.action.verdict!; ruleReason(verdictRule); }
  else if (mute) { verdict = "silent"; add(mute); }
  else if (it.snoozedUntil !== undefined && it.snoozedUntil > ctx.at) { verdict = "inbox-only"; add("snoozed"); }
  else if (it.alreadyReadAtSource) { verdict = "inbox-only"; add("default-inbox-only"); }
  else if (verdictRule) { verdict = verdictRule.action.verdict!; ruleReason(verdictRule); }
  else verdict = priority >= 2 ? "show" : "inbox-only";

  // ---- ngữ cảnh yên lặng: chỉ giữ cái lẽ ra bung
  if (verdict === "show" && priority < 4) {
    const quiet: ReasonCode[] = [];
    if (ctx.dnd) quiet.push(dndReason(ctx.dndOwners));
    if (ctx.quietProfile) quiet.push("profile:quiet");
    if (ctx.fullscreen) quiet.push("fullscreen");
    const hard: ReasonCode[] = [];
    if (ctx.screenShare) hard.push("screen-share");
    if (ctx.locked) hard.push("locked");
    const blocking = vip ? hard : [...quiet, ...hard];
    if (blocking.length) { verdict = "hold"; for (const q of blocking) add(q); }
  }

  // ---- chống bão: trần show mỗi phút; phần còn lại gom (KHÔNG bỏ item)
  if (verdict === "show" && ctx.storm) {
    const caps = rules.caps ?? DEFAULT_CAPS;
    if (it.conversationId !== undefined && ctx.storm.conversationCount1m >= caps.perConversationPerMin) {
      verdict = "inbox-only"; add("conversation-cooldown", undefined, { params: { cap: caps.perConversationPerMin } }); add("grouped");
    } else if (priority < 4 && ctx.storm.sourceCount1m >= caps.perSourcePerMin) {
      verdict = "inbox-only"; add("storm-throttle", undefined, { params: { cap: caps.perSourcePerMin } }); add("grouped");
    }
  }

  // ---- thông tin thêm + mặc định
  if (it.sensitivity !== "none") add("sensitive-redacted");
  if (ctx.sourceStatus === "degraded" || ctx.sourceStatus === "failing") add("source-degraded");
  const decisive = reasons.some((r) => r.code !== "sensitive-redacted" && r.code !== "source-degraded");
  if (!decisive || reasons.length === 0) add(verdict === "show" ? "default-show" : "default-inbox-only");

  const d: Decision = { seq, at: ctx.at, verdict, priority, score, reasons, ctx };
  const surface = verdict === "show" ? (priority >= 3 ? "notice" : priority === 2 ? "compact" : "chip") : verdict === "inbox-only" ? "badge" : undefined;
  if (surface) d.surface = surface;
  return d;
}

/** "Vì sao tôi thấy điều này": bản mới nhất + chuỗi các bước. Không có nội dung tin (lý do chỉ là mã/ruleId/số). */
export function explain(id: string, decisions: readonly Decision[]): InboxExplain {
  const steps = [...decisions].sort((a, b) => a.seq - b.seq);
  const last = steps[steps.length - 1];
  if (!last) return { id, verdict: "pending", priority: 0, score: 0, reasons: [], steps: [] };
  return {
    id, verdict: last.verdict, priority: last.priority, score: last.score, reasons: last.reasons,
    steps: steps.map((s) => ({ at: s.at, verdict: s.verdict, reasons: s.reasons })),
  };
}

/** Đếm số lần đã "show" trong 60 s trượt theo nguồn và theo cuộc trò chuyện (đầu vào ctx.storm). Chỉ RAM. */
export class ShowWindow {
  private bySource = new Map<string, number[]>();
  private byConv = new Map<string, number[]>();
  constructor(private readonly windowMs = 60_000) {}

  record(sourceId: string, conversationId: string | undefined, at: number): void {
    push(this.bySource, sourceId, at, this.windowMs);
    if (conversationId !== undefined) push(this.byConv, `${sourceId}\0${conversationId}`, at, this.windowMs);
  }
  counts(sourceId: string, conversationId: string | undefined, at: number): { conversationCount1m: number; sourceCount1m: number } {
    const n = (a: number[] | undefined) => (a ?? []).filter((t) => t <= at && t > at - this.windowMs).length;
    return { conversationCount1m: conversationId === undefined ? 0 : n(this.byConv.get(`${sourceId}\0${conversationId}`)), sourceCount1m: n(this.bySource.get(sourceId)) };
  }
}
function push(m: Map<string, number[]>, k: string, at: number, windowMs: number) {
  const a = (m.get(k) ?? []).filter((t) => t > at - windowMs);
  a.push(at);
  m.set(k, a);
}

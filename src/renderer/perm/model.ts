// Mô hình thuần cho giao diện quy tắc/nhật ký (không React, không IPC): định dạng chữ, lọc, kiểm tra mục danh sách an toàn.
import {
  DANGER_CATEGORIES, DEFAULT_SAFE_COMMANDS, FOREVER_REMIND_DAYS, type AgentId, type DangerCategory, type DecisionBy, type DecisionResult, type PermRule, type RuleExpiry, type SafeListSettings,
} from "../../core/agent-types";
import { classifyDanger } from "../../core/danger";
import { isSimpleCommand, normalizeCommand, sensitiveHead } from "../../core/perm-rules";
import type { Lang } from "../i18n";
import type { PermKey, Tp } from "./i18n";

export const MAX_SAFE_ENTRIES = 100;
export const MAX_SAFE_ENTRY_CHARS = 60;
export { FOREVER_REMIND_DAYS };

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** "dưới 1 phút" / "35 phút" / "3 giờ" / "2 ngày" (làm tròn xuống, đơn vị lớn nhất). */
export function fmtDuration(ms: number, t: Tp): string {
  const v = Math.max(0, ms);
  if (v >= DAY) return t("dDay", { n: Math.floor(v / DAY) });
  if (v >= HOUR) return t("dHour", { n: Math.floor(v / HOUR) });
  if (v >= MIN) return t("dMin", { n: Math.floor(v / MIN) });
  return t("dLess");
}

const FILE_TOOL_NAMES = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit", "Read", "Grep", "Glob", "LS", "WebFetch", "WebSearch"]);

/** Mô tả ngắn của quy tắc (dùng cho tên truy cập của nút). */
export function describeRule(rule: PermRule, t: Tp): { scope: string; dir: string; agent: string } {
  const s = rule.scope;
  let scope: string;
  if (s.kind === "command") {
    const cmd = s.command ?? "";
    scope = s.match === "prefix" ? t("scopePrefix", { cmd }) : FILE_TOOL_NAMES.has(s.tool) ? t("scopeExactTarget", { cmd }) : t("scopeExact", { cmd });
  } else scope = t(s.kind === "tool-project" ? "scopeToolProject" : "scopeToolDir", { tool: s.tool });
  return { scope, dir: t("inDir", { dir: s.dir }), agent: rule.agent === "any" ? t("agentAny") : t("agentOnly", { agent: rule.agent }) };
}

/** Tên ngắn của quy tắc cho nút: "Bash — npm test". */
export function ruleName(rule: PermRule): string {
  const s = rule.scope;
  return s.kind === "command" ? `${s.tool}: ${s.command ?? ""}` : `${s.tool} (${s.kind === "tool-project" ? "project" : "dir"})`;
}

/** Hạn dùng: "Vĩnh viễn" / "Còn 35 phút" / "Đã hết hạn" / "Đến khi phiên này kết thúc". */
export function expiryText(rule: PermRule, now: number, t: Tp): string {
  switch (rule.expiry) {
    case "forever": return t("expForever");
    case "session": return t("expSession");
    default:
      return typeof rule.expiresAt === "number" && rule.expiresAt > now ? t("expLeft", { t: fmtDuration(rule.expiresAt - now, t) }) : t("expired");
  }
}

export function usesText(rule: PermRule, now: number, t: Tp): string {
  if (rule.uses <= 0) return t("usesNone");
  const base = t("usesN", { n: rule.uses });
  return typeof rule.lastUsedAt === "number" ? `${base}, ${t("lastUsed", { t: fmtDuration(now - rule.lastUsedAt, t) })}` : base;
}

/** Lựa chọn hạn cho một quy tắc ("Phiên này" chỉ khi quy tắc biết phiên của nó). */
export const expiryChoices = (rule: PermRule): RuleExpiry[] => (rule.sessionId ? ["session", "1h", "1d", "forever"] : ["1h", "1d", "forever"]);
export const expiryOptionKey = (e: RuleExpiry): PermKey => (e === "session" ? "optSession" : e === "1h" ? "opt1h" : e === "1d" ? "opt1d" : "optForever");

/** Quy tắc vĩnh viễn đã đến hạn nhắc xem lại. */
export const isDueForReview = (r: PermRule, now: number): boolean => r.expiry === "forever" && typeof r.remindAt === "number" && r.remindAt <= now;

/** Quy tắc cần xem lại trước, rồi mới nhất trước. Hết hạn (1h/1d) xuống cuối. */
export function sortRules(rules: readonly PermRule[], now: number): PermRule[] {
  const rank = (r: PermRule) => (isDueForReview(r, now) ? 0 : (r.expiry === "1h" || r.expiry === "1d") && !(typeof r.expiresAt === "number" && r.expiresAt > now) ? 2 : 1);
  return [...rules].sort((a, b) => rank(a) - rank(b) || b.createdAt - a.createdAt);
}

// ---- danh sách lệnh an toàn

export type SafeEntryResult = { ok: true; value: string } | { ok: false; error: PermKey };

/** Kiểm tra một mục người dùng muốn thêm vào danh sách tự duyệt. Không cho: rỗng/trùng/dài, toán tử shell, lệnh nguy hiểm, đầu lệnh nhạy cảm. */
export function validateSafeEntry(text: string, existing: readonly string[]): SafeEntryResult {
  const v = normalizeCommand(text);
  if (!v) return { ok: false, error: "safeErrEmpty" };
  if (v.length > MAX_SAFE_ENTRY_CHARS) return { ok: false, error: "safeErrLong" };
  if (!isSimpleCommand(v)) return { ok: false, error: "safeErrOps" };
  if (existing.some((e) => normalizeCommand(e).toLowerCase() === v.toLowerCase())) return { ok: false, error: "safeErrDup" };
  if (classifyDanger(v).dangerous) return { ok: false, error: "safeErrDanger" };
  if (sensitiveHead(v)) return { ok: false, error: "safeErrSensitive" };
  if (existing.length >= MAX_SAFE_ENTRIES) return { ok: false, error: "safeFull" };
  return { ok: true, value: v };
}

/** Danh sách hiệu lực người dùng thấy: của họ, hoặc mặc định khi trống. */
export const effectiveList = (s: SafeListSettings): { list: string[]; isDefault: boolean } =>
  s.commands.length > 0 ? { list: [...s.commands], isDefault: false } : { list: [...DEFAULT_SAFE_COMMANDS], isDefault: true };

/** Gộp giá trị thô (settings.features.agents.safeList) với mặc định; không ném với dữ liệu lạ. */
export function mergeSafeList(raw: unknown): SafeListSettings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const commands = Array.isArray(o.commands) ? o.commands.filter((x): x is string => typeof x === "string").map(normalizeCommand).filter(Boolean).slice(0, MAX_SAFE_ENTRIES) : [];
  return { enabled: o.enabled === true, commands };
}

export interface LogSettings { enabled: boolean; keepDays: number }
export function mergeLogSettings(raw: unknown): LogSettings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const k = typeof o.keepDays === "number" && Number.isFinite(o.keepDays) ? Math.min(365, Math.max(1, Math.round(o.keepDays))) : 30;
  return { enabled: o.enabled !== false, keepDays: k };
}

// ---- nhật ký

export const RESULT_KEY: Record<DecisionResult, PermKey> = {
  allow: "rAllow", deny: "rDeny", terminal: "rTerminal", closed: "rClosed", "auto-rule": "rAutoRule", "auto-safe": "rAutoSafe", expired: "rExpired", released: "rReleased",
};
export const BY_KEY: Record<DecisionBy, PermKey> = { island: "bIsland", phone: "bPhone", terminal: "bTerminal", rule: "bRule", "safe-list": "bSafe", system: "bSystem" };
export const DANGER_KEY: Record<DangerCategory, PermKey> = {
  "mass-delete": "dMassDelete", "force-push": "dForcePush", "pipe-to-shell": "dPipeToShell", "permission-change": "dPermissionChange", "write-outside": "dWriteOutside",
  "read-secret": "dReadSecret", "network-out": "dNetworkOut", "system-config": "dSystemConfig", obfuscated: "dObfuscated", "too-long": "dTooLong",
};
export const RESULTS = Object.keys(RESULT_KEY) as DecisionResult[];
export { DANGER_CATEGORIES };

export interface LogFilter { result: DecisionResult | "all"; agent: AgentId | "all" }
export const NO_FILTER: LogFilter = { result: "all", agent: "all" };

/** Nhóm CSS của kết quả (màu + chữ, không chỉ màu). */
export const resultTone = (r: DecisionResult): "ok" | "bad" | "auto" | "neutral" => (r === "allow" ? "ok" : r === "deny" ? "bad" : r === "auto-rule" || r === "auto-safe" ? "auto" : "neutral");

export function formatTime(ts: number, lang: Lang): string {
  try {
    return new Date(ts).toLocaleString(lang === "vi" ? "vi-VN" : "en-GB", { hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch { return String(ts); }
}

export const dangerList = (cats: readonly DangerCategory[], t: Tp): string => cats.map((c) => t(DANGER_KEY[c])).join(", ");

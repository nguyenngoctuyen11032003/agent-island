// Mô hình thuần của huy hiệu/bảng roster: từ AgentRoster → những gì cần vẽ và đọc lên. Không React, test được trực tiếp.
import { NEED_REASONS, buildRoster, type AgentRoster, type NeedReason, type RosterNeed, type UnitState } from "../../../core/agent-roster";
import type { Snapshot } from "../../../core/types";
import { BOARD_NEEDS, type AgentBoard, type BoardNeed } from "../../../core/agent-board";
import type { RosterIconName } from "./icons";
import type { Rt } from "./i18n";

export type ChipKey = "needs" | "running" | "preparing" | "failed" | "done" | "idle";
export interface BadgeChip {
  /** Khóa ổn định cho React (needs:permission, running…). */
  id: string;
  kind: ChipKey;
  icon: RosterIconName;
  count: number;
  reason?: NeedReason;
  /** Nhãn đọc được ("2 cần bạn: Xin quyền"). */
  label: string;
}
export interface BadgeModel {
  /** Chip theo thứ tự ưu tiên hiển thị: cần bạn (từng lý do) > đang chạy > chuẩn bị > thất bại > xong. Chip có số 0 không có mặt. */
  chips: BadgeChip[];
  attention: boolean;
  active: number;
  working: number;
  /** Câu đọc cho Narrator (aria-label của cả nhóm). */
  aria: string;
}

const REASON_ICON: Record<NeedReason, RosterIconName> = { permission: "permission", question: "question", plan: "plan", input: "input", error: "error" };
export const iconOfReason = (r: NeedReason): RosterIconName => REASON_ICON[r];
export const iconOfState = (s: UnitState): RosterIconName => (s === "needsYou" ? "input" : s === "idle" ? "silent" : s);

export function reasonText(reason: NeedReason, rt: Rt): string {
  return rt(`reason_${reason}` as const);
}

/** Viên thuốc hiện tối đa bấy nhiêu chip lý do; nhiều hơn thì gộp một chip để không tràn đè chip hộp thư. */
export const PILL_NEED_CHIPS = 3;
/** Gộp các chip "cần bạn" khi quá nhiều lý do: giữ hình của lý do ưu tiên nhất, số là tổng, nhãn đọc đủ từng lý do. */
export function mergeNeeds(chips: BadgeChip[]): BadgeChip[] {
  const needs = chips.filter((c) => c.kind === "needs");
  if (needs.length <= PILL_NEED_CHIPS) return chips;
  return [{ ...needs[0]!, id: "needs:all", count: needs.reduce((t, c) => t + c.count, 0), label: needs.map((c) => c.label).join(", ") }, ...chips.filter((c) => c.kind !== "needs")];
}

/** Con số hiển thị rút gọn: 100+ → "99+" để huy hiệu không vỡ khung. */
export const shownCount = (n: number): string => (n > 99 ? "99+" : String(n));

export function badgeModel(r: AgentRoster, rt: Rt): BadgeModel {
  const chips: BadgeChip[] = [];
  for (const reason of NEED_REASONS) {
    const n = r.needsByReason[reason];
    if (n > 0) chips.push({ id: `needs:${reason}`, kind: "needs", icon: REASON_ICON[reason], count: n, reason, label: `${rt("ariaNeeds", { n })}: ${reasonText(reason, rt)}` });
  }
  const add = (kind: Exclude<ChipKey, "needs" | "idle">, state: UnitState, key: "ariaRunning" | "ariaPreparing" | "ariaFailed" | "ariaDone") => {
    const n = r.totals[state];
    if (n > 0) chips.push({ id: kind, kind, icon: kind, count: n, label: rt(key, { n }) });
  };
  add("running", "running", "ariaRunning");
  add("preparing", "preparing", "ariaPreparing");
  add("failed", "failed", "ariaFailed");
  add("done", "done", "ariaDone");
  return { chips, attention: r.attention, active: r.active, working: r.working, aria: ariaOf(r, rt) };
}

export const BOARD_ICON: Record<BoardNeed, RosterIconName> = { permission: "permission", question: "question", plan: "plan", input: "input", error: "error", reply: "reply" };
const BOARD_REASON: Record<BoardNeed, NeedReason> = { permission: "permission", question: "question", plan: "plan", input: "input", error: "error", reply: "input" };

/**
 * Huy hiệu đếm theo PHIÊN chính (bảng agent): mỗi tab AI = 1, agent phụ không cộng thêm. "Xong" chỉ đếm phiên có kết quả CHƯA XEM.
 * Lượt xong mà AI hỏi lại ("reply") dùng hình bong bóng hỏi.
 */
export function badgeFromBoard(b: AgentBoard, rt: Rt): BadgeModel {
  const chips: BadgeChip[] = [];
  for (const n of BOARD_NEEDS) {
    const c = b.needsByReason[n];
    if (c > 0) chips.push({ id: `needs:${n}`, kind: "needs", icon: BOARD_ICON[n], count: c, reason: BOARD_REASON[n], label: `${rt("ariaNeeds", { n: c })}: ${n === "reply" ? rt("reason_reply") : reasonText(BOARD_REASON[n], rt)}` });
  }
  if (b.counts.running > 0) chips.push({ id: "running", kind: "running", icon: "running", count: b.counts.running, label: rt("ariaRunning", { n: b.counts.running }) });
  if (b.counts.unseen > 0) chips.push({ id: "done", kind: "done", icon: "done", count: b.counts.unseen, label: rt("ariaDone", { n: b.counts.unseen }) });
  const active = b.counts.needs + b.counts.running;
  const parts: string[] = [];
  if (b.counts.needs) parts.push(rt("ariaNeeds", { n: b.counts.needs }));
  if (b.counts.running) parts.push(rt("ariaRunning", { n: b.counts.running }));
  if (b.counts.unseen) parts.push(rt("ariaDone", { n: b.counts.unseen }));
  const aria = active === 0 && !b.counts.unseen ? rt("ariaNone") : `${rt("ariaSessions", { n: b.items.length })}: ${parts.join(", ")}`;
  return { chips, attention: b.counts.needs > 0, active, working: b.counts.running, aria };
}

/** "11 agent đang hoạt động, gồm 10 subagent: 2 cần bạn (1 Xin quyền, 1 Câu hỏi), 8 đang chạy, 1 đang chuẩn bị, 3 đã xong". */
export function ariaOf(r: AgentRoster, rt: Rt): string {
  const done = r.totals.done, failed = r.totals.failed;
  if (r.active === 0 && done === 0 && failed === 0) return rt("ariaNone");
  const head = r.active > 0 ? rt("ariaActive", { n: r.active }) + (r.subagentsActive ? `, ${rt("ariaSubs", { n: r.subagentsActive })}` : "") : "";
  const parts: string[] = [];
  if (r.totals.needsYou) parts.push(`${rt("ariaNeeds", { n: r.totals.needsYou })} (${NEED_REASONS.filter((k) => r.needsByReason[k] > 0).map((k) => `${r.needsByReason[k]} ${reasonText(k, rt)}`).join(", ")})`);
  if (r.totals.running) parts.push(rt("ariaRunning", { n: r.totals.running }));
  if (r.totals.preparing) parts.push(rt("ariaPreparing", { n: r.totals.preparing }));
  if (failed) parts.push(rt("ariaFailed", { n: failed }));
  if (done) parts.push(rt("ariaDone", { n: done }));
  return head ? `${head}: ${parts.join(", ")}` : parts.join(", ");
}

export interface Announcement { polite?: string; assertive?: string }

/**
 * Cái gì cần đọc to khi roster đổi: CÓ đơn vị MỚI cần bạn (khóa hoặc lý do mới) → assertive; còn số đổi thì polite.
 * `prev` undefined (lần đầu): không đọc gì (tránh ồn khi mở app), trừ khi ngay từ đầu đã có đơn vị cần bạn.
 */
export function announce(prev: AgentRoster | undefined, next: AgentRoster, rt: Rt): Announcement {
  const had = new Set((prev?.needs ?? []).map((n) => `${n.key}|${n.reason}`));
  const fresh: RosterNeed[] = next.needs.filter((n) => !had.has(`${n.key}|${n.reason}`));
  if (fresh.length > 0) {
    const assertive = fresh.length === 1
      ? rt("annNew", { name: fresh[0]!.name, reason: reasonText(fresh[0]!.reason, rt) })
      : rt("annNewMany", { n: fresh.length, detail: NEED_REASONS.map((k) => [k, fresh.filter((f) => f.reason === k).length] as const).filter(([, c]) => c > 0).map(([k, c]) => `${c} ${reasonText(k, rt)}`).join(", ") });
    return { assertive };
  }
  if (!prev) return {};
  if (prev.needs.length > 0 && next.needs.length === 0) return { polite: rt("annClear") };
  const same = prev.active === next.active && prev.totals.needsYou === next.totals.needsYou && prev.totals.done === next.totals.done && prev.totals.failed === next.totals.failed;
  return same ? {} : { polite: rt("annSummary", { n: next.active, needs: next.totals.needsYou }) };
}

// ---------------------------------------------------------------- lấy roster từ snapshot

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Kiểm cấu trúc tối thiểu của roster do main gửi (không tin mù); sai → null. */
export function sanitizeRoster(x: unknown): AgentRoster | null {
  const o = x as Partial<AgentRoster> | null;
  if (!o || typeof o !== "object" || !o.totals || typeof o.totals !== "object" || !Array.isArray(o.sessions) || !Array.isArray(o.needs)) return null;
  for (const k of ["needsYou", "running", "preparing", "failed", "done", "silent", "idle"] as const) if (!num((o.totals as Record<string, unknown>)[k])) return null;
  if (!num(o.active) || !num(o.working) || !num(o.subagentsActive) || !num(o.now) || typeof o.attention !== "boolean" || !o.needsByReason || typeof o.needsByReason !== "object") return null;
  return o as AgentRoster;
}

/** Roster của snapshot: ưu tiên `data.roster` do main dựng; thiếu/hỏng thì tự dựng từ phiên + yêu cầu quyền (hàm lõi thuần). */
export function pickRoster(s: Pick<Snapshot, "sessions" | "permissions" | "now" | "data"> | undefined): AgentRoster {
  if (!s) return buildRoster([], [], 0);
  return sanitizeRoster((s.data as Record<string, unknown> | undefined)?.roster) ?? buildRoster(s.sessions.filter((x) => !x.hidden), s.permissions, s.now);
}

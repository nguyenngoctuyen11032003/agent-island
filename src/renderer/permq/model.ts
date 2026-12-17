// Mô hình thuần (không React, không window) của hàng đợi yêu cầu quyền: điều kiện duyệt hàng loạt, đếm ngược, chọn thẻ, phím, reducer trạng thái giao diện.
import type { AlwaysChoice, DangerCategory, RuleExpiry, RuleScopeKind } from "../../core/agent-types";
import type { PermissionView } from "../../core/types";
import type { PqKey } from "./i18n";

/** `expiresAt` sẽ nằm trong PermissionView (xem NOTES/agents-queue.md); tới lúc đó dùng kiểu mở rộng cục bộ. */
export type QueuedPerm = PermissionView & { expiresAt?: number };

/** Dưới ngưỡng này thẻ báo "sắp hết giờ". */
export const SOON_MS = 60_000;

export const PERM_BATCH_MIN = 2;

/** Kết quả trả lời một yêu cầu: false = không còn (đã trả lời ở nơi khác/hết hạn). `void` coi như đã gửi. */
export type DecideResult = boolean | void;
export interface DecideOpts { picked?: Array<number[] | string>; always?: boolean; alwaysChoice?: AlwaysChoice }
export type OnDecide = (id: number, decision: "allow" | "deny" | "terminal", opts?: DecideOpts) => Promise<DecideResult> | DecideResult;
export interface BatchResult { done: number[]; skipped: number[] }
export type OnDecideBatch = (ids: number[], decision: "allow" | "deny") => Promise<BatchResult> | BatchResult;

// ---------------------------------------------------------------- điều kiện

/** Giống `batchAllowable` của PermissionBroker (main): không nguy hiểm, không bị cắt, không câu hỏi, không phải kế hoạch. Broker vẫn kiểm lại. */
export const batchAllowable = (p: PermissionView): boolean => !p.danger && !p.truncated && !p.questions && p.tool !== "ExitPlanMode" && p.tool !== "AskUserQuestion";
/** Từ chối hàng loạt: mọi yêu cầu không có câu hỏi. */
export const batchDeniable = (p: PermissionView): boolean => !p.questions && p.tool !== "AskUserQuestion";

export const eligibleFor = (perms: QueuedPerm[], mode: "allow" | "deny"): QueuedPerm[] => perms.filter(mode === "allow" ? batchAllowable : batchDeniable);

/** "Duyệt tất cả" chỉ hiện khi có ít nhất 2 yêu cầu đủ điều kiện. */
export const showBatch = (perms: QueuedPerm[], mode: "allow" | "deny"): boolean => eligibleFor(perms, mode).length >= PERM_BATCH_MIN;

/** Cũ nhất trước (đến trước-trước); ổn định theo id. */
export const sortQueue = (perms: QueuedPerm[]): QueuedPerm[] => [...perms].sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);

// ---------------------------------------------------------------- thời gian

export const remainingMs = (p: QueuedPerm, now: number): number | undefined => (p.expiresAt === undefined ? undefined : Math.max(0, p.expiresAt - now));
/** Hook đóng sớm hơn `expiresAt` một khoảng bằng EXPIRY_SLACK_MS của main (đồng hồ hook chạy trước island): từ mốc đó coi là hết hạn. */
export const EXPIRY_SLACK_MS = 5_000;
export const isPermExpired = (p: QueuedPerm, now: number): boolean => p.expiresAt !== undefined && now >= p.expiresAt - EXPIRY_SLACK_MS;
export type ExpiryState = "unknown" | "ok" | "soon" | "expired";
export function expiryState(p: QueuedPerm, now: number): ExpiryState {
  const r = remainingMs(p, now);
  return r === undefined ? "unknown" : r <= 0 ? "expired" : r < SOON_MS ? "soon" : "ok";
}
/** m:ss (giờ: h:mm:ss nếu ≥ 1 giờ). */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}
export const waited = (p: QueuedPerm, now: number): string => clock(Math.max(0, now - p.createdAt));

// ---------------------------------------------------------------- nhóm nguy hiểm

const CAT_KEY: Record<DangerCategory, PqKey> = {
  "mass-delete": "cat_massDelete", "force-push": "cat_forcePush", "pipe-to-shell": "cat_pipeToShell", "permission-change": "cat_permissionChange",
  "write-outside": "cat_writeOutside", "read-secret": "cat_readSecret", "network-out": "cat_networkOut", "system-config": "cat_systemConfig",
  "obfuscated": "cat_obfuscated", "too-long": "cat_tooLong",
};
export const categoryKey = (c: string): PqKey | undefined => (CAT_KEY as Record<string, PqKey | undefined>)[c];
export const ALL_CATEGORY_KEYS: PqKey[] = Object.values(CAT_KEY);

/** Nhóm cần giải thích (bỏ nhóm lạ do bản cũ/mới hơn, bỏ trùng). */
export function dangerCategories(p: PermissionView): DangerCategory[] {
  const out: DangerCategory[] = [];
  for (const c of p.dangerInfo?.categories ?? []) if (categoryKey(c) && !out.includes(c)) out.push(c);
  return out;
}

// ---------------------------------------------------------------- "Luôn cho phép"

export const SCOPE_KINDS: readonly RuleScopeKind[] = ["command", "tool-project", "tool-dir"];
export const EXPIRIES: readonly RuleExpiry[] = ["session", "1h", "1d", "forever"];
export const SCOPE_KEY: Record<RuleScopeKind, PqKey> = { command: "scopeCommand", "tool-project": "scopeToolProject", "tool-dir": "scopeToolDir" };
export const EXPIRY_KEY: Record<RuleExpiry, PqKey> = { session: "expSession", "1h": "exp1h", "1d": "exp1d", forever: "expForever" };
export const DEFAULT_ALWAYS: AlwaysChoice = { scope: "command", expiry: "1h" };

/** Nút "Luôn cho phép": chỉ khi agent đề xuất, không nguy hiểm, thấy đủ lệnh, không phải câu hỏi. */
export const canAlways = (p: PermissionView): boolean => !!p.always && !p.danger && !p.truncated && !p.questions;
/** Phạm vi rộng hơn đúng lệnh: cảnh báo trước khi tạo. */
export const isBroad = (c: AlwaysChoice): boolean => c.scope !== "command" || c.expiry === "forever";

export function normalizeChoice(v: Partial<AlwaysChoice> | undefined): AlwaysChoice {
  return {
    scope: SCOPE_KINDS.includes(v?.scope as RuleScopeKind) ? (v!.scope as RuleScopeKind) : DEFAULT_ALWAYS.scope,
    expiry: EXPIRIES.includes(v?.expiry as RuleExpiry) ? (v!.expiry as RuleExpiry) : DEFAULT_ALWAYS.expiry,
  };
}

// ---------------------------------------------------------------- phím

export type NavKey = "prev" | "next" | "first" | "last";
export function navKey(key: string): NavKey | null {
  switch (key) {
    case "ArrowLeft": case "ArrowUp": case "PageUp": return "prev";
    case "ArrowRight": case "ArrowDown": case "PageDown": return "next";
    case "Home": return "first";
    case "End": return "last";
    default: return null;
  }
}
/** Phím điều hướng chỉ có nghĩa khi không đang gõ vào ô nhập/chọn. */
export const isTyping = (tag: string | undefined): boolean => !!tag && /^(INPUT|TEXTAREA|SELECT)$/i.test(tag);

/** Phần của KeyboardEvent mà bộ xử lý dùng (để test không cần DOM). */
export interface KeyLike { key: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; target?: unknown; preventDefault(): void }

// ---------------------------------------------------------------- trạng thái giao diện (reducer)

export type BatchMode = "allow" | "deny";
export type Notice = { kind: "batch"; done: number; skipped: number } | { kind: "batchFail" } | { kind: "gone" } | { kind: "fail" };
export interface QueueUi {
  /** Yêu cầu đang xem; null = đầu hàng đợi (cũ nhất). */
  selectedId: number | null;
  /** Hộp xác nhận hàng loạt: danh sách id ĐÓNG BĂNG lúc mở (người dùng thấy đúng thứ họ duyệt). */
  dialog: { mode: BatchMode; ids: number[] } | null;
  busy: boolean;
  notice: Notice | null;
}
export const initialUi: QueueUi = { selectedId: null, dialog: null, busy: false, notice: null };

export type UiAction =
  | { type: "select"; id: number }
  | { type: "nav"; to: NavKey; perms: QueuedPerm[] }
  | { type: "openDialog"; mode: BatchMode; perms: QueuedPerm[] }
  | { type: "closeDialog" }
  | { type: "batchStart" }
  | { type: "batchDone"; result: BatchResult | null }
  | { type: "notice"; notice: Notice | null }
  | { type: "sync"; perms: QueuedPerm[] };

/** Chỉ số thẻ đang xem; thẻ đã biến mất thì về thẻ gần vị trí cũ nhất (không nhảy về đầu một cách bất ngờ). */
export function currentIndex(perms: QueuedPerm[], ui: QueueUi): number {
  if (perms.length === 0) return -1;
  if (ui.selectedId === null) return 0;
  const i = perms.findIndex((p) => p.id === ui.selectedId);
  return i >= 0 ? i : 0;
}

export function reduceUi(ui: QueueUi, a: UiAction): QueueUi {
  switch (a.type) {
    case "select": return { ...ui, selectedId: a.id, notice: null };
    case "nav": {
      const n = a.perms.length;
      if (n === 0) return ui;
      const i = currentIndex(a.perms, ui);
      const j = a.to === "first" ? 0 : a.to === "last" ? n - 1 : a.to === "prev" ? Math.max(0, i - 1) : Math.min(n - 1, i + 1);
      return { ...ui, selectedId: a.perms[j]!.id, notice: null };
    }
    case "openDialog": {
      const ids = eligibleFor(a.perms, a.mode).map((p) => p.id);
      return ids.length >= PERM_BATCH_MIN ? { ...ui, dialog: { mode: a.mode, ids }, notice: null } : ui;
    }
    case "closeDialog": return ui.busy ? ui : { ...ui, dialog: null };
    case "batchStart": return { ...ui, busy: true };
    case "batchDone": return { ...ui, busy: false, dialog: null, notice: a.result ? { kind: "batch", done: a.result.done.length, skipped: a.result.skipped.length } : { kind: "batchFail" } };
    case "notice": return { ...ui, notice: a.notice };
    case "sync": {
      // Thẻ đang xem biến mất (đã trả lời ở nơi khác/hết hạn): về đầu hàng đợi, tức yêu cầu cũ nhất, không để nó bị chôn.
      const alive = new Set(a.perms.map((p) => p.id));
      const selectedId = ui.selectedId !== null && !alive.has(ui.selectedId) ? null : ui.selectedId;
      let dialog = ui.dialog;
      if (dialog && !ui.busy) {
        const ids = dialog.ids.filter((id) => alive.has(id));
        // Hộp xác nhận chỉ giữ yêu cầu còn sống; còn dưới 2 thì đóng (không còn là "hàng loạt").
        dialog = ids.length >= PERM_BATCH_MIN ? (ids.length === dialog.ids.length ? dialog : { ...dialog, ids }) : null;
      }
      return selectedId === ui.selectedId && dialog === ui.dialog ? ui : { ...ui, selectedId, dialog };
    }
  }
}

/** Chạy duyệt hàng loạt đã xác nhận. Không bao giờ ném lỗi ra giao diện. */
export async function runBatch(ui: QueueUi, onDecideBatch: OnDecideBatch, dispatch: (a: UiAction) => void): Promise<void> {
  if (!ui.dialog || ui.busy) return;
  const { mode, ids } = ui.dialog;
  dispatch({ type: "batchStart" });
  try {
    const r = await onDecideBatch(ids, mode);
    dispatch({ type: "batchDone", result: r && Array.isArray(r.done) && Array.isArray(r.skipped) ? r : null });
  } catch {
    dispatch({ type: "batchDone", result: null });
  }
}

/** Phím trên hàng đợi: mũi tên chuyển yêu cầu. Không bắt phím khi đang mở hộp xác nhận, có phím bổ trợ, hoặc đang gõ vào ô nhập. Trả true nếu đã xử lý. */
export function onQueueKey(e: KeyLike, queue: QueuedPerm[], ui: QueueUi, dispatch: (a: UiAction) => void): boolean {
  if (ui.dialog || e.altKey || e.ctrlKey || e.metaKey || isTyping((e.target as { tagName?: string } | null | undefined)?.tagName)) return false;
  const k = navKey(e.key);
  if (!k) return false;
  e.preventDefault();
  dispatch({ type: "nav", to: k, perms: queue });
  return true;
}

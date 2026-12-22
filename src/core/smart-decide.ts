/**
 * Island thông minh — quyết định chế độ island theo ngữ cảnh (thuần, không import electron, không đồng hồ ẩn).
 * decideSmart(input, prev, now) trả { state, memory, wakeAt }: `memory` là bộ nhớ trễ/chống nhấp nháy (đưa lại làm `prev` lần sau),
 * `wakeAt` là lúc cần gọi lại (chỉ khi đang chờ một chuyển trạng thái; null = không cần hẹn giờ).
 *
 * Ưu tiên lý do: ghi đè ứng dụng "ẩn/orb" > ẩn hẳn khi chụp (captureAction = "hide") > game > trợ lý bỏ ghim.
 * Trễ: VÀO orb/ẩn nhanh (trợ lý/chụp/ghi đè: ngay; game: 0,3 s vì hồ sơ Game đã tự lọc 3 s), RA chậm
 * (game 3 s, trợ lý 2,5 s, ẩn khi chụp 1,5 s) để rê qua cửa sổ khác/ngắt quãng ngắn không làm island nhấp nháy.
 * Người dùng ghim island hoặc bấm Orb (expand) thì bung NGAY, và các quy tắc tự động tạm nghỉ EXPAND_GRACE_MS.
 */
import type { SmartAssistantState, SmartMode, SmartReason, SmartState } from "./smart-types";
import { overrideFor, type SmartSettings } from "./smart-settings";

export const ENTER_DELAY_MS: Record<SmartReason, number> = { none: 0, game: 300, capture: 0, "assistant-unpinned": 0, fullscreen: 0, user: 0 };
export const EXIT_DELAY_MS: Record<SmartReason, number> = { none: 0, game: 3000, capture: 1500, "assistant-unpinned": 2500, fullscreen: 1500, user: 0 };
/** Sau khi người dùng bấm Orb/ghim, các quy tắc tự động nghỉ chừng này (trừ ghi đè ứng dụng và ẩn khi chụp). */
export const EXPAND_GRACE_MS = 10_000;
/** Giữ bảo vệ chụp thêm chừng này sau bằng chứng cuối (tránh bật/tắt liên tục giữa hai lần chụp). */
export const CAPTURE_HOLD_MS = 1500;

export interface SmartInput {
  settings: SmartSettings;
  /** Tên tiến trình tiền cảnh (chữ thường, không .exe); "" nếu không biết. */
  fgExe: string;
  /** Hồ sơ Game đang hoạt động (core/profile-engine + ent-game đã phát hiện sẵn). */
  game: boolean;
  /** Island đang ghim (cứng hoặc mềm). */
  pinned: boolean;
  assistant: SmartAssistantState;
  /** Hội thoại giọng nói Live đang mở (kể cả lúc nghỉ giữa hai lượt, khi `assistant` là "idle"). */
  assistantLive?: boolean;
  /** Một ứng dụng toàn màn hình đang che màn hình có island (quy tắc "tránh toàn màn hình" bật). Có trợ lý đang chạy thì island → Orb, KHÔNG ẩn hẳn. */
  fullscreen?: boolean;
  /** Có bằng chứng đang chụp/quay ngay lúc này (tiến trình, cửa sổ tiền cảnh, phím còn hiệu lực). */
  captureNow: boolean;
  /** Mức âm 0..1 và mức khẩn 0..4: chỉ chuyển tiếp vào SmartState. */
  level?: number;
  attention?: number;
}

export interface SmartMemory {
  mode: SmartMode;
  reason: SmartReason;
  since: number;
  /** Chuyển trạng thái đang chờ đủ độ trễ. */
  cand?: { mode: SmartMode; reason: SmartReason; since: number };
  /** Lúc cuối cùng còn bằng chứng chụp/quay (null = chưa từng). */
  captureAt: number | null;
  /** Quy tắc tự động nghỉ tới lúc này (sau khi bung). */
  graceUntil: number;
}

export interface SmartDecision { state: SmartState; memory: SmartMemory; wakeAt: number | null }

const RANK: Record<SmartMode, number> = { normal: 0, orb: 1, hidden: 2 };

export const initialSmartMemory = (now: number): SmartMemory => ({ mode: "normal", reason: "none", since: now, captureAt: null, graceUntil: 0 });

const clamp01 = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
const attn = (n: unknown): 0 | 1 | 2 | 3 | 4 => (typeof n === "number" && Number.isFinite(n) ? (Math.min(4, Math.max(0, Math.round(n))) as 0 | 1 | 2 | 3 | 4) : 0);

/** Người dùng bấm Orb (hoặc ghim): bung ngay và nghỉ quy tắc tự động một lúc. */
export function expandSmart(prev: SmartMemory | undefined, now: number): SmartMemory {
  const m = prev ?? initialSmartMemory(now);
  const keepHidden = m.mode === "hidden" && m.reason === "capture"; // đang che vì chụp thì không bung theo
  return { ...m, mode: keepHidden ? m.mode : "normal", reason: keepHidden ? m.reason : "none", since: now, cand: undefined, graceUntil: now + EXPAND_GRACE_MS };
}

interface Want { mode: SmartMode; reason: SmartReason }

function want(i: SmartInput, protectedNow: boolean, grace: boolean): Want {
  const s = i.settings;
  if (!s.enabled) return { mode: "normal", reason: "none" };
  const ov = i.fgExe ? overrideFor(s.overrides, i.fgExe) : null;
  if (protectedNow && s.captureAction === "hide") return { mode: "hidden", reason: "capture" };
  if (ov === "hidden") return { mode: "hidden", reason: "user" };
  if (ov === "orb") return { mode: "orb", reason: "user" };
  const active = i.assistant !== "idle" || i.assistantLive === true;
  // Toàn màn hình + trợ lý đang chạy: island không thể ở lại trên ứng dụng toàn màn hình (kể cả ghim), cũng không được ẩn mất (Live sẽ im lặng): Orb nghe/nói tiếp.
  // Việc mức 4 (agent xin quyền/hỏi, họp khẩn…) cũng không được bị che bởi "ẩn khi toàn màn hình": thu về Orb (có gợn mức khẩn), bấm Orb để mở (B1).
  const urgent = attn(i.attention) >= 4;
  if (i.fullscreen && ((active && ov !== "normal") || urgent)) return { mode: "orb", reason: "fullscreen" };
  if (ov === "normal" || grace || i.pinned) return { mode: "normal", reason: "none" };
  if (s.orbOnGame && i.game) return { mode: "orb", reason: "game" };
  if (s.orbOnAssistantUnpinned && active) return { mode: "orb", reason: "assistant-unpinned" };
  return { mode: "normal", reason: "none" };
}

export function decideSmart(input: SmartInput, prev: SmartMemory | undefined, now: number): SmartDecision {
  const m0 = prev ?? initialSmartMemory(now);
  const s = input.settings;
  const captureOn = s.enabled && s.hideOnCapture;
  let captureAt = m0.captureAt;
  if (captureOn && input.captureNow) captureAt = now;
  const protectedNow = captureOn && captureAt !== null && (input.captureNow || now - captureAt < CAPTURE_HOLD_MS);
  const grace = now < m0.graceUntil;
  const w = want(input, protectedNow, grace);

  let { mode, reason, since } = m0;
  let cand = m0.cand;
  let wakeAt: number | null = null;

  if (w.mode === mode) {
    cand = undefined;
    if (w.reason !== reason) { reason = w.reason; }
  } else {
    const reduce = RANK[w.mode] > RANK[mode];
    // Ghim/bung là hành động chủ ý của người dùng: bung ngay, không chờ.
    const delay = reduce ? ENTER_DELAY_MS[w.reason] : input.pinned || grace ? 0 : EXIT_DELAY_MS[reason];
    if (!cand || cand.mode !== w.mode || cand.reason !== w.reason) cand = { mode: w.mode, reason: w.reason, since: now };
    if (now - cand.since >= delay) { mode = w.mode; reason = w.reason; since = now; cand = undefined; }
    else wakeAt = cand.since + delay;
  }

  if (captureOn && captureAt !== null && !input.captureNow && protectedNow) {
    const t = captureAt + CAPTURE_HOLD_MS;
    wakeAt = wakeAt === null ? t : Math.min(wakeAt, t);
  }

  // Hết ân hạn sau khi bung: phải tính lại (quy tắc tự động có thể áp lại), nên luôn hẹn giờ tới đó.
  if (grace) wakeAt = wakeAt === null ? m0.graceUntil : Math.min(wakeAt, m0.graceUntil);

  const state: SmartState = {
    mode, reason, captureProtected: protectedNow,
    assistant: input.assistant, level: clamp01(input.level), attention: attn(input.attention),
  };
  const memory: SmartMemory = { mode, reason, since, captureAt, graceUntil: m0.graceUntil, ...(cand ? { cand } : {}) };
  return { state, memory, wakeAt };
}

/** Hai trạng thái giống nhau về mặt quan sát được (để không phát lại sự kiện thừa). `level` bị bỏ qua nếu sai lệch nhỏ. */
/**
 * Cửa sổ island làm gì khi bật/tắt "ẩn khi toàn màn hình" (thuần; index.ts chỉ thực thi):
 *  - đang toàn màn hình: Orb luôn hiện; Live đang mở thì hiện (ẩn ⇒ Live im); việc khẩn mức 4 thì hiện (thu gọn) trừ khi smart đang GIỮ ẩn vì chụp/ghi đè ứng dụng; còn lại ẩn;
 *  - hết toàn màn hình: hiện lại, trừ khi smart đang giữ ẩn ("leave" = không đụng).
 */
export function fullscreenWindowAction(i: { fsActive: boolean; held: SmartMode; assistantLive: boolean; urgent: boolean }): "show" | "hide" | "leave" {
  if (i.fsActive) {
    if (i.held === "orb" || i.assistantLive) return "show";
    return i.urgent && i.held !== "hidden" ? "show" : "hide";
  }
  return i.held === "hidden" ? "leave" : "show";
}

export function sameSmartState(a: SmartState, b: SmartState): boolean {
  return a.mode === b.mode && a.reason === b.reason && a.captureProtected === b.captureProtected && a.assistant === b.assistant
    && a.attention === b.attention && Math.abs(a.level - b.level) < 0.02;
}

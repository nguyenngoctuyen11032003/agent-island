/**
 * Lõi thuần: CHẾ ĐỘ AN TOÀN sau khi lần chạy trước kết thúc bất thường (Gói 12, Prompt 16.1).
 * Không import electron/fs; đồng hồ truyền vào. Việc đọc/ghi dấu vết nằm ở src/main/startup/.
 *
 * Dấu vết (RunState): mỗi lần mở app ghi một bản ghi "đang chạy" (clean=false). Thoát êm (before-quit / session-end / exit) thì đổi
 * thành clean=true. Cờ còn sót nghĩa là lần trước chết đột ngột (crash, bị giết, mất điện). Sau `healthyMs` sống yên thì bản ghi
 * được đánh dấu healthy=true (đã qua giai đoạn khởi động).
 *
 * Quyết định (decideStartMode), theo thứ tự:
 *  1. Chưa có dấu vết, hoặc lần trước thoát êm → bình thường.
 *  2. Lần trước thoát bất thường nhưng là PHIÊN BẢN KHÁC (trình cài/cập nhật giết bản cũ) → bình thường, không tính là sự cố.
 *  3. Lần trước chết ngay sau khi app vừa tự bật lại module (`trial` chưa xong) → an toàn lại ngay.
 *  4. `loopCount` lần chết SỚM liên tiếp (sống < healthyMs), hoặc `lateLoopCount` lần chết bất kỳ, trong `loopWindowMs` → an toàn (crash-loop).
 *  5. `strict` → an toàn ngay khi còn cờ sót.
 *  6. Còn lại → bình thường, chỉ ghi nhận. App không phân biệt được "tự crash" với "bị giết" (Task Manager, trình cài, script), nên MỘT cờ sót
 *     không đủ để tắt tính năng của người dùng: dữ liệu thật 12/2026 có hơn 40 lần vào/kẹt chế độ an toàn mà không có crash nào.
 *
 * Chế độ an toàn TỰ KẾT THÚC (src/main/startup/auto-restore.ts): hết `restoreInMs` (tính từ lúc vào chế độ an toàn, cộng dồn qua các lần mở app) thì bật lại mọi module và theo dõi (`trial`). Chết trong lúc
 * theo dõi → an toàn lại, lần thử sau chờ lâu hơn. Người dùng vẫn thoát được ngay bằng một nút.
 * Chế độ an toàn không xóa cài đặt: danh sách module đã tắt nằm trong `safe.restore` để bật lại đúng như cũ.
 */

export interface RunRecord {
  runId: string;
  version: string;
  pid: number;
  startedAt: number;
  /** Đã sống ≥ healthyMs. */
  healthy: boolean;
  /** Thoát êm. */
  clean: boolean;
  endedAt?: number;
}

export type SafeReason = "unclean-early" | "unclean-strict" | "crash-loop";

export interface SafeInfo {
  since: number;
  reason: SafeReason;
  /** Module đang bị tạm tắt vì chế độ an toàn. Rỗng = hết chế độ an toàn. */
  disabled: string[];
  /** Giá trị gốc (true/false/vắng) của từng module trong `disabled` để bật lại đúng như cũ. */
  restore: Record<string, boolean>;
  /** Số lần tự bật lại đã thất bại trong đợt này (vắng = 0): quyết định thời gian chờ trước lần thử kế. */
  tries?: number;
}

/** App vừa tự bật lại module sau chế độ an toàn. `done` = đã sống khỏe sau khi bật lại. */
export interface SafeTrial { at: number; tries: number; disabled: string[]; restore: Record<string, boolean>; done?: boolean }

export interface RunState {
  v: 1;
  current?: RunRecord;
  /** Mốc (startedAt của lần chạy chết) các lần thoát bất thường gần đây, tối đa MAX_CRASHES. */
  crashes: number[];
  /** Tập con của `crashes`: các lần chết SỚM liên tiếp (một lần chạy khỏe thì xóa). */
  early?: number[];
  safe?: SafeInfo;
  trial?: SafeTrial;
}

export interface SafePolicy {
  /** Sống ít nhất chừng này thì coi là đã khởi động xong ("khỏe"). */
  healthyMs: number;
  /** Số lần chết SỚM liên tiếp trong loopWindowMs để coi là crash-loop. */
  loopCount: number;
  /** Số lần thoát bất thường bất kỳ (kể cả sau khi đã khỏe) trong loopWindowMs để coi là crash-loop. */
  lateLoopCount: number;
  loopWindowMs: number;
  /** true = mọi cờ "đang chạy" còn sót đều vào chế độ an toàn. */
  strict: boolean;
}

export const DEFAULT_SAFE_POLICY: SafePolicy = { healthyMs: 90_000, loopCount: 3, lateLoopCount: 5, loopWindowMs: 30 * 60_000, strict: false };
export const MAX_CRASHES = 20;

/** Module giữ nguyên ở chế độ an toàn: lõi sản phẩm (hook agent) và cập nhật (để người dùng nhận được bản sửa lỗi). */
export const SAFE_KEEP: readonly string[] = ["agents", "updater"];

export type StartVerdict =
  | { mode: "normal"; reason: "first-run" | "clean-exit" | "updated" | "unclean-late" | "unclean-once" | "other-instance"; crashes: number }
  | { mode: "safe"; reason: SafeReason; crashes: number };

export const emptyState = (): RunState => ({ v: 1, crashes: [] });

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown, fb = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fb);

/** Chuẩn hóa dữ liệu đọc từ file (hỏng/lạ → mặc định). Không ném. */
export function sanitizeRunState(raw: unknown): RunState {
  if (!isObj(raw)) return emptyState();
  const out = emptyState();
  const c = raw.current;
  if (isObj(c) && typeof c.runId === "string" && typeof c.version === "string") {
    out.current = {
      runId: c.runId.slice(0, 64), version: c.version.slice(0, 40), pid: Math.trunc(num(c.pid)), startedAt: num(c.startedAt),
      healthy: c.healthy === true, clean: c.clean === true, ...(typeof c.endedAt === "number" && Number.isFinite(c.endedAt) ? { endedAt: c.endedAt } : {}),
    };
  }
  if (Array.isArray(raw.crashes)) out.crashes = raw.crashes.filter((t): t is number => typeof t === "number" && Number.isFinite(t)).slice(-MAX_CRASHES);
  const s = raw.safe;
  if (isObj(s) && Array.isArray(s.disabled) && isObj(s.restore)) {
    const disabled = s.disabled.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 64).slice(0, 100);
    const restore: Record<string, boolean> = {};
    for (const id of disabled) restore[id] = (s.restore as Record<string, unknown>)[id] !== false;
    const reason: SafeReason = s.reason === "unclean-strict" || s.reason === "crash-loop" ? s.reason : "unclean-early";
    const tries = Math.max(0, Math.trunc(num(s.tries)));
    if (disabled.length > 0) out.safe = { since: num(s.since), reason, disabled, restore, ...(tries ? { tries } : {}) };
  }
  if (Array.isArray(raw.early)) out.early = raw.early.filter((t): t is number => typeof t === "number" && Number.isFinite(t)).slice(-MAX_CRASHES);
  const t = raw.trial;
  if (isObj(t) && Array.isArray(t.disabled) && isObj(t.restore)) {
    const disabled = t.disabled.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 64).slice(0, 100);
    out.trial = { at: num(t.at), tries: Math.max(0, Math.trunc(num(t.tries))), disabled, restore: Object.fromEntries(disabled.map((id) => [id, (t.restore as Record<string, unknown>)[id] !== false])), ...(t.done === true ? { done: true } : {}) };
  }
  return out;
}

/** Số lần thoát bất thường nằm trong cửa sổ tính đến `now`. */
export function crashesInWindow(crashes: readonly number[], now: number, windowMs: number): number {
  return crashes.filter((t) => now - t <= windowMs && t <= now).length;
}

/** Các lần chết sớm liên tiếp, tính cả lần chạy trước. */
function earlyDeaths(state: RunState): number[] {
  const prev = state.current, early = state.early ?? [];
  return !prev || prev.clean || prev.healthy || early.includes(prev.startedAt) ? early : [...early, prev.startedAt];
}

/**
 * Quyết định chế độ cho lần mở này từ dấu vết. THUẦN: không sửa `state`. Lần thoát bất thường của bản ghi trước được tính vào `crashes`
 * (chống đếm đôi nếu cùng mốc đã có sẵn).
 */
export function decideStartMode(state: RunState, now: number, version: string, policy: SafePolicy = DEFAULT_SAFE_POLICY): StartVerdict {
  const prev = state.current;
  if (!prev) return { mode: "normal", reason: "first-run", crashes: crashesInWindow(state.crashes, now, policy.loopWindowMs) };
  if (prev.clean) return { mode: "normal", reason: "clean-exit", crashes: crashesInWindow(state.crashes, now, policy.loopWindowMs) };
  if (prev.version !== version) return { mode: "normal", reason: "updated", crashes: crashesInWindow(state.crashes, now, policy.loopWindowMs) };
  const all = state.crashes.includes(prev.startedAt) ? state.crashes : [...state.crashes, prev.startedAt];
  const n = crashesInWindow(all, now, policy.loopWindowMs);
  if (!prev.healthy && state.trial && !state.trial.done) return { mode: "safe", reason: "crash-loop", crashes: n };
  if (n >= policy.lateLoopCount || crashesInWindow(earlyDeaths(state), now, policy.loopWindowMs) >= policy.loopCount) return { mode: "safe", reason: "crash-loop", crashes: n };
  if (policy.strict) return { mode: "safe", reason: "unclean-strict", crashes: n };
  if (!prev.healthy) return { mode: "normal", reason: "unclean-once", crashes: n };
  return { mode: "normal", reason: "unclean-late", crashes: n };
}

/** Bản ghi mới khi bắt đầu một lần chạy. */
export function newRun(runId: string, version: string, pid: number, now: number): RunRecord {
  return { runId, version, pid, startedAt: now, healthy: false, clean: false };
}

/**
 * Trạng thái sau khi bắt đầu lần chạy mới: ghi nhận thoát bất thường của bản ghi trước (nếu có và không phải "updated"), cắt lịch sử cũ,
 * thay bản ghi hiện tại. `safe` do người gọi quyết định (giữ nguyên chế độ an toàn đang bền, hoặc đặt mới).
 */
export function beginRun(state: RunState, run: RunRecord, verdict: StartVerdict, policy: SafePolicy = DEFAULT_SAFE_POLICY): RunState {
  const prev = state.current;
  let crashes = state.crashes.filter((t) => run.startedAt - t <= policy.loopWindowMs);
  const crashed = !!prev && !prev.clean && prev.version === run.version;
  if (crashed && prev && !crashes.includes(prev.startedAt)) crashes = [...crashes, prev.startedAt];
  // Lần trước thoát êm hoặc lần này đã sống khỏe: không còn dấu hiệu lặp → xóa lịch sử để không dồn sang lần sau.
  if (verdict.mode === "normal" && verdict.reason === "clean-exit") crashes = [];
  const { early: _e, ...rest } = state;
  const early = crashed ? earlyDeaths(state).filter((t) => run.startedAt - t <= policy.loopWindowMs).slice(-MAX_CRASHES) : [];
  return { ...rest, v: 1, current: run, crashes: crashes.slice(-MAX_CRASHES), ...(early.length ? { early } : {}) };
}

export function markHealthy(state: RunState, runId: string): RunState {
  if (!state.current || state.current.runId !== runId || state.current.healthy) return state;
  const { early: _e, ...rest } = state;
  return { ...rest, current: { ...state.current, healthy: true }, ...(state.trial ? { trial: { ...state.trial, done: true } } : {}) };
}

/** Thời gian chạy ổn ở chế độ an toàn trước khi tự bật lại module: lần đầu = healthyMs, mỗi lần thất bại chờ lâu hơn, tối đa 6 giờ (không bao giờ bỏ hẳn). */
export const restoreDelayMs = (tries: number, policy: SafePolicy = DEFAULT_SAFE_POLICY): number => [policy.healthyMs, 10 * 60_000, 3_600_000][tries] ?? 6 * 3_600_000;

/**
 * Còn phải chờ bao lâu ở lần mở này. Đếm từ lúc VÀO chế độ an toàn (`since`), không đếm lại từ đầu mỗi lần mở app: người chỉ mở app vài giờ mỗi
 * buổi sẽ không bao giờ đủ 1–6 giờ liên tục và mất tính năng nhiều ngày. Quá hạn rồi vẫn phải chạy ổn `healthyMs` trong lần mở này.
 */
export const restoreInMs = (safe: Pick<SafeInfo, "since" | "tries">, now: number, policy: SafePolicy = DEFAULT_SAFE_POLICY): number =>
  Math.max(policy.healthyMs, restoreDelayMs(safe.tries ?? 0, policy) - Math.max(0, now - safe.since));

/**
 * Chế độ an toàn còn bền từ lần mở trước. Bản app khác = có thể đã sửa nguyên nhân → thử lại từ mức chờ ngắn nhất;
 * mốc nằm ở tương lai (đồng hồ máy bị chỉnh lùi) → tính lại từ bây giờ.
 */
export function carrySafe(safe: SafeInfo, updated: boolean, now: number): SafeInfo {
  const { tries, ...rest } = safe;
  return { ...rest, since: Math.min(safe.since, now), ...(tries && !updated ? { tries } : {}) };
}

/** Vào lại chế độ an toàn trong vòng một ngày sau lần tự bật lại = lần thử đó thất bại: cộng dồn để chờ lâu hơn. */
export const nextTries = (state: RunState, now: number): number => (state.trial && now - state.trial.at <= 24 * 3_600_000 ? state.trial.tries + 1 : 0);

/** Bắt đầu thử bật lại: bỏ `safe`, coi lần chạy hiện tại là CHƯA khỏe để cái chết ngay sau đó bị tính cho các module vừa bật. */
export function beginTrial(state: RunState, runId: string, now: number): RunState {
  if (!state.safe || state.current?.runId !== runId) return state;
  const { safe, ...rest } = state;
  return { ...rest, current: { ...state.current, healthy: false }, trial: { at: now, tries: safe.tries ?? 0, disabled: safe.disabled, restore: safe.restore } };
}

/** Thoát êm: bản ghi hiện tại chỉ đổi nếu đúng lần chạy này (runId) để một tiến trình khác không xóa dấu vết của mình. */
export function markClean(state: RunState, runId: string, now: number): RunState {
  if (!state.current || state.current.runId !== runId || state.current.clean) return state;
  return { ...state, current: { ...state.current, clean: true, endedAt: now } };
}

// ----------------------------------------------------------------------------------------------------------------- module

/**
 * Kế hoạch tắt module: mọi module đang bật (hoặc vắng = bật) mà không thuộc `keep` bị tắt. `restore` ghi lại `true` cho chúng.
 * Module vốn đã tắt thì giữ nguyên (không nằm trong danh sách và không bị bật lại khi thoát chế độ an toàn).
 */
export function planSafeModules(modules: Readonly<Record<string, boolean>>, allIds: readonly string[], keep: readonly string[] = SAFE_KEEP): { next: Record<string, boolean>; disabled: string[] } {
  const next: Record<string, boolean> = { ...modules };
  const disabled: string[] = [];
  const ids = [...new Set([...Object.keys(modules), ...allIds])].sort();
  for (const id of ids) {
    if (keep.includes(id)) continue;
    if (modules[id] === false) continue;
    next[id] = false;
    disabled.push(id);
  }
  return { next, disabled };
}

/** Giữ chế độ an toàn đang bền khi mở lại app: tắt lại đúng các module còn trong `safe.disabled` (kể cả module mới đăng ký thì KHÔNG tắt thêm). */
export function reapplySafe(modules: Readonly<Record<string, boolean>>, safe: SafeInfo): Record<string, boolean> {
  const next = { ...modules };
  for (const id of safe.disabled) next[id] = false;
  return next;
}

/** Cài đặt đổi trong lúc ở chế độ an toàn: module nào người dùng đã tự bật lại thì bỏ khỏi danh sách; hết danh sách = thoát chế độ an toàn. */
export function syncSafeWithModules(safe: SafeInfo, modules: Readonly<Record<string, boolean>>): SafeInfo | undefined {
  const disabled = safe.disabled.filter((id) => modules[id] === false);
  if (disabled.length === 0) return undefined;
  if (disabled.length === safe.disabled.length) return safe;
  const restore: Record<string, boolean> = {};
  for (const id of disabled) restore[id] = safe.restore[id] !== false;
  return { ...safe, disabled, restore };
}

/** Bật lại MỘT module (người dùng chọn): trả cài đặt module mới và chế độ an toàn mới (undefined = đã hết). Không phải module bị tắt → không đổi. */
export function enableOne(safe: SafeInfo, modules: Readonly<Record<string, boolean>>, id: string): { modules: Record<string, boolean>; safe: SafeInfo | undefined } {
  if (!safe.disabled.includes(id)) return { modules: { ...modules }, safe };
  const next = { ...modules, [id]: safe.restore[id] !== false };
  return { modules: next, safe: syncSafeWithModules(safe, next) };
}

/** Thoát chế độ an toàn: bật lại mọi module trong danh sách về giá trị gốc. */
export function exitSafe(safe: Pick<SafeInfo, "disabled" | "restore">, modules: Readonly<Record<string, boolean>>): Record<string, boolean> {
  const next = { ...modules };
  for (const id of safe.disabled) next[id] = safe.restore[id] !== false;
  return next;
}

// ----------------------------------------------------------------------------------------------------------------- chữ

export const SAFE_REASON_TEXT: Record<SafeReason, { vi: string; en: string }> = {
  "unclean-early": { vi: "lần chạy trước kết thúc đột ngột ngay lúc khởi động", en: "the previous run ended abruptly right at startup" },
  "unclean-strict": { vi: "lần chạy trước kết thúc đột ngột", en: "the previous run ended abruptly" },
  "crash-loop": { vi: "Agent Island kết thúc đột ngột nhiều lần liên tiếp", en: "Agent Island ended abruptly several times in a row" },
};

const MODULE_LABELS: Record<string, { vi: string; en: string }> = {
  agents: { vi: "Agent", en: "Agents" }, media: { vi: "Nhạc/Media", en: "Media" }, calls: { vi: "Cuộc gọi", en: "Calls" }, system: { vi: "Hệ thống", en: "System" },
  pomodoro: { vi: "Tập trung", en: "Focus" }, notes: { vi: "Ghi chú", en: "Notes" }, clipboard: { vi: "Clipboard", en: "Clipboard" }, assistant: { vi: "Trợ lý", en: "Assistant" },
  calendar: { vi: "Lịch", en: "Calendar" }, controls: { vi: "Điều khiển", en: "Controls" }, peeks: { vi: "Xem nhanh", en: "Peeks" }, notifications: { vi: "Thông báo Windows", en: "Windows notifications" },
  lyrics: { vi: "Lời bài hát", en: "Lyrics" }, updater: { vi: "Cập nhật", en: "Updates" }, codex: { vi: "Codex", en: "Codex" }, inbox: { vi: "Hộp thư", en: "Inbox" },
  profile: { vi: "Hồ sơ", en: "Profiles" },
  schedule: { vi: "Lịch trình trợ lý", en: "Assistant schedule" }, power: { vi: "Tiết kiệm pin", en: "Battery saver" },
};

/** Tên thân thiện của module (id lạ → chính id). */
export const moduleLabel = (id: string, vi: boolean): string => MODULE_LABELS[id]?.[vi ? "vi" : "en"] ?? id;

export interface SafeNotice { title: string; message: string; detail: string; exitLabel: string; keepLabel: string }

/** Nội dung hộp thoại giải thích chế độ an toàn. `names` đã là tên thân thiện (nếu không có thì truyền id). Không chứa đường dẫn. */
export function safeNotice(info: SafeInfo, vi: boolean, names: (id: string) => string = (id) => moduleLabel(id, vi)): SafeNotice {
  const list = info.disabled.map(names).join(", ");
  const why = SAFE_REASON_TEXT[info.reason][vi ? "vi" : "en"];
  return vi
    ? {
        title: "Agent Island đang ở chế độ an toàn",
        message: `Agent Island đã vào chế độ an toàn vì ${why}.`,
        detail: `Để khởi động ổn định, ${info.disabled.length} module tùy chọn đang tạm tắt: ${list}.\n\nCài đặt của bạn vẫn còn nguyên, không bị xóa. Khi app chạy ổn, các module này sẽ tự bật lại. Bạn có thể bật lại tất cả ngay, hoặc bật từng module ở Cài đặt › Tính năng.`,
        exitLabel: "Bật lại tất cả", keepLabel: "Giữ chế độ an toàn",
      }
    : {
        title: "Agent Island is in safe mode",
        message: `Agent Island entered safe mode because ${why}.`,
        detail: `To start reliably, ${info.disabled.length} optional module(s) are temporarily off: ${list}.\n\nYour settings are untouched. These modules turn back on by themselves once the app runs steadily. You can turn everything back on now, or turn modules on one by one in Settings › Features.`,
        exitLabel: "Turn everything back on", keepLabel: "Stay in safe mode",
      };
}

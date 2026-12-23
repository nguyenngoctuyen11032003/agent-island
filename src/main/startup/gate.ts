import type { RunStateStore } from "./run-state";
import {
  beginRun, carrySafe, DEFAULT_SAFE_POLICY, decideStartMode, exitSafe, markClean, markHealthy, newRun, nextTries, planSafeModules, reapplySafe,
  type RunState, type SafeInfo, type SafePolicy, type StartVerdict,
} from "../../core/startup-safe";
import { startupDelayMs } from "../../core/startup-delay";

/**
 * Cổng khởi động (g12-install): chạy MỘT lần ngay trước boot() (hoặc muộn hơn trong feature nếu chưa được nối vào index.ts).
 *   1. Khởi động cùng Windows (cờ --autostart) → chờ delaySec giây, hủy được (người dùng mở tay lần hai thì dừng chờ).
 *   2. Đọc dấu vết lần chạy trước → quyết định bình thường/chế độ an toàn (src/core/startup-safe.ts).
 *   3. Ghi bản ghi "đang chạy" (SAU khi chờ: bị đóng giữa lúc chờ không bị tính là chết đột ngột).
 *   4. Chế độ an toàn: tắt module tùy chọn TRONG BỘ NHỚ trước khi module khởi động (cài đặt trên đĩa không bị xóa; danh sách gốc nằm ở run-state).
 * Không import electron: mọi thứ truyền vào.
 */
export interface GateDeps {
  store: RunStateStore;
  now(): number;
  version: string;
  pid: number;
  newRunId(): string;
  argv: readonly string[];
  policy?: () => SafePolicy;
  /** Giá trị thô features.startup.delaySec. */
  delaySec(): unknown;
  /** Chờ `ms`; trả về sớm nếu `cancel` được gọi. */
  sleep(ms: number): Promise<void>;
  modules: { all(): string[]; get(): Record<string, boolean>; set(next: Record<string, boolean>): void };
  /** false (bản dev) = không ghi dấu vết, không vào chế độ an toàn (chạy/giết liên tục là bình thường khi phát triển). */
  guardEnabled: boolean;
  /** true = chạy muộn (không còn chờ trước boot): bỏ qua bước chờ. */
  late?: boolean;
  /** true = KHÔNG chờ ở đây: độ trễ khởi động cùng Windows do hàng đợi khởi động theo lớp (core/startup-plan.ts) áp, island hiện ngay. */
  deferToQueue?: boolean;
  /** Tiến trình `pid` còn sống không. Còn sống = một bản khác đang dùng chung thư mục dữ liệu, không phải lần chạy trước chết. */
  alive?(pid: number): boolean;
  log(m: string): void;
}

export interface GateResult {
  runId: string;
  guard: boolean;
  verdict: StartVerdict;
  /** Chế độ an toàn đang hiệu lực (mới vào hoặc còn bền từ trước). */
  safe?: SafeInfo;
  /** Vừa vào chế độ an toàn ở lần mở này (khác với còn bền từ trước). */
  enteredSafe: boolean;
  delayedMs: number;
  late: boolean;
}

export async function runGate(d: GateDeps): Promise<GateResult> {
  const policy = d.policy?.() ?? DEFAULT_SAFE_POLICY;
  let delayedMs = 0;
  if (!d.late && !d.deferToQueue) {
    const ms = startupDelayMs(d.argv, d.delaySec());
    if (ms > 0) {
      const t0 = d.now();
      d.log(`khởi động cùng Windows: chờ ${Math.round(ms / 1000)} s trước khi dựng giao diện`);
      await d.sleep(ms);
      delayedMs = Math.max(0, d.now() - t0);
    }
  }
  const runId = d.newRunId();
  const now = d.now();
  if (!d.guardEnabled) return { runId, guard: false, verdict: { mode: "normal", reason: "first-run", crashes: 0 }, enteredSafe: false, delayedMs, late: !!d.late };

  let state = d.store.load();
  const prev = state.current;
  const other = !!prev && !prev.clean && prev.pid !== d.pid && d.alive?.(prev.pid) === true;
  if (other) { const { current: _c, ...rest } = state; state = rest; }
  const verdict: StartVerdict = other ? { mode: "normal", reason: "other-instance", crashes: 0 } : decideStartMode(state, now, d.version, policy);
  let next: RunState = beginRun(state, newRun(runId, d.version, d.pid, now), verdict, policy);
  let safe: SafeInfo | undefined;
  let enteredSafe = false;
  // Chế độ an toàn còn bền: giữ cho tới khi người dùng thoát hoặc tự bật lại hết (listener cài đặt cập nhật run-state mỗi lần họ đổi).
  // Không đối chiếu với module trong config.json: bộ nhớ đã tắt chúng nhưng đĩa chưa chắc đã được ghi.
  if (state.safe) safe = carrySafe(state.safe, !!prev && prev.version !== d.version, now);
  if (!safe && verdict.mode === "safe") {
    const plan = planSafeModules(state.trial && !state.trial.done ? exitSafe(state.trial, d.modules.get()) : d.modules.get(), d.modules.all());
    const tries = nextTries(state, now);
    if (plan.disabled.length > 0) {
      safe = { since: now, reason: verdict.reason, disabled: plan.disabled, restore: Object.fromEntries(plan.disabled.map((id) => [id, true])), ...(tries ? { tries } : {}) };
      enteredSafe = true;
    }
  }
  if (safe) {
    d.modules.set(reapplySafe(d.modules.get(), safe));
    const { trial: _t, ...rest } = next;
    next = { ...rest, safe };
    d.log(`CHẾ ĐỘ AN TOÀN (${verdict.mode === "safe" ? verdict.reason : "còn từ lần trước"}): tạm tắt ${safe.disabled.length} module (${safe.disabled.join(", ")})`);
  } else {
    const { safe: _drop, ...rest } = next;
    next = rest;
    // Lần trước đóng giữa lúc thử bật lại: bảo đảm module vẫn bật (đĩa có thể còn ghi giá trị tắt tạm).
    if (next.trial && !next.trial.done) d.modules.set(exitSafe(next.trial, d.modules.get()));
  }
  d.store.save(next);
  if (verdict.mode === "normal" && verdict.reason === "unclean-late") d.log("lần chạy trước tắt đột ngột sau khi đã chạy ổn: khởi động bình thường");
  if (verdict.reason === "unclean-once") d.log(`lần chạy trước kết thúc sớm, chưa rõ do lỗi hay bị đóng (${verdict.crashes} lần gần đây): khởi động bình thường`);
  if (verdict.reason === "other-instance") d.log("một bản khác đang chạy dùng chung thư mục dữ liệu: không tính là tắt đột ngột");
  if (verdict.mode === "normal" && verdict.reason === "updated") d.log("lần chạy trước thuộc phiên bản khác và bị đóng đột ngột (cập nhật): khởi động bình thường");
  return { runId, guard: true, verdict, ...(safe ? { safe } : {}), enteredSafe, delayedMs, late: !!d.late };
}

/** Hẹn giờ + đánh dấu thoát êm cho một lần chạy. Hẹn giờ và lưu truyền vào để thử bằng đồng hồ giả. */
export interface LifecycleDeps {
  store: RunStateStore;
  runId: string;
  now(): number;
  healthyMs: number;
  setTimer(fn: () => void, ms: number): { unref?: () => void } | unknown;
  clearTimer(h: unknown): void;
  log(m: string): void;
}

export function createLifecycle(d: LifecycleDeps) {
  let timer: unknown;
  let cleaned = false;
  const healthy = () => {
    timer = undefined;
    if (cleaned) return;
    const s = d.store.load();
    const n = markHealthy(s, d.runId);
    if (n !== s) d.store.save(n);
  };
  return {
    /** Hẹn đánh dấu "đã khởi động xong" sau healthyMs. Gọi một lần. */
    start() {
      if (timer !== undefined || cleaned) return;
      const h = d.setTimer(healthy, d.healthyMs);
      (h as { unref?: () => void } | undefined)?.unref?.();
      timer = h;
    },
    /** Thoát êm (before-quit / session-end / exit). Gọi nhiều lần cũng chỉ ghi một lần. */
    clean() {
      if (cleaned) return;
      cleaned = true;
      if (timer !== undefined) { d.clearTimer(timer); timer = undefined; }
      const s = d.store.load();
      const n = markClean(s, d.runId, d.now());
      if (n !== s) d.store.save(n);
    },
    healthyNow: healthy,
    get cleaned() { return cleaned; },
  };
}

/** Hạ ưu tiên tiến trình trong `ms` rồi trả lại bình thường (không làm Windows chậm lúc vừa đăng nhập). Không ném. */
export function settleDown(d: { pid: number; setPriority(pid: number, level: number): void; low: number; normal: number; ms: number; setTimer(fn: () => void, ms: number): { unref?: () => void } | unknown; log(m: string): void }): void {
  try {
    d.setPriority(d.pid, d.low);
    const h = d.setTimer(() => { try { d.setPriority(d.pid, d.normal); } catch (e) { d.log(`trả ưu tiên lỗi: ${(e as Error).message}`); } }, d.ms);
    (h as { unref?: () => void } | undefined)?.unref?.();
  } catch (e) { d.log(`hạ ưu tiên lỗi: ${(e as Error).message}`); }
}

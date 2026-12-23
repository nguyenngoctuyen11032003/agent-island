import { beginTrial, exitSafe, markHealthy, restoreDelayMs, type SafePolicy } from "../../core/startup-safe";
import type { RunStateStore } from "./run-state";

/**
 * Tự kết thúc chế độ an toàn: app chạy ổn đủ lâu ở chế độ an toàn → ghi `trial` xuống đĩa TRƯỚC, bật lại module, sống khỏe thêm `healthyMs` → xong.
 * Chết trong lúc thử: lần mở sau thấy `trial` dở và vào lại chế độ an toàn ngay, lần thử kế chờ lâu hơn (core/startup-safe.ts `restoreDelayMs`).
 * Không import electron.
 */
export interface SafeRestorerDeps {
  store: RunStateStore;
  runId: string;
  now(): number;
  policy: SafePolicy;
  setTimer(fn: () => void, ms: number): unknown;
  modules(): Record<string, boolean>;
  /** Áp cài đặt module mới (lưu + bật/tắt module đang chạy). */
  apply(modules: Record<string, boolean>): Promise<unknown>;
  /** Chế độ an toàn vừa hết (cập nhật giao diện/bộ nhớ). Gọi trước `apply`. */
  onChange(): void;
  log(m: string): void;
}

/** Trễ hơn mốc "khỏe" của vòng đời một chút để lần chạy an toàn được ghi là khỏe trước khi bắt đầu thử. */
const AFTER_HEALTHY_MS = 5_000;

export function createSafeRestorer(d: SafeRestorerDeps) {
  const later = (fn: () => void, ms: number) => { (d.setTimer(fn, ms) as { unref?: () => void } | undefined)?.unref?.(); };
  const restore = () => {
    const s = d.store.load();
    const next = beginTrial(s, d.runId, d.now());
    if (next === s || !next.trial) return; // người dùng đã tự thoát, hoặc lần chạy khác giữ dấu vết
    d.store.save(next);
    d.log(`đã chạy ổn ở chế độ an toàn: tự bật lại ${next.trial.disabled.length} module (${next.trial.disabled.join(", ")})`);
    d.onChange();
    void d.apply(exitSafe(next.trial, d.modules())).catch((e) => d.log(`bật lại module lỗi: ${(e as Error).message}`));
    later(() => { const c = d.store.load(); const n = markHealthy(c, d.runId); if (n !== c) d.store.save(n); }, d.policy.healthyMs);
  };
  return {
    /** Gọi một lần khi khởi động; không ở chế độ an toàn thì không làm gì. */
    start(): void {
      const safe = d.store.load().safe;
      if (safe) later(restore, restoreDelayMs(safe.tries ?? 0, d.policy) + AFTER_HEALTHY_MS);
    },
  };
}

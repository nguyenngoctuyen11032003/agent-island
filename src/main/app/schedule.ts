import { Scheduler, createSystemClock, type Clock } from "../../core/scheduler";

/**
 * Các tác vụ định kỳ của tiến trình chính, gom vào MỘT bộ lập lịch (core/scheduler.ts) thay cho các setInterval rải rác.
 * Chu kỳ giữ nguyên như cũ (quét phiên 20 s, hết hạn DND 30 s, quét Codex 30 s). Thêm so với trước:
 *  - máy ngủ (suspend): dừng hẳn mọi bộ hẹn; dậy (resume): chạy bù đúng một lần mỗi tác vụ đã lỡ hạn;
 *  - chế độ tiết kiệm pin dùng hệ số eco chung (quét phiên 20 s → 60 s, như logic "bỏ 2 trong 3 lượt" cũ).
 * Không import electron (nhận sự kiện nguồn qua `power`), để test với đồng hồ giả.
 */
export interface PowerEvents {
  on(ev: "suspend" | "resume", cb: () => void): unknown;
  removeListener(ev: "suspend" | "resume", cb: () => void): unknown;
}

export interface SchedulingDeps {
  clock?: Clock;
  power: PowerEvents;
  isPowerSaving(): boolean;
  onPowerSaving(cb: (on: boolean) => void): () => void;
  /** Quét PID/stale/transcript, hỏi app Claude desktop, đẩy trạng thái. */
  sweep(): void | Promise<void>;
  /** Hết hạn "tạm tắt thông báo". */
  dndExpiry(): void;
  /** Dọn phiên Codex đã chết. */
  codexSweep(): void | Promise<void>;
  log(msg: string): void;
}

/** Sau khi máy dậy, chờ một chút để mạng và thiết bị sẵn sàng rồi mới chạy bù. */
const RESUME_DELAY_MS = 3_000;

export function createAppScheduling(d: SchedulingDeps) {
  const scheduler = new Scheduler(d.clock ?? createSystemClock(), { onError: (id, e) => d.log(`tác vụ ${id} lỗi: ${(e as Error)?.message ?? e}`) });
  let suspended = false;
  const normalMode = () => (d.isPowerSaving() ? "eco" : "normal");

  const onSuspend = () => { suspended = true; scheduler.setMode("paused"); };
  const onResume = () => { suspended = false; scheduler.setMode(normalMode()); scheduler.onResume({ delayMs: RESUME_DELAY_MS }); };
  let offSaving: (() => void) | undefined;

  return {
    scheduler,
    start() {
      // Quét phiên: chạy ngay lượt đầu rồi 20 s/lần (eco: 60 s).
      scheduler.every("sessions-sweep", () => d.sweep(), { intervalMs: 20_000, initialDelayMs: 0 });
      // Hai việc này trước đây không giãn theo chế độ tiết kiệm pin: giữ nguyên (ecoFactor 1).
      scheduler.every("dnd-expiry", () => d.dndExpiry(), { intervalMs: 30_000, ecoFactor: 1 });
      scheduler.every("codex-sweep", () => d.codexSweep(), { intervalMs: 30_000, ecoFactor: 1 });
      d.power.on("suspend", onSuspend);
      d.power.on("resume", onResume);
      scheduler.setMode(normalMode());
      offSaving = d.onPowerSaving(() => { if (!suspended) scheduler.setMode(normalMode()); });
    },
    stop() {
      d.power.removeListener("suspend", onSuspend);
      d.power.removeListener("resume", onResume);
      offSaving?.(); offSaving = undefined;
      scheduler.dispose();
    },
  };
}

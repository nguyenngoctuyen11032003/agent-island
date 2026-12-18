/**
 * Lõi thuần: giám sát một tiến trình/handle chạy dài (native helper) — chết thì chạy lại với backoff, báo trạng thái
 * "đang khôi phục" cho module phụ thuộc, bỏ cuộc sau N lần (M11 / Prompt 15.4). Không import electron/child_process:
 * người dùng truyền `start` (sinh tiến trình thật hoặc giả), `setTimer`, `now`.
 *
 * Ví dụ (thông báo Windows, gamepad, double-ctrl...):
 *   const sup = createHelperSupervisor({
 *     start: (h) => { const p = spawn(...); p.stdout.once("data", h.ready); p.on("exit", (c) => h.died(`mã ${c}`)); return { stop: () => p.kill() }; },
 *     onState: (i) => publish(i),            // i.phase = "recovering" → hiện "đang khôi phục", không để trống
 *   });
 *   sup.start(); ... sup.stop();
 */
import { createRecoveryTracker, type BackoffOptions, type RecoveryInfo } from "./recovery-backoff";

export interface SupervisedRun { stop(): void }
export interface SupervisedHooks {
  /** Tiến trình đã cho dữ liệu hợp lệ (gọi nhiều lần cũng được). */
  ready(): void;
  /** Tiến trình chết / không còn dùng được. Chỉ lần gọi đầu của mỗi lượt chạy có tác dụng. */
  died(reason?: string): void;
}

export interface SupervisorOptions {
  start(h: SupervisedHooks): SupervisedRun;
  backoff?: BackoffOptions;
  maxAttempts?: number;
  healthyAfterMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
  /** Mỗi lần phase đổi (starting/running/recovering/failed/idle). */
  onState?(info: RecoveryInfo): void;
  log?(msg: string): void;
}

export interface HelperSupervisor {
  start(): void;
  stop(): void;
  /** Người dùng bấm "thử lại" sau khi đã bỏ cuộc: đếm lại từ đầu. */
  retry(): void;
  info(): RecoveryInfo;
}

export function createHelperSupervisor(o: SupervisorOptions): HelperSupervisor {
  const now = o.now ?? Date.now;
  const setTimer = o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const tracker = createRecoveryTracker({ backoff: o.backoff, maxAttempts: o.maxAttempts, healthyAfterMs: o.healthyAfterMs, now });
  let gen = 0;
  let run: SupervisedRun | null = null;
  let timer: unknown = null;
  let lastPhase = "";
  const publish = () => {
    const i = tracker.info();
    const key = `${i.phase}:${i.attempt}`;
    if (key === lastPhase) return;
    lastPhase = key;
    try { o.onState?.(i); } catch { /* người nghe hỏng không làm sập */ }
  };
  const killRun = () => { const r = run; run = null; try { r?.stop(); } catch { /* đã chết */ } };

  const launch = () => {
    timer = null;
    const my = ++gen;
    tracker.launched();
    publish();
    let dead = false;
    const hooks: SupervisedHooks = {
      ready() { if (my !== gen || dead) return; tracker.ready(); publish(); },
      died(reason) {
        if (my !== gen || dead) return;
        dead = true;
        killRun();
        const d = tracker.died(reason);
        if (d.action === "give-up") { o.log?.(`helper: bỏ cuộc sau ${d.attempts} lần chạy lại${reason ? ` (${reason})` : ""}`); publish(); return; }
        o.log?.(`helper: chết${reason ? ` (${reason})` : ""}, chạy lại lần ${d.attempt} sau ${d.delayMs} ms`);
        publish();
        timer = setTimer(launch, d.delayMs);
      },
    };
    try { run = o.start(hooks); } catch (e) { hooks.died(`không chạy được: ${(e as Error)?.message ?? String(e)}`); }
  };

  const halt = () => { gen++; if (timer !== null) { clearTimer(timer); timer = null; } killRun(); };

  return {
    start() { if (tracker.info().phase !== "idle") return; tracker.start(); launch(); },
    stop() { halt(); tracker.stop(); publish(); lastPhase = ""; },
    retry() { halt(); tracker.start(); launch(); },
    info: () => tracker.info(),
  };
}

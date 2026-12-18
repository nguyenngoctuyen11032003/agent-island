/**
 * Kế hoạch khởi động theo lớp (THUẦN, không import electron): island hiện TRƯỚC, việc nặng xếp sau.
 *  - "login": app được Windows mở lúc đăng nhập (cờ --autostart) hoặc máy vừa bật (uptime ngắn): máy đang bận nạp
 *    dịch vụ/ứng dụng khác, nên mọi việc nền chờ lâu hơn để không làm chậm đăng nhập (island vẫn hiện ngay).
 *  - "normal": người dùng tự mở app: việc nền chạy sớm.
 */
export const AUTOSTART_FLAG = "--autostart";
/** Máy bật chưa tới ngưỡng này (giây) thì coi như đang khởi động Windows dù không có cờ (vd lối tắt Startup cũ). */
export const FRESH_BOOT_SEC = 180;

export type LaunchMode = "normal" | "login";

export function detectLaunchMode(argv: readonly string[], osUptimeSec: number): LaunchMode {
  if (argv.includes(AUTOSTART_FLAG)) return "login";
  return Number.isFinite(osUptimeSec) && osUptimeSec >= 0 && osUptimeSec < FRESH_BOOT_SEC ? "login" : "normal";
}

/** Lớp ưu tiên: càng lớn càng muộn. modules = module nền + phím tắt nền; sweep = quét định kỳ (spawn tiến trình); housekeeping = dọn dẹp, kiểm tra nhẹ. */
export type StartupTier = "modules" | "sweep" | "housekeeping";

export const TIER_DELAY_MS: Readonly<Record<LaunchMode, Readonly<Record<StartupTier, number>>>> = {
  normal: { modules: 400, sweep: 1_500, housekeeping: 4_000 },
  login: { modules: 5_000, sweep: 8_000, housekeeping: 15_000 },
};

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
}

export interface StartupQueue {
  /** Xếp một việc vào lớp; các việc cùng lớp chạy lần lượt, cách nhau một nhịp để không chiếm vòng lặp. */
  add(tier: StartupTier, name: string, fn: () => void | Promise<void>): void;
  /** Bắt đầu đếm giờ (gọi khi island đã hiện). Việc thêm sau đó chạy theo mốc đã qua. */
  start(): void;
}

const GAP_MS = 25;

export function createStartupQueue(mode: LaunchMode, timers: Timers, log: (m: string) => void = () => {}): StartupQueue {
  const delays = TIER_DELAY_MS[mode];
  const pending: Record<StartupTier, Array<{ name: string; fn: () => void | Promise<void> }>> = { modules: [], sweep: [], housekeeping: [] };
  const armed: Record<StartupTier, boolean> = { modules: false, sweep: false, housekeeping: false };
  const fired: Record<StartupTier, boolean> = { modules: false, sweep: false, housekeeping: false };
  let started = false;

  const drain = (tier: StartupTier) => {
    const job = pending[tier].shift();
    if (!job) return;
    const next = () => { if (pending[tier].length) timers.setTimeout(() => drain(tier), GAP_MS); };
    try {
      const r = job.fn();
      if (r && typeof (r as Promise<void>).then === "function") (r as Promise<void>).then(next, (e) => { log(`khởi động: ${job.name} lỗi: ${(e as Error)?.message ?? e}`); next(); });
      else next();
    } catch (e) { log(`khởi động: ${job.name} lỗi: ${(e as Error)?.message ?? e}`); next(); }
  };
  const arm = (tier: StartupTier) => {
    if (armed[tier]) { if (fired[tier]) timers.setTimeout(() => drain(tier), 0); return; }
    armed[tier] = true;
    timers.setTimeout(() => { fired[tier] = true; drain(tier); }, delays[tier]);
  };

  return {
    add(tier, name, fn) { pending[tier].push({ name, fn }); if (started) arm(tier); },
    start() { if (started) return; started = true; for (const t of ["modules", "sweep", "housekeeping"] as const) if (pending[t].length) arm(t); },
  };
}

import { app, BrowserWindow } from "electron";
import { constants, setPriority } from "node:os";
import { join } from "node:path";
import { DEFAULT_SAFE_POLICY } from "../../core/startup-safe";
import { SETTLE_MS, isAutostartLaunch } from "../../core/startup-delay";
import { ctx, mods } from "../app/context";
import { releaseLog } from "../features/release";
import { DATA_DIR } from "../paths";
import { holdModules } from "../settings";
import startupSettings from "../settings-fragments/startup";
import { createSafeRestorer, type SafeRestorerDeps } from "./auto-restore";
import { createLifecycle, runGate, settleDown, type GateResult } from "./gate";
import { createRunStateStore, newRunId } from "./run-state";

/**
 * Nối cổng khởi động vào Electron (g12-install). index.ts (người tích hợp) chỉ cần:
 *     if (gotLock) void app.whenReady().then(startupGate).then(boot);      // thay cho  app.whenReady().then(boot)
 * Độ trễ khởi động cùng Windows KHÔNG chờ ở cổng nữa (island hiện ngay): boot() áp `startupConfig().delaySec` vào hàng đợi khởi động theo lớp.
 * Chưa nối: feature `startup` (src/main/features/startup.ts) gọi `startupGate(true)` muộn hơn — vẫn ghi dấu vết và vào chế độ an toàn
 * (dừng module đang chạy), chỉ KHÔNG có bước chờ khởi động trễ (phải chặn trước boot()).
 */
export const RUN_STATE_FILE = join(DATA_DIR, "run-state.json");
const HEALTHY_MS = DEFAULT_SAFE_POLICY.healthyMs;

/** Ghi nhật ký (đã che bí mật, xoay vòng) và in ra console để thấy khi chạy từ dòng lệnh. */
export function startupLog(m: string): void {
  try { releaseLog().write("info", `[startup] ${m}`); } catch { /* log hỏng không làm sập */ }
  console.log(`[startup] ${m}`);
}

export const startupConfig = () => startupSettings.validate((ctx.settings.features as Record<string, unknown> | undefined)?.startup, startupSettings.defaults);

const policy = () => ({ ...DEFAULT_SAFE_POLICY, strict: startupConfig().strictSafeMode });
/** signal 0 chỉ hỏi tiến trình còn sống không; EPERM = còn sống nhưng của người khác. */
const alive = (pid: number): boolean => { if (!(pid > 0)) return false; try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };

/** Hẹn tự kết thúc chế độ an toàn (feature `startup` gọi sau khi các module đã dựng). */
export function startSafeRestorer(r: GateResult, d: Pick<SafeRestorerDeps, "modules" | "apply" | "onChange">): void {
  if (r.guard) createSafeRestorer({ store: runStateStore(), runId: r.runId, now: Date.now, policy: policy(), setTimer: setTimeout, log: startupLog, ...d }).start();
}

let gate: Promise<GateResult> | undefined;
let last: GateResult | undefined;
let cancelWait: (() => void) | undefined;
export const lastGate = (): GateResult | undefined => last;
export const runStateStore = () => createRunStateStore(RUN_STATE_FILE, startupLog);

/** Bản dev (chạy từ mã nguồn) giết/chạy lại liên tục là bình thường: không ghi dấu vết trừ khi bật AGENT_ISLAND_STARTUP_GUARD=1 (dùng khi thử). */
const guardEnabled = () => app.isPackaged || process.env.AGENT_ISLAND_STARTUP_GUARD === "1";

export function startupGate(late = false): Promise<GateResult> {
  if (gate) return gate;
  const store = runStateStore();
  const cfg = startupConfig();
  const onSecond = () => cancelWait?.();
  if (!late) app.on("second-instance", onSecond);
  gate = runGate({
    store, now: Date.now, version: app.getVersion(), pid: process.pid, newRunId, argv: process.argv,
    policy,
    delaySec: () => cfg.delaySec,
    // Người dùng mở tay lần hai trong lúc đang chờ → dừng chờ ngay (họ muốn dùng bây giờ).
    sleep: (ms) => new Promise<void>((res) => { const t = setTimeout(res, ms); cancelWait = () => { clearTimeout(t); res(); }; }),
    modules: {
      all: () => Object.keys(mods.host?.status() ?? {}),
      get: () => ({ ...ctx.settings.modules }),
      // Sửa TRONG BỘ NHỚ (ctx.settings.modules); cài đặt trên đĩa chỉ đổi khi người dùng tự lưu. Danh sách gốc nằm ở run-state.
      set: (next) => { ctx.settings = { ...ctx.settings, modules: next }; },
    },
    guardEnabled: guardEnabled(), alive, late, deferToQueue: !late,
    log: startupLog,
  }).then((r) => {
    last = r;
    holdModules(r.safe?.restore);
    app.removeListener("second-instance", onSecond);
    wireLifecycle(r, store);
    if (isAutostartLaunch(process.argv) && process.platform === "win32") {
      settleDown({ pid: process.pid, setPriority, low: constants.priority.PRIORITY_BELOW_NORMAL, normal: constants.priority.PRIORITY_NORMAL, ms: SETTLE_MS, setTimer: setTimeout, log: startupLog });
    }
    return r;
  });
  return gate;
}

function wireLifecycle(r: GateResult, store: ReturnType<typeof createRunStateStore>) {
  if (!r.guard) return;
  const life = createLifecycle({ store, runId: r.runId, now: Date.now, healthyMs: HEALTHY_MS, setTimer: setTimeout, clearTimer: (h) => clearTimeout(h as NodeJS.Timeout), log: startupLog });
  life.start();
  app.on("before-quit", life.clean);
  // before-quit KHÔNG phát khi Windows tắt máy/đăng xuất: dùng session-end của cửa sổ. process "exit" phủ app.exit().
  const watch = (w: BrowserWindow) => { try { w.on("session-end", life.clean); } catch { /* cửa sổ đã hủy */ } };
  for (const w of BrowserWindow.getAllWindows()) watch(w);
  app.on("browser-window-created", (_e, w) => watch(w));
  process.on("exit", life.clean);
}

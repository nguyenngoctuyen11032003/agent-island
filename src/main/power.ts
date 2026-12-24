import { powerMonitor } from "electron";
import { ecoInterval, sanitizePowerMode, shouldSave, type PowerState } from "../core/power";
import type { MainModule, ModuleContext } from "./modules/host";

/**
 * Tiết kiệm pin: trạng thái dùng chung cho các module nền (isPowerSaving / ecoMs / onPowerSaving)
 * và module "power" đẩy trạng thái cho island qua snapshot (snap.data.power).
 * Nguồn: powerMonitor (on-battery / on-ac) + phần trăm pin mà module Hệ thống đã đọc sẵn (không chạy thêm PowerShell).
 */
let saving = false;
const listeners = new Set<(on: boolean) => void>();

export const isPowerSaving = (): boolean => saving;
/** Chu kỳ poll theo chế độ hiện tại (đọc lại ở mỗi lượt, nên đổi chế độ có hiệu lực ngay lượt sau). */
export const ecoMs = (ms: number, factor?: number): number => ecoInterval(ms, saving, factor);
/** Nghe thay đổi chế độ; trả hàm hủy. */
export function onPowerSaving(cb: (on: boolean) => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }

/** Máy đang khóa màn hình hoặc ngủ: các module nền tạm dừng poll (không spawn tiến trình vô ích). */
let paused = false;
/** Hai nguyên nhân độc lập: khóa màn hình và ngủ. Khóa rồi ngủ rồi thức dậy (vẫn ở màn hình khóa) thì còn tạm dừng cho tới khi mở khóa. */
const pauseCause = { lock: false, sleep: false };
const pauseListeners = new Set<(p: boolean) => void>();
export const isSystemPaused = (): boolean => paused;
export function onSystemPause(cb: (p: boolean) => void): () => void { pauseListeners.add(cb); return () => { pauseListeners.delete(cb); }; }
function setPaused(cause: "lock" | "sleep" | "none", on: boolean) {
  if (cause === "none") { pauseCause.lock = false; pauseCause.sleep = false; } else pauseCause[cause] = on;
  const p = pauseCause.lock || pauseCause.sleep;
  if (p === paused) return;
  paused = p;
  for (const cb of [...pauseListeners]) { try { cb(p); } catch { /* listener hỏng không chặn listener khác */ } }
}

/** Báo khi máy thức dậy, kèm lúc nó đi ngủ (ms). Khác onSystemPause: khóa màn hình không tính (tiếng vẫn phát). */
export function onWake(cb: (sleptAt: number) => void): () => void {
  const pm = powerMonitor as unknown as { on(e: string, f: () => void): void; removeListener(e: string, f: () => void): void };
  let sleptAt = 0;
  const sleep = () => { sleptAt = Date.now(); };
  const wake = () => { if (sleptAt) cb(sleptAt); sleptAt = 0; };
  pm.on("suspend", sleep); pm.on("resume", wake);
  return () => { pm.removeListener("suspend", sleep); pm.removeListener("resume", wake); };
}

function setSaving(on: boolean) {
  if (on === saving) return;
  saving = on;
  for (const cb of [...listeners]) { try { cb(on); } catch { /* listener hỏng không chặn listener khác */ } }
}

export function createPowerModule(getBatteryPct: () => number | undefined): MainModule & { refresh(): void } {
  let ctx: ModuleContext | undefined;
  let timer: NodeJS.Timeout | undefined;
  let last = "";
  const onBattery = () => { try { return powerMonitor.isOnBatteryPower(); } catch { return false; } };
  const refresh = () => {
    if (!ctx) return;
    const mode = sanitizePowerMode(ctx.settings().powerSaver);
    const pct = getBatteryPct();
    const facts = { onBattery: onBattery(), pct };
    const st: PowerState = { mode, saving: shouldSave(mode, facts), onBattery: facts.onBattery, ...(pct !== undefined ? { pct } : {}) };
    setSaving(st.saving);
    const key = JSON.stringify(st);
    if (key !== last) { last = key; ctx.setData(st); }
  };
  const evt = () => refresh();
  const pm = powerMonitor as unknown as { on(e: string, f: () => void): void; removeListener(e: string, f: () => void): void };
  const pauseEvents: Array<[string, () => void]> = [
    ["suspend", () => setPaused("sleep", true)], ["lock-screen", () => setPaused("lock", true)],
    ["resume", () => setPaused("sleep", false)], ["unlock-screen", () => setPaused("lock", false)],
  ];
  return {
    id: "power",
    requiredPermissions: ["Không cần quyền: chỉ đọc trạng thái cắm sạc / pin của Windows"],
    start(c) {
      ctx = c;
      last = "";
      powerMonitor.on("on-battery", evt);
      powerMonitor.on("on-ac", evt);
      for (const [e, f] of pauseEvents) pm.on(e, f);
      // Phần trăm pin do module Hệ thống cập nhật mỗi 60 s: đọc lại theo cùng nhịp (chỉ là phép tính, không spawn).
      timer = setInterval(refresh, 60_000);
      refresh();
    },
    stop() {
      powerMonitor.removeListener("on-battery", evt);
      powerMonitor.removeListener("on-ac", evt);
      for (const [e, f] of pauseEvents) pm.removeListener(e, f);
      setPaused("none", false);
      if (timer) clearInterval(timer);
      timer = undefined; ctx = undefined; last = "";
      setSaving(false);
    },
    refresh,
  };
}

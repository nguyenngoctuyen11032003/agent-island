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
  return {
    id: "power",
    requiredPermissions: ["Không cần quyền: chỉ đọc trạng thái cắm sạc / pin của Windows"],
    start(c) {
      ctx = c;
      last = "";
      powerMonitor.on("on-battery", evt);
      powerMonitor.on("on-ac", evt);
      // Phần trăm pin do module Hệ thống cập nhật mỗi 60 s: đọc lại theo cùng nhịp (chỉ là phép tính, không spawn).
      timer = setInterval(refresh, 60_000);
      refresh();
    },
    stop() {
      powerMonitor.removeListener("on-battery", evt);
      powerMonitor.removeListener("on-ac", evt);
      if (timer) clearInterval(timer);
      timer = undefined; ctx = undefined; last = "";
      setSaving(false);
    },
    refresh,
  };
}

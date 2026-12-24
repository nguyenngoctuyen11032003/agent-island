/**
 * Chế độ tiết kiệm pin (logic thuần, không import electron).
 *   "auto": bật khi rút sạc hoặc pin dưới 30 %; "on": luôn bật; "off": không bao giờ.
 * Khi bật: island dừng mọi hoạt ảnh lặp, các module nền đọc thưa hơn (ecoMs).
 */
export type PowerMode = "auto" | "on" | "off";

export const POWER_MODES: readonly PowerMode[] = ["auto", "on", "off"];
/** Ngưỡng pin yếu (%) của chế độ tự động. */
export const LOW_BATTERY_PCT = 30;
/** Hệ số giãn chu kỳ poll khi tiết kiệm pin. */
export const ECO_FACTOR = 3;

export interface PowerFacts {
  /** powerMonitor.isOnBatteryPower() / sự kiện on-battery, on-ac. */
  onBattery: boolean;
  /** Phần trăm pin (module Hệ thống đọc qua WMI); không có pin / chưa đọc được → undefined. */
  pct?: number;
}

/** Dữ liệu module "power" gửi kèm snapshot (snap.data.power). */
export interface PowerState { mode: PowerMode; saving: boolean; onBattery: boolean; pct?: number }

export function sanitizePowerMode(v: unknown, fallback: PowerMode = "auto"): PowerMode {
  return typeof v === "string" && (POWER_MODES as readonly string[]).includes(v) ? (v as PowerMode) : fallback;
}

export function shouldSave(mode: PowerMode, f: PowerFacts): boolean {
  if (mode === "on") return true;
  if (mode === "off") return false;
  const low = typeof f.pct === "number" && Number.isFinite(f.pct) && f.pct >= 0 && f.pct < LOW_BATTERY_PCT;
  return f.onBattery || low;
}

/**
 * Tiết kiệm "cứng": người dùng ép luôn bật, hoặc pin thật sự yếu (< LOW_BATTERY_PCT). Chỉ lúc này island mới dừng CẢ các chỉ báo trạng thái đang sống
 * (vòng agent đang chạy, sóng nhạc đang phát, nhịp "cần bạn"). Chỉ rút sạc mà pin còn nhiều (tiết kiệm "mềm"): hoạt ảnh trang trí dừng, các chỉ báo đó
 * vẫn chạy ở số khung/giây thấp — vòng đứng im lúc agent đang chạy trông như app bị treo.
 */
export function hardSaving(st: Pick<PowerState, "mode" | "saving" | "pct"> | undefined): boolean {
  if (!st || !st.saving) return false;
  return st.mode === "on" || (typeof st.pct === "number" && Number.isFinite(st.pct) && st.pct >= 0 && st.pct < LOW_BATTERY_PCT);
}

/** Chu kỳ poll theo chế độ: bình thường giữ nguyên, tiết kiệm nhân ECO_FACTOR (có trần nếu cần). */
export function ecoInterval(ms: number, saving: boolean, factor = ECO_FACTOR, max = Infinity): number {
  return saving ? Math.min(max, Math.round(ms * factor)) : ms;
}

/** Đọc dữ liệu power từ snapshot (dữ liệu chưa tin cậy về kiểu). */
export function powerOf(data: unknown): PowerState | undefined {
  if (!data || typeof data !== "object") return undefined;
  const d = data as Record<string, unknown>;
  if (typeof d.saving !== "boolean") return undefined;
  return { mode: sanitizePowerMode(d.mode), saving: d.saving, onBattery: d.onBattery === true, ...(typeof d.pct === "number" ? { pct: d.pct } : {}) };
}

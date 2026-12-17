/**
 * Chọn chu kỳ poll cho các module nền (logic thuần, không import electron). null = tạm dừng hẳn (máy khóa/ngủ).
 * Mục tiêu: bớt spawn tiến trình (reg.exe, PowerShell) khi người dùng không nhìn island.
 */
import { ECO_FACTOR } from "./power";

export const CALLS_BASE_MS = 10_000;
export const SYSTEM_EXPANDED_MS = 2000;
export const SYSTEM_COLLAPSED_MS = 12_000;
export const BATTERY_BASE_MS = 300_000;
export const FOREGROUND_BASE_MS = 500;
/** Rảnh tay (không chạm chuột/phím) từ ngưỡng này thì nới poll tiền cảnh. */
export const IDLE_SLOW_AFTER_SEC = 60;

/** Đọc registry mic/camera: 10 s (phát hiện cuộc gọi trễ tối đa ~10 s); tiết kiệm pin nhân 3. */
export function callsIntervalMs(o: { saving: boolean; paused: boolean }): number | null {
  if (o.paused) return null;
  return o.saving ? CALLS_BASE_MS * ECO_FACTOR : CALLS_BASE_MS;
}

/** Vòng đọc hiệu năng: 2 s chỉ khi island bung; thu gọn 12 s (tiết kiệm pin 36 s). */
export function systemTickMs(o: { expanded: boolean; saving: boolean; paused: boolean }): number | null {
  if (o.paused) return null;
  if (o.expanded) return SYSTEM_EXPANDED_MS;
  return o.saving ? SYSTEM_COLLAPSED_MS * ECO_FACTOR : SYSTEM_COLLAPSED_MS;
}

/** Đọc pin (spawn PowerShell/WMI): 5 phút; tiết kiệm pin 15 phút. */
export function batteryIntervalMs(saving: boolean): number {
  return saving ? BATTERY_BASE_MS * ECO_FACTOR : BATTERY_BASE_MS;
}

/** Poll cửa sổ trước mặt: 500 ms; tiết kiệm pin 1 s; rảnh 2 s; khóa màn hình 5 s; ngủ thì dừng. */
export function foregroundIntervalMs(o: { saving: boolean; locked: boolean; idleSec: number; suspended: boolean }): number | null {
  if (o.suspended) return null;
  if (o.locked) return 5000;
  if (o.idleSec >= IDLE_SLOW_AFTER_SEC) return 2000;
  return o.saving ? 1000 : FOREGROUND_BASE_MS;
}

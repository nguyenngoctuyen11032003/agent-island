/**
 * Chọn chu kỳ poll cho các module nền (logic thuần, không import electron). null = tạm dừng hẳn (máy khóa/ngủ).
 * Mục tiêu: bớt spawn tiến trình (reg.exe, PowerShell) khi người dùng không nhìn island.
 */
import { ECO_FACTOR } from "./power";

export const CALLS_BASE_MS = 10_000;
/** Windows đang báo đổi (profiles/consent-watch.ts): chỉ đọc dự phòng. */
export const CALLS_WATCHED_MS = 60_000;
export const SYSTEM_EXPANDED_MS = 2000;
export const SYSTEM_COLLAPSED_MS = 12_000;
export const BATTERY_BASE_MS = 300_000;
export const FOREGROUND_BASE_MS = 500;
/** Rảnh tay (không chạm chuột/phím) từ ngưỡng này thì nới poll tiền cảnh. */
export const IDLE_SLOW_AFTER_SEC = 60;

/**
 * Nhịp đọc thông báo Windows (UserNotificationListener không có sự kiện dùng được, phải đọc lại): nhanh khi vừa có hoạt động,
 * chậm dần khi lâu không có gì, chậm hơn nữa khi dùng pin (tiết kiệm pin). KHÔNG bao giờ quá NOTIF_MAX_LATENCY_MS để thông báo quan trọng không trễ quá 1 s.
 * Script PowerShell (modules/notifications.ts) sinh từ CÙNG các hằng số này; `notifPollMs` là bản TS để test.
 */
export const NOTIF_ACTIVE_WINDOW_MS = 120_000;
/** Không có thay đổi ngần này thì sang bậc "rất rảnh". */
export const NOTIF_DEEP_IDLE_AFTER_MS = 10 * 60_000;
export const NOTIF_POLL_MS = { active: 100, idle: 300, deep: 600 } as const;
export const NOTIF_POLL_ECO_MS = { active: 250, idle: 500, deep: 1000 } as const;
export const NOTIF_MAX_LATENCY_MS = 1000;

export function notifPollMs(o: { sinceActivityMs: number; saving: boolean }): number {
  const age = Number.isFinite(o.sinceActivityMs) && o.sinceActivityMs > 0 ? o.sinceActivityMs : 0;
  const t = o.saving ? NOTIF_POLL_ECO_MS : NOTIF_POLL_MS;
  return age < NOTIF_ACTIVE_WINDOW_MS ? t.active : age < NOTIF_DEEP_IDLE_AFTER_MS ? t.idle : t.deep;
}

/** Đọc registry mic/camera: 10 s (phát hiện cuộc gọi trễ tối đa ~10 s); tiết kiệm pin nhân 3. */
export function callsIntervalMs(o: { saving: boolean; paused: boolean; watched?: boolean }): number | null {
  if (o.paused) return null;
  if (o.watched) return CALLS_WATCHED_MS;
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

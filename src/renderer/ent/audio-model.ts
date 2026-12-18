// Mô hình thuần của bộ trộn âm thanh. Test: tests/ent-ui/audio-model.test.ts.
import type { AudioApp, AudioDevice, AudioState } from "../../core/ent-types";

export const IDLE_HIDE_MS = 90_000;
export const COLLAPSED_LIMIT = 3;

export const toPercent = (v: number) => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 100);
export const fromPercent = (p: number) => Math.min(1, Math.max(0, (Number(p) || 0) / 100));

/** Ghi nhớ lần cuối mỗi ứng dụng còn phát (để ẩn hàng im lặng quá lâu; chưa từng phát = 0 → ẩn). Trả bản đồ mới, không sửa bản cũ. */
export function trackActivity(prev: Readonly<Record<string, number>>, apps: readonly AudioApp[], now: number): Record<string, number> {
  const next: Record<string, number> = {};
  for (const a of apps) next[a.id] = a.active ? now : prev[a.id] ?? 0;
  return next;
}

/**
 * Hàng ứng dụng hiện ra: đang phát; hoặc vừa phát chưa quá `idleMs`; hoặc đang tắt tiếng (để người dùng còn bật lại được).
 * Thu gọn (`expanded` sai) chỉ lấy `limit` hàng đầu, đang phát lên trước. `hidden` = số hàng bị ẩn (đưa vào nút "Xem thêm N").
 */
export function visibleApps(apps: readonly AudioApp[], lastActive: Readonly<Record<string, number>>, now: number, opts: { expanded?: boolean; limit?: number; idleMs?: number } = {}): { rows: AudioApp[]; hidden: number } {
  const idle = opts.idleMs ?? IDLE_HIDE_MS, limit = opts.limit ?? COLLAPSED_LIMIT;
  const shown = apps.filter((a) => a.active || a.muted || now - (lastActive[a.id] ?? 0) <= idle);
  const sorted = [...shown].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  if (opts.expanded) return { rows: sorted, hidden: 0 };
  return { rows: sorted.slice(0, limit), hidden: Math.max(0, sorted.length - limit) };
}

/** Thiết bị mặc định (nếu có) và pin tai nghe Bluetooth của nó hoặc của thiết bị Bluetooth bất kỳ có báo pin. */
export function batteryDevices(devices: readonly AudioDevice[]): AudioDevice[] {
  return devices.filter((d) => typeof d.battery === "number").sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export type UnavailableReason = "not-windows" | "helper-failed" | "off" | "recovering" | "unknown";
export const unavailableReason = (s: Pick<AudioState, "reason">): UnavailableReason => (s.reason === "not-windows" || s.reason === "helper-failed" || s.reason === "off" || s.reason === "recovering" ? s.reason : "unknown");

/** Helper đang được chạy lại (có dữ liệu cũ hoặc chưa): trả số lần thử để hiện "đang khôi phục (lần n/N)"; không thì null. Dữ liệu lạ → null. */
export function recoveringOf(s: Pick<AudioState, "recovering"> | null | undefined): { attempt: number; maxAttempts: number } | null {
  const r = s?.recovering;
  if (!r || r.phase !== "recovering") return null;
  const attempt = Number.isFinite(r.attempt) ? Math.max(1, Math.round(r.attempt)) : 1;
  const maxAttempts = Number.isFinite(r.maxAttempts) ? Math.max(attempt, Math.round(r.maxAttempts)) : attempt;
  return { attempt, maxAttempts };
}

/** Có nên đo mức đỉnh: đủ ba điều kiện (người dùng bật, cửa sổ nhìn thấy, island đang bung). */
export const meterWanted = (o: { enabled: boolean; visible: boolean; expanded: boolean }) => o.enabled && o.visible && o.expanded;

/** Chiều cao 5 thanh visualizer (0..1) từ mức đỉnh: hình dạng cố định × mức thật (không ngẫu nhiên, không hoạt ảnh tự chạy). */
export const METER_SHAPE = [0.55, 0.85, 1, 0.75, 0.5] as const;
export const meterBars = (peak: number): number[] => { const p = Math.min(1, Math.max(0, Number(peak) || 0)); return METER_SHAPE.map((k) => Math.round(Math.max(0.08, p * k) * 100) / 100); };

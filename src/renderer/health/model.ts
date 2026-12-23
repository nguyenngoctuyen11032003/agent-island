// Logic thuần của trang Sức khỏe (không React, không IPC): định dạng, ánh xạ cảnh báo → câu, đo FPS.
import type { HealthAlert, HealthSnapshot } from "../../core/health-diag";
import { recoveryMessage } from "../../core/safe-json";
import type { Tone } from "../design";
import type { Tp } from "./i18n";

export const slug = (s: string): string => s.replace(/-/g, "_");

export const formatMB = (n: number): string => (Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: n < 10 ? 1 : 0 }) : "0");
export const formatMs = (n: number): string => (Number.isFinite(n) ? Math.round(n).toLocaleString("en-US") : "0");
export const formatKB = (bytes: number): string => (Math.max(1, Math.round(bytes / 1024))).toLocaleString("en-US");

/** "3 phút trước"… `at` thiếu → "chưa lần nào". */
export function formatAgo(now: number, at: number | undefined, t: Tp): string {
  if (typeof at !== "number" || !Number.isFinite(at)) return t("never");
  const s = Math.max(0, Math.floor((now - at) / 1000));
  if (s < 60) return t("ago_now");
  if (s < 3600) return t("ago_m", { n: Math.floor(s / 60) });
  if (s < 86_400) return t("ago_h", { n: Math.floor(s / 3600) });
  return t("ago_d", { n: Math.floor(s / 86_400) });
}

export type Level = "ok" | "warn" | "bad";
/** Mức dùng RAM/số tiến trình so với mục tiêu LÚC RẢNH: trang này đo khi cửa sổ Cài đặt đang mở nên luôn vượt; chỉ là lưu ý, không phải lỗi phải sửa. */
export const isUsage = (a: HealthAlert) => a.id === "ram-total" || a.id === "process-count";
export type AlertLevel = Level | "usage";
export const levelOf = (alerts: readonly HealthAlert[]): AlertLevel => {
  const real = alerts.filter((a) => !isUsage(a));
  return real.some((a) => a.level === "bad") ? "bad" : real.length ? "warn" : alerts.length ? "usage" : "ok";
};
export const toneOfLevel = (l: Level): Tone => (l === "bad" ? "danger" : l === "warn" ? "warning" : "success");

export function toneOfSource(status: string): Tone {
  return status === "ok" ? "success" : status === "failing" ? "danger" : status === "degraded" || status === "needs-auth" ? "warning" : "neutral";
}
export function toneOfModule(status: string): Tone { return status === "error" ? "danger" : status === "running" ? "success" : "neutral"; }

/** Khóa dịch cho trạng thái nguồn/module/lý do (khóa lạ → null để hiện nguyên văn đã che). */
export function sourceStatusKey(s: string): string | null { return ["ok", "degraded", "failing", "needs-auth", "disabled", "starting"].includes(s) ? `ss_${slug(s)}` : null; }
export function moduleStatusKey(s: string): string | null { return ["running", "off", "error"].includes(s) ? `st_${s}` : null; }
export function reasonKey(r: string): string { return `rs_${slug(r)}`; }

/** Câu cho một cảnh báo. Sự cố dữ liệu dùng câu chuẩn của lõi (đã có vi/en) khi có chi tiết; không có thì câu của trang. */
export function alertText(a: HealthAlert, t: Tp, vi: boolean, snap?: Pick<HealthSnapshot, "recoveries">): string {
  if (a.id === "data-recovered" || a.id === "data-lost") {
    const r = snap?.recoveries.find((x) => x.label === a.subject && (x.kind === "lost") === (a.id === "data-lost"));
    if (r) return recoveryMessage({ kind: r.kind, label: r.label, ...(r.from === "tmp" || r.from === "bak" ? { from: r.from } : {}), problem: (r.problem as never) }, vi);
  }
  return t(`al_${slug(a.id)}`, { s: a.subject ?? "", v: a.value ?? "", l: a.limit ?? "" });
}

/** Đo khung hình: nhận mốc thời gian mỗi khung (ms), cứ đủ `windowMs` thì trả fps của cửa sổ đó. */
export class FpsMeter {
  private start = -1;
  private frames = 0;
  constructor(private readonly windowMs = 1000) {}
  /** Trả fps (làm tròn 1 chữ số) khi vừa đóng một cửa sổ, ngược lại null. Mốc lùi lại (đồng hồ lạ) → bắt đầu lại. */
  push(nowMs: number): number | null {
    if (this.start < 0 || nowMs < this.start) { this.start = nowMs; this.frames = 0; return null; }
    this.frames++;
    const span = nowMs - this.start;
    if (span < this.windowMs) return null;
    const fps = Math.round((this.frames / span) * 10_000) / 10;
    this.start = nowMs; this.frames = 0;
    return fps;
  }
  reset(): void { this.start = -1; this.frames = 0; }
}

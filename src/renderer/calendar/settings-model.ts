import type { AddError, CalendarSummary } from "../../core/calendar-model";

/** Bảng màu gợi ý cho lịch (hex 6 chữ số, khớp COLOR_RE của main). */
export const CAL_PALETTE = ["#4f8cff", "#ff6b6b", "#3ddc84", "#ffb347", "#b07cff", "#2ec4d6", "#ff7ab8", "#9aa5b8"] as const;

/** Màu đầu tiên trong bảng chưa lịch nào dùng; dùng hết thì quay vòng theo số lịch. */
export function nextColor(used: readonly string[]): string {
  const lower = used.map((c) => c.toLowerCase());
  return CAL_PALETTE.find((c) => !lower.includes(c)) ?? CAL_PALETTE[used.length % CAL_PALETTE.length]!;
}

/** Khóa chuỗi lỗi khi thêm lịch (calendar.e_*). */
export function addErrorKey(err: AddError | "invalid"): `calendar.e_${AddError}` {
  return `calendar.e_${err === "invalid" ? "invalid" : err}` as `calendar.e_${AddError}`;
}

export type StatusTone = "muted" | "ok" | "warn" | "err";
type T = (k: string) => string;

/** Dòng trạng thái dưới tên lịch: đang tải / lỗi (kèm mã HTTP) / cập nhật lúc … · n sự kiện / dữ liệu cũ. */
export function statusLine(c: CalendarSummary, t: T, time: (ms: number) => string): { text: string; tone: StatusTone } {
  if (c.status === "loading") return { text: t("calendar.s_loading"), tone: "muted" };
  if (c.status === "error" && c.error) {
    const why = t(`calendar.err_${c.error}`) + (c.error === "http" && c.httpStatus ? ` (${c.httpStatus})` : "");
    const old = c.lastOk ? ` · ${t("calendar.staleAt")} ${time(c.lastOk)}` : "";
    return { text: why + old, tone: c.lastOk ? "warn" : "err" };
  }
  if (!c.lastOk) return { text: t("calendar.s_never"), tone: "muted" };
  const base = `${t("calendar.s_updated")} ${time(c.lastOk)} · ${c.count} ${t("calendar.s_events")}`;
  return c.stale ? { text: `${t("calendar.staleAt")} ${time(c.lastOk)} · ${c.count} ${t("calendar.s_events")}`, tone: "warn" } : { text: base, tone: "ok" };
}

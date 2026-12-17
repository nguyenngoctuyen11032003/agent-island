// Hàm thuần của giao diện công cụ nhanh (không React) để test được.
import type { QuickErrorCode } from "../../core/quick-types";
import type { QuickToolInfo } from "../../core/m8-types";
import { splitDiff } from "../../core/quick-clocks";
import type { Tq, TqKey } from "./i18n";

/** Chuỗi "3 giờ sớm hơn máy bạn" / "cùng giờ" từ độ chênh phút. */
export function diffText(t: Tq, diffMin: number): string {
  const { sign, h, m } = splitDiff(diffMin);
  if (sign === 0) return t("clockSame");
  if (m === 0) return t(sign > 0 ? "clockAheadH" : "clockBehindH", { h });
  return t(sign > 0 ? "clockAhead" : "clockBehind", { h, m });
}

const ERR: Partial<Record<QuickErrorCode, TqKey>> = {
  disabled: "errDisabled", "bad-id": "errBadId", "bad-args": "errBadArgs", "no-dir": "errNoDir", "spawn-failed": "errSpawn", "capture-failed": "errCapture", "write-failed": "errWrite",
};
/** Lý do (tiếng Việt từ main) → chuỗi theo ngôn ngữ giao diện. `cancelled` trả null (không phải lỗi). */
export function errorText(t: Tq, code: QuickErrorCode | undefined, fallback?: string): string | null {
  if (code === "cancelled") return null;
  const k = code ? ERR[code] : undefined;
  return k ? t(k) : fallback || t("errGeneric");
}

/** Lý do không dùng được (tiếng Việt cố định từ core) → khóa i18n. */
export function reasonText(t: Tq, reason: string | undefined): string {
  switch (reason) {
    case "Chưa nối bộ đổi đơn vị": return t("reasonNoConvert");
    case "Chỉ có trên Windows": return t("reasonWindows");
    case "Cần Live Activity API (Gói 9)": return t("reasonLive");
    default: return reason ?? t("errGeneric");
  }
}

/** Công cụ đang bật, giữ thứ tự `list`. */
export const enabledTools = (l: readonly QuickToolInfo[]): QuickToolInfo[] => l.filter((x) => x.enabled);

/** Phần mềm hỗ trợ EyeDropper (Chromium) không? Kiểm theo đối tượng cửa sổ truyền vào để test được. */
export function hasEyeDropper(w: unknown = globalThis): boolean {
  return typeof (w as { EyeDropper?: unknown } | undefined)?.EyeDropper === "function";
}

/** Trạng thái lỗi của EyeDropper.open(): hủy (Esc) khác với lỗi thật. */
export function eyeDropperOutcome(err: unknown): "cancelled" | "failed" {
  const name = (err as { name?: string } | null)?.name;
  return name === "AbortError" ? "cancelled" : "failed";
}

export const toolKey = (id: string, suffix: "" | "_d" = ""): TqKey => `tool_${id}${suffix}` as TqKey;

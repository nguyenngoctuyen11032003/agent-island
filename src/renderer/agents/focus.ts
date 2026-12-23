// Lời nhắn khi chuyển sang cửa sổ của phiên: ưu tiên dịch theo mã `reason` (vi/en), thiếu mã thì dùng `message` tiếng Việt của main.
import type { Lang } from "../i18n";
import { teMaybe } from "./i18n";

export interface FocusReply { ok: boolean; message: string; reason?: string }

export function focusMessage(r: FocusReply | null | undefined, lang: Lang): string {
  if (!r || (r.ok && r.reason === "ambiguous")) return ""; // nhiều cửa sổ giống hệt nhau: bấm lại sẽ sang cửa sổ kế tiếp, không cần báo
  if (r.reason) { const m = teMaybe(lang, `focus_${r.reason.replace(/-/g, "")}`); if (m) return m; }
  return r.message ?? "";
}

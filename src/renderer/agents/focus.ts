// Lời nhắn khi chuyển sang cửa sổ của phiên: ưu tiên dịch theo mã `reason` (vi/en), thiếu mã thì dùng `message` tiếng Việt của main.
import type { Lang } from "../i18n";
import { teMaybe } from "./i18n";

export interface FocusReply { ok: boolean; message: string; reason?: string }

export function focusMessage(r: FocusReply | null | undefined, lang: Lang): string {
  if (!r || (r.ok && r.reason === "ambiguous")) return ""; // nhiều cửa sổ giống hệt nhau: bấm lại sẽ sang cửa sổ kế tiếp, không cần báo
  if (r.reason) { const m = teMaybe(lang, `focus_${r.reason.replace(/-/g, "")}`); if (m) return m; }
  return r.message ?? "";
}

/** Đưa cửa sổ của phiên lên có thể mất vài giây (dò cửa sổ + chọn tab). Quá mức này coi như hỏng để nút không kẹt ở trạng thái đang mở. */
export const FOCUS_TIMEOUT_MS = 10_000;
/** Gọi `session:focus`; lỗi hoặc quá giờ trả `reason: "error"` (có câu báo sẵn), không bao giờ ném. */
export async function focusSession(id: string, invoke: (c: string, ...a: unknown[]) => Promise<unknown> = (c, ...a) => window.island.invoke(c, ...a), timeoutMs = FOCUS_TIMEOUT_MS): Promise<{ ok: boolean; message: string; reason?: string }> {
  const bad = { ok: false, message: "", reason: "error" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const r = await Promise.race([invoke("session:focus", id), new Promise((res) => { timer = setTimeout(() => res(bad), timeoutMs); })]);
    return (r as { ok: boolean; message: string; reason?: string } | null) ?? bad;
  } catch { return bad; } finally { clearTimeout(timer); }
}

import type { ProviderId, StreamErrorCode } from "../../core/provider-types";
import { fold } from "./models";

/** Mã lỗi hiển thị: mã của hợp đồng + "offline" (máy mất mạng). */
export type UiErrorCode = Exclude<StreamErrorCode, "cancelled"> | "offline";

const RULES: Array<[RegExp, UiErrorCode]> = [
  [/^khong ket noi duoc toi (claude|codex)/, "offline"],
  [/not.?installed|not found|(khong|chua) (tim )?thay (lenh|claude|codex)|enoent|chua cai/, "not_installed"],
  [/not.?logged|log ?in|login|unauthori[sz]ed|\b401\b|api key|chua (co )?(api key|dang nhap)|authenticat/, "not_logged_in"],
  // Hạn mức token nội bộ (Cài đặt) không phải lỗi nhà cung cấp: không gợi ý "đổi nhà cung cấp/thử lại" như rate_limited.
  [/cham gioi han token|gioi han token hom nay/, "failed"],
  [/rate.?limit|\b429\b|too many requests|quota|usage limit|gioi han|overloaded|\b529\b/, "rate_limited"],
  [/time ?out|timed out|etimedout|qua (thoi gian|lau)|het thoi gian/, "timeout"],
  [/enotfound|econnrefused|econnreset|network|offline|mat mang|khong co mang|getaddrinfo|fetch failed/, "offline"],
];

/** Kênh cũ (chat:event) chỉ có thông điệp: đoán mã từ nội dung (Việt/Anh, không dấu). */
export function classifyError(message: string, code?: StreamErrorCode): UiErrorCode {
  if (code && code !== "failed" && code !== "cancelled") return code;
  const f = fold(message);
  for (const [re, c] of RULES) if (re.test(f)) return c;
  return "failed";
}

export type ErrorAction = "settings" | "recheck" | "retry" | "switch";
/** Hành động phù hợp cho từng mã (nút chính đứng đầu). */
export function errorActions(code: UiErrorCode, canSwitch: boolean): ErrorAction[] {
  switch (code) {
    case "not_installed": return canSwitch ? ["settings", "switch", "recheck"] : ["settings", "recheck"];
    case "not_logged_in": return canSwitch ? ["recheck", "switch"] : ["recheck", "settings"];
    case "rate_limited": return canSwitch ? ["switch", "retry"] : ["retry"];
    case "timeout": case "offline": case "failed": return canSwitch ? ["retry", "switch"] : ["retry"];
  }
}

/** Kênh chưa có handler ở main (ví dụ Agent A chưa xong): "Error invoking remote method 'x': Error: No handler registered for 'x'". */
export const isUnavailable = (e: unknown): boolean => /No handler registered/i.test(e instanceof Error ? e.message : String(e));

/** Lệnh đăng nhập để người dùng tự chạy trong terminal (hiển thị, không tự chạy) — khớp LOGIN_HINT phía main. */
export const LOGIN_CMD: Record<ProviderId, string> = { claude: "claude auth login", codex: "codex login" };

/** Lệnh cài đặt (nếu CLI có lệnh cài chính thức; Claude cài bằng trình cài trên trang chủ nên không có lệnh). Khớp INSTALL_HINT phía main. */
export const INSTALL_CMD: Partial<Record<ProviderId, string>> = { codex: "npm install -g @openai/codex" };

export interface ErrorStep { key: "install" | "terminal" | "login" | "browser" | "recheck"; cmd?: string }
/**
 * Hướng dẫn TỪNG BƯỚC khi thiếu CLI / chưa đăng nhập (giao diện chỉ hiển thị và cho sao chép lệnh, không tự chạy).
 * `loginCmd`: lệnh main gửi kèm lỗi (ưu tiên) hoặc LOGIN_CMD.
 */
export function errorSteps(code: UiErrorCode, provider: ProviderId, loginCmd?: string): ErrorStep[] {
  const login = loginCmd || LOGIN_CMD[provider];
  if (code === "not_installed") {
    const install = INSTALL_CMD[provider];
    return [{ key: "install", ...(install ? { cmd: install } : {}) }, { key: "login", cmd: login }, { key: "recheck" }];
  }
  if (code === "not_logged_in") return [{ key: "terminal" }, { key: "login", cmd: login }, { key: "browser" }, { key: "recheck" }];
  return [];
}

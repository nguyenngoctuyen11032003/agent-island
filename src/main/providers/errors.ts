import type { ProviderId, ProviderSuggestion, StreamErrorCode } from "../../core/provider-types";
import { redact } from "../../core/redact";

/** Lỗi có cấu trúc từ provider (mã + lệnh hướng dẫn + gợi ý chuyển provider) — ChatController chuyển nguyên cho UI. */
export class ProviderError extends Error {
  constructor(public code: StreamErrorCode, message: string, public hint?: string, public suggest?: ProviderSuggestion) {
    super(message);
    this.name = "ProviderError";
  }
}

/** Lệnh người dùng tự chạy trong terminal (UI chỉ hiển thị, không tự chạy). Kiểm chứng: `claude auth --help`, `codex login --help`. */
export const LOGIN_HINT: Record<ProviderId, string> = { claude: "claude auth login", codex: "codex login" };
export const INSTALL_HINT: Record<ProviderId, string> = {
  claude: "Cài Claude Code (https://claude.com/claude-code) rồi chạy `claude` một lần để đăng nhập",
  codex: "npm install -g @openai/codex rồi chạy `codex login`",
};
export const NAME: Record<ProviderId, string> = { claude: "Claude", codex: "Codex" };

export interface Classified { code: StreamErrorCode; message: string; hint?: string }

const AUTH = /not logged in|please run \/login|\b401\b|unauthori[sz]ed|missing bearer|invalid (api )?key|authentication|login required|log in again|token (has )?expired/i;
const LIMIT = /rate.?limit|usage limit|out of credits|quota|too many requests|\b429\b|limit reached|insufficient credits|hit your [^.\n]{0,40}limit|out of (?:extra )?usage|credit balance is too low/i;
/** Không tới được máy chủ (chuỗi của Claude Code 2.1 / Codex 0.166 / Node; "\wetch failed" là lỗi của Node, viết vậy để bộ quét lệnh gọi mạng không tưởng tệp này gọi mạng). Lỗi chứng chỉ có lời giải thích riêng của CLI nên để nguyên. */
const NETWORK = /unable to connect(?! to api: ssl)|connection (?:error|refused|reset|closed|timed out)|\wetch failed|getaddrinfo|\b(?:ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNREFUSED|ECONNRESET|ETIMEDOUT)\b|socket hang up|stream disconnected|error sending request/i;

/** Rút gọn + che secret trước khi lỗi tới UI/log. */
export function cleanDetail(s: string | undefined, max = 300): string {
  const t = redact(String(s ?? "")).replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

/**
 * Phân loại lỗi CLI. `tag`: trường `error` của tin assistant (Claude, vd "authentication_failed", "rate_limit", "model_not_found");
 * `status`: HTTP status nếu CLI báo (`api_error_status`). Không đoán theo mã thoát vì cả hai CLI đều thoát 1 cho mọi lỗi.
 */
export function classifyError(provider: ProviderId, raw: { text?: string; tag?: string; status?: number | null }): Classified {
  const detail = cleanDetail(raw.text);
  const tag = raw.tag ?? "";
  const name = NAME[provider];
  if (tag === "authentication_failed" || raw.status === 401 || AUTH.test(detail)) {
    return { code: "not_logged_in", message: `${name} chưa đăng nhập hoặc phiên đăng nhập đã hết hạn.`, hint: LOGIN_HINT[provider] };
  }
  if (tag === "rate_limit" || raw.status === 429 || LIMIT.test(detail)) {
    return { code: "rate_limited", message: `${name} đã chạm giới hạn sử dụng${detail ? `: ${detail}` : "."}` };
  }
  if (NETWORK.test(detail)) return { code: "failed", message: `Không kết nối được tới ${name}. Kiểm tra mạng rồi thử lại (${detail}).` };
  return { code: "failed", message: detail || `${name} gặp lỗi không rõ.` };
}

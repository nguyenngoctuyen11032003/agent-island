/**
 * Kiểm địa chỉ Jira (13.4): chỉ https, không user:pass@, không ký tự lạ. Kiểm LẠI trong connector dù mảnh cài đặt đã kiểm.
 * Thuần: không import electron/node (dùng `URL` toàn cục).
 */
export type JiraBase = { ok: true; /** Gốc đã chuẩn hóa, không có "/" cuối, không query/hash. */ base: string; host: string } | { ok: false; reason: string };

// eslint-disable-next-line no-control-regex
const BAD_RAW = /[\s\\\u0000-\u001F\u007F]/;

export function parseJiraBaseUrl(raw: unknown): JiraBase {
  if (typeof raw !== "string") return { ok: false, reason: "empty" };
  const s = raw.trim();
  if (!s) return { ok: false, reason: "empty" };
  if (s.length > 300 || BAD_RAW.test(s)) return { ok: false, reason: "bad_chars" };
  let u: URL;
  try { u = new URL(s); } catch { return { ok: false, reason: "invalid" }; }
  if (u.protocol !== "https:") return { ok: false, reason: "not_https" };
  if (u.username || u.password) return { ok: false, reason: "credentials" };
  if (!u.hostname) return { ok: false, reason: "invalid" };
  const path = u.pathname.replace(/\/+$/, "");
  return { ok: true, base: `${u.origin}${path}`, host: u.host };
}

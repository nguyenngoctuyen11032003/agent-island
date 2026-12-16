/**
 * Trích và kiểm link họp trực tuyến (Teams, Google Meet, Zoom, Webex) từ trường của sự kiện lịch. Thuần.
 * Chỉ nhận https, host đúng whitelist (khớp chính xác hoặc là subdomain thật), không userinfo, không cổng lạ.
 * Main PHẢI gọi lại isAllowedMeetingUrl ngay trước shell.openExternal.
 */

export type MeetingService = "teams" | "meet" | "zoom" | "webex";
export interface MeetingLink { url: string; service: MeetingService }

const MAX_URL = 2048;

const under = (host: string, domain: string) => host === domain || host.endsWith("." + domain);

function serviceOf(u: URL): MeetingService | undefined {
  const h = u.hostname;
  const p = u.pathname.toLowerCase();
  if (h === "meet.google.com") return p.length > 1 ? "meet" : undefined;
  if (under(h, "teams.microsoft.com") || under(h, "teams.live.com")) return "teams";
  if (under(h, "zoom.us") || under(h, "zoomgov.com")) return /^\/(j|my|w|s|wc\/join)\//.test(p) ? "zoom" : undefined;
  if (under(h, "webex.com")) return "webex";
  return undefined;
}

/** Trả dịch vụ nếu URL an toàn để mở; ngược lại undefined. */
export function isAllowedMeetingUrl(raw: string): MeetingService | undefined {
  if (typeof raw !== "string" || !raw || raw.length > MAX_URL) return;
  // Ký tự mà trình phân tích URL tự "sửa" (\ → /, khoảng trắng, ký tự điều khiển): từ chối thay vì đoán.
  if (/[\s\\\u0000-\u001f\u007f]/.test(raw)) return;
  if (!/^https:\/\//i.test(raw)) return;
  let u: URL;
  try { u = new URL(raw); } catch { return; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return;
  return serviceOf(u);
}

/** URL dạng chuẩn hóa (dùng làm giá trị mở). Chỉ gọi sau isAllowedMeetingUrl. */
const canonical = (raw: string) => new URL(raw).href;

/** Link họp đầu tiên hợp lệ, xét các văn bản theo thứ tự ưu tiên. */
export function findMeetingLink(texts: ReadonlyArray<string | undefined>): MeetingLink | undefined {
  for (const text of texts) {
    if (!text) continue;
    const re = /https:\/\/[^\s"'<>()[\]{}|]+/gi;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const url = m[0].replace(/[.,;:!?]+$/, "");
      const service = isAllowedMeetingUrl(url);
      if (service) return { url: canonical(url), service };
    }
  }
  return undefined;
}

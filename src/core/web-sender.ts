/**
 * Thông báo này của TRANG WEB nào? Thuần. Nguồn gốc chỉ lấy từ chỗ trình duyệt tự ghi (sender ID theo trang của Edge,
 * dòng attribution, liên kết mở, một dòng cuối đúng là một miền), KHÔNG lấy từ tiêu đề / nội dung tin.
 */
import { validAumid } from "./app-identity";
import { siteOfHost } from "./web-sites";

const EDGE_PACKAGE = /^microsoft\.microsoftedge(\.[a-z]+)?_8wekyb3d8bbwe$/i;
/**
 * `<gói Edge>!<mã hồ sơ + dấu cách?>https://<trang>/` — mỗi trang một "app" trong cơ sở dữ liệu thông báo của Windows.
 * Ứng dụng web ghi cả địa chỉ khởi động nên có thể thêm đuôi "?…"/"#…".
 */
const PER_SITE = /^([^!]{1,100})!(?:[A-Za-z0-9+/=_-]{1,200} )?https?:\/\/([^/\s]{1,260})\/(?:[?#]\S{0,200})?$/;
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{0,61}[a-z][a-z0-9-]*$|^(?:\d{1,3}\.){3}\d{1,3}$/;
const hostOf = (s: string): string | undefined => {
  const h = s.toLowerCase().replace(/:\d{1,5}$/, "");
  return HOST.test(h) ? h : undefined;
};

/** Sender ID theo trang. KHÔNG phải AUMID mở được (validAumid vẫn từ chối): `hostAumid` là trình duyệt để mở. */
export function parseWebSender(id: unknown): { host: string; hostAumid: string } | undefined {
  if (typeof id !== "string" || id.length > 600) return undefined;
  const m = PER_SITE.exec(id);
  if (!m || !(EDGE_PACKAGE.test(m[1]!) || /^msedge[a-z]*$/i.test(m[1]!))) return undefined;
  const host = hostOf(m[2]!);
  return host ? { host, hostAumid: "MSEdge" } : undefined;
}

/**
 * Mục "!App" của gói Edge bị ẩn (AppListEntry=none): shell trả icon trang giấy trắng và mở không chắc chạy.
 * Đổi sang "MSEdge" cho cả icon lẫn mở app. AUMID khác giữ nguyên.
 */
export function launchAumid(aumid: string): string {
  const [pkg, app, ...rest] = aumid.split("!");
  return !rest.length && app?.toLowerCase() === "app" && EDGE_PACKAGE.test(pkg!) ? "MSEdge" : aumid;
}

const isEdge = (a: string) => /^(msedge|microsoft\.microsoftedge)/i.test(a);
/** Ứng dụng web cài từ trình duyệt (PWA): có tên và icon riêng, không suy trang. */
const isPwa = (a: string) => /\._crx_/i.test(a);
/** "Browser" là Cốc Cốc; hai mã băm là Firefox cài ở chỗ mặc định. */
const BROWSER = /chrome|msedge|microsoftedge|firefox|brave|opera|vivaldi|^browser($|\.)|^(308046b0af4a39cb|e7cf176e110c211b)$/i;

export function isBrowserSender(aumid: string | undefined, app?: string): boolean {
  const a = aumid ?? "";
  if (BROWSER.test(a)) return true;
  // Firefox cài chỗ khác có mã băm khác; Windows không cho AUMID thì còn tên app.
  return (a === "" || /^[0-9a-f]{16}$/i.test(a)) && /^(mozilla )?firefox\b|^(cốc cốc|coc coc)/i.test(app ?? "");
}

/** Cả dòng là một miền (Firefox thêm "via"/"qua" phía trước). */
function domainLine(s: string | undefined): string | undefined {
  const m = /^(?:(?:via|qua)\s+)?([^\s/]+)\/?$/i.exec((s ?? "").trim());
  return m ? hostOf(m[1]!) : undefined;
}

/** Host của phần http(s) đầu tiên trong liên kết mở (Chromium ngăn bằng "|", Firefox xuống dòng). */
function launchHost(s: string | undefined): string | undefined {
  const url = (s ?? "").split(/[|\r\n]/).find((p) => /^https?:\/\//i.test(p));
  if (!url) return undefined;
  try { return hostOf(new URL(url).hostname); } catch { return undefined; }
}

export function originHost(x: { attribution?: string; launch?: string; tail?: string }): string | undefined {
  const named = domainLine(x.attribution) ?? launchHost(x.launch);
  if (named) return named;
  // Dòng cuối do tiến trình đọc đưa lên lẫn với chữ của trang: chỉ tin khi là miền ĐÃ BIẾT.
  const tail = domainLine(x.tail);
  return tail && siteOfHost(tail) ? tail : undefined;
}

/** Bản ghi của cơ sở dữ liệu thông báo Windows (main/win-sender-db.ts). */
export interface SenderRow { sender: string; arrivalMs?: number; attribution?: string; launch?: string; iconUri?: string }
export interface SenderQuery { aumid?: string; app: string; site?: string; tail?: string; at: number }
export interface SenderResult { aumid?: string; site?: string; /** Icon trang Edge đã lưu. */ icon?: { sender: string; uri: string } }

/** Chỉ tra cơ sở dữ liệu khi cần: thiếu AUMID, là trình duyệt, hoặc đã biết là thông báo theo trang (lấy icon). */
export function needsSenderRow(a: Pick<SenderQuery, "aumid" | "app" | "site">): boolean {
  return !!a.site || !a.aumid || (isBrowserSender(a.aumid, a.app) && !isPwa(a.aumid));
}

/** Windows dùng lại Id: bản ghi phải đúng người gửi (không có AUMID thì đúng giờ đến). */
const RECENT_MS = 5 * 60_000;
function sameSender(a: SenderQuery, row: SenderRow, per: ReturnType<typeof parseWebSender>): boolean {
  if (a.site) return per?.host === a.site;
  const sender = per?.hostAumid ?? launchAumid(row.sender);
  if (a.aumid) return sender.toLowerCase() === a.aumid.toLowerCase() || (isEdge(sender) && isEdge(a.aumid));
  return row.arrivalMs === undefined || Math.abs(row.arrivalMs - a.at) <= RECENT_MS;
}

export function resolveWebSender(a: SenderQuery, row?: SenderRow): SenderResult {
  let { aumid, site } = a;
  let icon: SenderResult["icon"];
  const per = row ? parseWebSender(row.sender) : undefined;
  const match = row && sameSender(a, row, per) ? row : undefined;
  if (match && per) {
    site = per.host;
    aumid = per.hostAumid;
    if (match.iconUri) icon = { sender: match.sender, uri: match.iconUri };
  } else if (match && !aumid && validAumid(match.sender)) aumid = launchAumid(match.sender);
  if (!site && isBrowserSender(aumid, a.app) && !isPwa(aumid ?? "")) site = originHost({ attribution: match?.attribution, launch: match?.launch, tail: a.tail });
  return { ...(aumid ? { aumid } : {}), ...(site ? { site } : {}), ...(icon ? { icon } : {}) };
}

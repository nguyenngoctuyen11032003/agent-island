/**
 * Phân tích `island://` (13.2). Chỉ MÔ TẢ hành động mở màn hình; không có đường nào dẫn tới thực thi.
 * Tự phân tích từng ký tự (không dùng `new URL`, vì URL không chuẩn xử lý khác nhau giữa các runtime). Không ném.
 *   island://open/<tab>   island://activity/<id>   island://focus
 */
import { LA_ID_RE, LA_URL_HOSTS, LA_URL_SCHEME, type LaResult, type LaUrlAction, type LaUrlHost } from "./m9-types";

const MAX_LEN = 200;
const TAB_RE = /^[a-z][a-z0-9-]{0,31}$/;
const PREFIX = `${LA_URL_SCHEME}://`;

const bad = (message: string): { ok: false; error: { code: "bad_schema"; message: string; field: string } } => ({ ok: false, error: { code: "bad_schema", message, field: "url" } });

export function parseIslandUrl(url: string): LaResult<LaUrlAction> {
  try {
    if (typeof url !== "string") return bad("URL phải là chuỗi");
    if (url.length > MAX_LEN) return bad("URL quá dài");
    for (let i = 0; i < url.length; i++) {
      const c = url.charCodeAt(i);
      if (c < 0x21 || c > 0x7e) return bad("URL chứa ký tự không được phép"); // điều khiển, khoảng trắng, không phải ASCII
    }
    if (url.slice(0, PREFIX.length).toLowerCase() !== PREFIX) return bad("Chỉ hỗ trợ island://");
    const rest = url.slice(PREFIX.length);
    // Không userinfo, cổng (host), query, fragment, mã hóa %, dấu gạch ngược.
    for (const ch of "?#@%\\") if (rest.includes(ch)) return bad("URL chứa thành phần không được hỗ trợ");
    const segs = rest.split("/");
    if (segs.some((s) => s.length === 0)) return bad("Đường dẫn rỗng hoặc lặp dấu /");
    const host = (segs[0] as string).toLowerCase();
    if (!(LA_URL_HOSTS as readonly string[]).includes(host)) return bad("Đích không được hỗ trợ");
    const args = segs.slice(1);
    const h = host as LaUrlHost;
    if (h === "focus") return args.length === 0 ? { ok: true, value: { host: h } } : bad("focus không nhận tham số");
    if (args.length !== 1) return bad("Số tham số không đúng");
    const arg = args[0] as string;
    if (h === "open") return TAB_RE.test(arg) ? { ok: true, value: { host: h, arg } } : bad("Tên tab không hợp lệ");
    return LA_ID_RE.test(arg) ? { ok: true, value: { host: h, arg } } : bad("Mã activity không hợp lệ");
  } catch {
    return bad("URL không hợp lệ");
  }
}

/**
 * QR thuần: URL https → đường vẽ SVG (một <path>, không dangerouslySetInnerHTML). Không mạng, không lưu.
 * Màu do CSS quyết định (mô-đun tối = currentColor); vùng yên tĩnh 4 mô-đun nằm trong viewBox.
 */
import qrcode from "qrcode-generator";
import { safeHttpsUrl } from "./model";

export const QR_QUIET = 4;
export interface QrShape { size: number; viewBox: string; d: string }

/** Ma trận mô-đun (true = tối). Null nếu dữ liệu quá dài hoặc lỗi. */
export function qrMatrix(text: string): boolean[][] | null {
  try {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
  } catch { return null; }
}

/** Gộp các mô-đun tối liền nhau theo hàng thành một đoạn `M x y h w v1 h-w z` (ngắn hơn nhiều so với từng ô). */
export function qrPath(m: boolean[][]): QrShape {
  const n = m.length;
  const parts: string[] = [];
  for (let r = 0; r < n; r++) {
    const row = m[r]!;
    let c = 0;
    while (c < n) {
      if (!row[c]) { c++; continue; }
      let e = c;
      while (e < n && row[e]) e++;
      parts.push(`M${c + QR_QUIET} ${r + QR_QUIET}h${e - c}v1h-${e - c}z`);
      c = e;
    }
  }
  const full = n + QR_QUIET * 2;
  return { size: n, viewBox: `0 0 ${full} ${full}`, d: parts.join("") };
}

/** Từ URL (chỉ https) → hình QR, hoặc null (không vẽ QR cho http trần/địa chỉ lạ: thà không có còn hơn QR dẫn tới kênh không mã hóa). */
export function qrForUrl(url: string | undefined): QrShape | null {
  const safe = safeHttpsUrl(url);
  if (!safe) return null;
  const m = qrMatrix(safe);
  return m ? qrPath(m) : null;
}

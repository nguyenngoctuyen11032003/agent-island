// Phần đường dẫn của Shelf cần node:path (chỉ main/test; src/core biên dịch cả cho renderer nên không đặt ở đó). Chặn thoát khỏi thư mục bản sao.
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { classifyPath, isValidId, safeFileName, sanitizePaths, SHELF_COPY_DIRNAME, SHELF_MAX_ITEMS, type PathKind, type SanitizedPaths } from "../../core/shelf-core";

/** Phân loại/kiểm đường dẫn theo nền tảng đang chạy (lõi thuần không đọc process). */
export const classify = (p: string): PathKind => classifyPath(p, process.platform);
export const sanitize = (raw: unknown, max = SHELF_MAX_ITEMS): SanitizedPaths => sanitizePaths(raw, max, process.platform);

/** `p` nằm BÊN TRONG `root` (không tính chính `root`), sau khi chuẩn hóa `..`; so sánh không phân biệt hoa/thường trên Windows. */
export function isInside(root: string, p: string): boolean {
  const rel = relative(resolve(root), resolve(p));
  return rel !== "" && rel.split(/[\\/]/)[0] !== ".." && !isAbsolute(rel);
}

/** Thư mục gốc bản sao hợp lệ: đúng tên `shelf-copies` (lưới an toàn: không bao giờ dọn một thư mục lạ). */
export function isCopyRoot(root: string | null | undefined): root is string {
  return !!root && basename(resolve(root)).toLowerCase() === SHELF_COPY_DIRNAME;
}

/** Thư mục chứa bản sao của một mục: <gốc>/<id>. null nếu id không an toàn. */
export function copyDirFor(root: string, id: string): string | null {
  return isValidId(id) ? join(resolve(root), id) : null;
}

/** Đường dẫn bản sao: <gốc>/<id>/<tên-an-toàn>. Mỗi mục một thư mục riêng nên không bao giờ đè nhau và giữ nguyên tên gốc khi kéo ra. */
export function copyPathFor(root: string, id: string, name: string): string | null {
  const dir = copyDirFor(root, id);
  return dir ? join(dir, safeFileName(name)) : null;
}

/** Đường dẫn đã lưu có đúng dạng <gốc>/<id>/<một tệp> không (chống tệp shelf.json bị sửa trỏ ra ngoài). */
export function isOwnCopyPath(root: string, id: string, p: string): boolean {
  const dir = copyDirFor(root, id);
  return !!dir && isInside(dir, p) && resolve(dirname(p)) === dir;
}

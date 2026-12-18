/**
 * Bản portable (zip) và cập nhật — hàm THUẦN (fs truyền vào, không import electron).
 *
 * Nhận biết "đang chạy bản portable" KHÔNG dùng registry: cấu hình đóng gói (packaging/portable/electron-builder.portable.yml)
 * ghi tệp đánh dấu `portable.marker` cạnh `Agent Island.exe` trong zip. Bản cài NSIS không có tệp này, nhưng có
 * `Uninstall Agent Island.exe`. Quy tắc: portable ⇔ đã đóng gói + có tệp đánh dấu + KHÔNG có trình gỡ cài cạnh exe
 * (giải nén zip đè lên thư mục đã cài thì thực chất là bản cài: vẫn dùng luồng bộ cài).
 *
 * Bản portable vẫn kiểm bản mới theo đúng luật riêng tư, nhưng KHÔNG tải/chạy bộ cài NSIS (sẽ cài thêm một bản cạnh bản
 * portable). Thay vào đó app mở trang Release của đúng phiên bản (URL https dựng từ hằng, không nhận gì từ người dùng/mạng
 * ngoài số phiên bản đã qua kiểm semver). Người dùng tự tải zip, so SHA-256 trong SHA256SUMS và giải nén đè.
 */

/** Tệp đánh dấu do packaging/portable ghi cạnh .exe. */
export const PORTABLE_MARKER = "portable.marker";
/** Trình gỡ do NSIS sinh ra: `Uninstall ${productName}.exe`. */
export const NSIS_UNINSTALLER = "Uninstall Agent Island.exe";

export interface PortableProbe {
  /** `app.isPackaged`: bản dev (npm start) không bao giờ là portable. */
  packaged: boolean;
  /** Thư mục chứa `Agent Island.exe` đang chạy (dirname(process.execPath)). */
  exeDir: string;
  /** Có tệp (tên) này trong exeDir không. */
  hasFile(name: string): boolean;
}

export function detectPortable(p: PortableProbe): boolean {
  if (!p.packaged) return false;
  try {
    return p.hasFile(PORTABLE_MARKER) && !p.hasFile(NSIS_UNINSTALLER);
  } catch {
    return false; // không đọc được thư mục: chọn hành vi bảo thủ cũ (bản cài)
  }
}

/** Tên tệp của tài sản Release. PHẢI khớp `win.artifactName` của packaging/portable và `nsis.artifactName` (kiểm bằng test). */
export const portableAssetName = (version: string): string => `Agent-Island-Portable-${version}-win-x64.zip`;
export const installerAssetName = (version: string): string => `Agent-Island-Setup-${version}.exe`;
export const PORTABLE_ASSET_RE = /^Agent-Island-Portable-.+-win-x64\.zip$/;
export const isPortableAssetName = (name: string): boolean => PORTABLE_ASSET_RE.test(name);

const SEMVER = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z][0-9A-Za-z.-]{0,40})?$/;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** Thẻ phát hành của một phiên bản: workflow tạo Release từ tag `v<version>`. */
export const releaseTag = (version: string): string => `v${version}`;

/**
 * Trang Release của `version` trên kho suy từ địa chỉ feed (`https://github.com/<chủ>/<kho>/releases/…`).
 * Trả null nếu feed không phải GitHub https hoặc số phiên bản không phải semver: khi đó KHÔNG mở gì cả.
 */
export function portableReleasePageUrl(feedUrl: string, version: string): string | null {
  if (!SEMVER.test(version)) return null;
  let u: URL;
  try { u = new URL(feedUrl); } catch { return null; }
  if (u.protocol !== "https:" || u.hostname !== "github.com" || u.port !== "" || u.username !== "" || u.password !== "") return null;
  const m = /^\/([^/]+)\/([^/]+)\/releases(?:\/|$)/.exec(u.pathname);
  if (!m || !SLUG.test(m[1]!) || !SLUG.test(m[2]!)) return null;
  return `https://github.com/${m[1]}/${m[2]}/releases/tag/${releaseTag(version)}`;
}

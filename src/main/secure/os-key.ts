/**
 * Khóa os_crypt của Chromium (`<userData>/Local State`), chỉ ĐỌC. Trên Windows safeStorage = AES-256-GCM bằng khóa này, còn khóa thì do DPAPI CurrentUser bọc.
 * Cùng một người dùng có thể có NHIỀU `Local State` cho cùng một ~/.agent-island: app được mở từ trong một ứng dụng MSIX (ví dụ Claude Desktop) thấy
 * %APPDATA% ảo riêng ở `%LOCALAPPDATA%\Packages\<gói>\LocalCache\Roaming`. Không import electron.
 */
import { createDecipheriv } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Thư mục người dùng đặt bản sao `Local State` cũ (từ bản sao lưu) vào để app tự cứu dữ liệu. */
export const KEY_RESCUE_DIR = "key-rescue";

/** Mở blob safeStorage ("v10" + nonce 12 + dữ liệu + tag 16). undefined = sai khóa/không đúng định dạng. */
export function openOsCrypt(key: Buffer, blob: Buffer): string | undefined {
  if (key.length !== 32 || blob.length < 3 + 12 + 16 || blob.subarray(0, 3).toString("latin1") !== "v10") return undefined;
  try {
    const d = createDecipheriv("aes-256-gcm", key, blob.subarray(3, 15));
    d.setAuthTag(blob.subarray(blob.length - 16));
    return Buffer.concat([d.update(blob.subarray(15, blob.length - 16)), d.final()]).toString("utf8");
  } catch { return undefined; }
}

/** Khóa os_crypt CÒN BỌC bằng DPAPI trong một tệp `Local State` (base64), hoặc undefined. */
export function readOsKeyBlob(file: string): string | undefined {
  try {
    if (statSync(file).size > 4 << 20) return undefined;
    const enc = (JSON.parse(readFileSync(file, "utf8")) as { os_crypt?: { encrypted_key?: unknown } }).os_crypt?.encrypted_key;
    const b = typeof enc === "string" ? Buffer.from(enc, "base64") : Buffer.alloc(0);
    return b.length > 5 && b.subarray(0, 5).toString("latin1") === "DPAPI" ? b.subarray(5).toString("base64") : undefined;
  } catch { return undefined; }
}

const list = (dir: string): string[] => { try { return readdirSync(dir); } catch { return []; } };

/** Các `Local State` khác của chính app này: view ảo của các gói MSIX + bản người dùng đặt vào `key-rescue`. Không đệ quy, không ném. */
export function localStateFiles(o: { dataDir: string; packagesDir: string | undefined; appName: string }): string[] {
  const out: string[] = [];
  if (o.packagesDir) for (const p of list(o.packagesDir)) {
    const f = join(o.packagesDir, p, "LocalCache", "Roaming", o.appName, "Local State");
    if (existsSync(f)) out.push(f);
  }
  const rescue = join(o.dataDir, KEY_RESCUE_DIR);
  for (const n of list(rescue).slice(0, 50)) { const f = join(rescue, n); try { if (statSync(f).isFile()) out.push(f); } catch { /* bỏ qua */ } }
  return out;
}

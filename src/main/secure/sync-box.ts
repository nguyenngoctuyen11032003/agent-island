/**
 * Hộp mã hóa ĐỒNG BỘ cho các kho mà lõi dùng đồng bộ sâu (kho bí mật Live Activity: webhook/connector đọc bí mật trong hàm đồng bộ; lịch sử clipboard
 * lưu khi thoát app). safeStorage đồng bộ sắp bị gỡ (Electron 46) và bản Async trả Promise, nên:
 *  - GHI: mã hóa bằng khóa dữ liệu của `Vault` (AES-256-GCM đồng bộ, khóa được DPAPI bảo vệ qua safeStorage Async) → chuỗi `AIENC1:…`.
 *  - ĐỌC: nhận dạng mới (`AIENC1:`, đồng bộ) và dạng CŨ (blob safeStorage đã lưu bằng bản đồng bộ): các blob cũ được giải mã MỘT lần lúc khởi động bằng
 *    `seal` (Async) vào một bảng nhớ (`prime`), sau đó `decrypt` đồng bộ tra bảng. Blob cũ không giải mã được (khác tài khoản Windows) → `decrypt` ném lỗi
 *    như trước (người gọi đã xử lý: "chưa lưu bí mật").
 * Bảng nhớ chỉ giữ văn bản rõ trong RAM của tiến trình (đúng thứ các connector/clip đang cầm khi dùng), không bao giờ ghi ra đĩa/log.
 * Không import electron.
 */
import type { Seal } from "./seal";
import { ENC_PREFIX, type Vault } from "./vault";

export interface SyncBox {
  /** Khóa dữ liệu đang hoạt động (DPAPI khả dụng + khóa đã mở). Không thì: không lưu gì (như khi safeStorage không khả dụng). */
  available(): boolean;
  /** Mã hóa → `AIENC1:…`. Ném nếu không khả dụng. */
  encrypt(s: string): string;
  /** Mở dạng mới (đồng bộ) hoặc dạng cũ đã `prime`. Ném nếu không mở được. */
  decrypt(blob: string | Buffer): string;
  /** Giải mã trước các blob cũ (base64 của buffer safeStorage). Lỗi từng blob bị bỏ qua. Trả số blob mở được. */
  prime(legacyBase64Blobs: Iterable<string>): Promise<number>;
}

const asText = (b: string | Buffer): string => (typeof b === "string" ? b : b.toString("utf8"));
const asKey = (b: string | Buffer): string => (typeof b === "string" ? b : b.toString("base64"));

export function createSyncBox(d: { seal: Seal; vault: () => Vault | undefined }): SyncBox {
  const memo = new Map<string, string>();
  return {
    available: () => d.vault()?.active() === true,
    encrypt(s) {
      const v = d.vault();
      if (!v || !v.active()) throw new Error("kho khóa không khả dụng");
      return v.encode(s);
    },
    decrypt(blob) {
      const head = typeof blob === "string" ? blob.slice(0, ENC_PREFIX.length) : blob.subarray(0, ENC_PREFIX.length).toString("utf8");
      if (head === ENC_PREFIX) {
        const v = d.vault();
        if (!v) throw new Error("khóa dữ liệu chưa sẵn sàng");
        return v.decode(asText(blob));
      }
      const hit = memo.get(asKey(blob));
      if (hit === undefined) throw new Error("không giải mã được");
      return hit;
    },
    async prime(blobs) {
      let n = 0;
      for (const b64 of blobs) {
        if (typeof b64 !== "string" || b64.startsWith(ENC_PREFIX) || memo.has(b64)) continue;
        try { memo.set(b64, await d.seal.openBuffer(Buffer.from(b64, "base64"))); n++; } catch { /* khác tài khoản/hỏng: để decrypt ném lỗi */ }
      }
      return n;
    },
  };
}

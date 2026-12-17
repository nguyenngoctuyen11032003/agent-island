/**
 * Kho bí mật của connector (mật khẩu OBS, token Home Assistant/Jira/Linear, bí mật webhook): hiện thực `LaSecretStore`.
 *  - Mã hóa bằng SecretBox truyền vào (Electron safeStorage ở bản chạy thật). `available()` false → KHÔNG lưu (ném lỗi rõ ràng),
 *    không bao giờ ghi rõ ra đĩa.
 *  - Khóa chỉ dạng `la.<connector>.<tên>`. Không bao giờ log giá trị.
 *  - Tệp JSON riêng (đường dẫn tiêm vào), ghi nguyên tử tmp+rename, quyền 0600 khi có thể.
 * Không import electron.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { LA_CONNECTOR_IDS, type LaSecretStore } from "../../core/m9-types";

/** Mã hóa cục bộ. Chấp nhận cả kiểu trả Buffer (clip) lẫn chuỗi (calendar). */
export interface LaSecretBox {
  available(): boolean;
  encrypt(s: string): Buffer | string;
  decrypt(b: Buffer | string): string;
}

export const LA_SECRET_VALUE_MAX = 4096;
const KEY_RE = new RegExp(`^la\\.(${LA_CONNECTOR_IDS.join("|")})\\.[A-Za-z0-9_-]{1,64}$`);
export const isLaSecretKey = (k: unknown): k is string => typeof k === "string" && k.length <= 100 && KEY_RE.test(k);

export class LaSecretError extends Error {
  constructor(public readonly reason: "encryption-unavailable" | "bad-key" | "bad-value" | "write-failed") {
    super(reason === "encryption-unavailable" ? "Windows không có kho mã hóa (safeStorage): không thể lưu bí mật"
      : reason === "bad-key" ? "Khóa bí mật không hợp lệ"
        : reason === "bad-value" ? "Giá trị bí mật không hợp lệ"
          : "Không ghi được tệp bí mật");
    this.name = "LaSecretError";
  }
}

interface FileShape { v: 1; items: Record<string, { k: "b" | "s"; d: string }> }

export function createLaSecretStore(box: LaSecretBox, file?: string): LaSecretStore {
  let data: FileShape = { v: 1, items: {} };
  if (file && existsSync(file)) {
    try {
      const j = JSON.parse(readFileSync(file, "utf8")) as Partial<FileShape>;
      if (j && typeof j === "object" && j.items && typeof j.items === "object") {
        for (const [k, e] of Object.entries(j.items)) if (isLaSecretKey(k) && e && typeof e.d === "string" && (e.k === "b" || e.k === "s")) data.items[k] = { k: e.k, d: e.d };
      }
    } catch { data = { v: 1, items: {} }; }
  }
  const persist = (): void => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      renameSync(tmp, file);
    } catch {
      try { unlinkSync(tmp); } catch { /* không có */ }
      throw new LaSecretError("write-failed");
    }
  };
  const avail = (): boolean => { try { return box.available() === true; } catch { return false; } };

  return {
    available: avail,
    get(key) {
      if (!isLaSecretKey(key)) return undefined;
      const e = data.items[key];
      if (!e || !avail()) return undefined;
      try { return box.decrypt(e.k === "b" ? Buffer.from(e.d, "base64") : e.d); } catch { return undefined; }
    },
    set(key, value) {
      if (!isLaSecretKey(key)) throw new LaSecretError("bad-key");
      if (typeof value !== "string" || value.length === 0 || value.length > LA_SECRET_VALUE_MAX) throw new LaSecretError("bad-value");
      if (!avail()) throw new LaSecretError("encryption-unavailable");
      let enc: Buffer | string;
      try { enc = box.encrypt(value); } catch { throw new LaSecretError("encryption-unavailable"); }
      const prev = data.items[key];
      data.items[key] = typeof enc === "string" ? { k: "s", d: enc } : { k: "b", d: Buffer.from(enc).toString("base64") };
      try { persist(); } catch (e) { if (prev) data.items[key] = prev; else delete data.items[key]; throw e; }
    },
    delete(key) {
      if (!isLaSecretKey(key) || !(key in data.items)) return;
      delete data.items[key];
      persist();
    },
  };
}

/** Kho "không khả dụng": mọi lần lưu ném lỗi, đọc trả undefined (dùng khi người tích hợp chưa cắm SecretBox). */
export const unavailableSecretStore: LaSecretStore = createLaSecretStore({ available: () => false, encrypt: () => "", decrypt: () => "" });

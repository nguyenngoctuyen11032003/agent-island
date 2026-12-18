// safeStorage GIẢ có CẢ HAI bản (đồng bộ cũ + Async mới), cùng một định dạng blob: dùng để kiểm "dữ liệu mã hóa bằng bản đồng bộ
// giải mã được bằng bản Async". `user` khác nhau = hai tài khoản Windows khác nhau (khóa DPAPI khác nhau).
import { createCipheriv, createDecipheriv, createHash } from "node:crypto";
import type { SafeStorageBackend } from "../../src/main/secure/seal";

export interface FakeSafeStorage extends SafeStorageBackend {
  encryptString(s: string): Buffer;
  decryptString(b: Buffer): string;
  isEncryptionAvailable(): boolean;
  calls: { sync: number; async: number };
  available: boolean;
  /** Mô phỏng "khóa đã xoay": decrypt Async báo shouldReEncrypt. */
  stale: boolean;
}

export function fakeSafeStorage(user = "alice", o: { available?: boolean } = {}): FakeSafeStorage {
  const key = createHash("sha256").update(`dpapi:${user}`).digest();
  const enc = (s: string): Buffer => {
    const iv = createHash("sha256").update(`iv:${s.length}:${s.slice(0, 8)}`).digest().subarray(0, 12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    const ct = Buffer.concat([c.update(s, "utf8"), c.final()]);
    return Buffer.concat([Buffer.from("v10"), iv, c.getAuthTag(), ct]); // giống tiền tố "v10" của DPAPI/OSCrypt
  };
  const dec = (b: Buffer): string => {
    if (b.subarray(0, 3).toString() !== "v10") throw new Error("không phải blob safeStorage");
    const d = createDecipheriv("aes-256-gcm", key, b.subarray(3, 15));
    d.setAuthTag(b.subarray(15, 31));
    return Buffer.concat([d.update(b.subarray(31)), d.final()]).toString("utf8");
  };
  const calls = { sync: 0, async: 0 };
  const f: FakeSafeStorage = {
    calls, available: o.available ?? true, stale: false,
    encryptString: (s) => { calls.sync++; return enc(s); },
    decryptString: (b) => { calls.sync++; return dec(b); },
    isEncryptionAvailable: () => f.available,
    isAsyncEncryptionAvailable: async () => f.available,
    encryptStringAsync: async (s) => { calls.async++; if (!f.available) throw new Error("không khả dụng"); return enc(s); },
    decryptStringAsync: async (b) => { calls.async++; if (!f.available) throw new Error("không khả dụng"); return { result: dec(b), shouldReEncrypt: f.stale }; },
  };
  return f;
}

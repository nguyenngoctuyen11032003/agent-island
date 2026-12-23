// Mã hóa theo cột cho hộp thư (NOTES/inbox-design.md mục 9). KHÔNG import electron: safeStorage đi qua KeyWrapper tiêm vào.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { writeJsonAtomic } from "../safe-fs";

/** Bọc/mở DEK. Bản thật: `secure/seal.ts` (safeStorage Async, base64). Test: bản giả (đồng bộ hay Promise đều được). */
export interface KeyWrapper {
  available(): boolean | Promise<boolean>;
  wrap(secret: string): string | Promise<string>;
  unwrap(blob: string): string | Promise<string>;
}

/** Không đọc được khóa (unwrap lỗi, file hỏng). Store xử lý: đổi tên DB cũ .orphan-*, tạo khóa + DB mới. */
export class KeyUnavailableError extends Error {
  constructor(msg: string) { super(msg); this.name = "KeyUnavailableError"; }
}
/** Tệp khóa CÓ nhưng lúc này không đọc được (diệt virus, sao lưu đang giữ): không phải mất khóa, tuyệt đối không bỏ DB cũ. */
export class KeyBusyError extends Error {
  constructor() { super("inbox.key đang bị giữ"); this.name = "KeyBusyError"; }
}
/** Blob hỏng/giả mạo/sai AAD/sai khóa. Thông điệp KHÔNG chứa dữ liệu. */
export class DecryptError extends Error {
  constructor(msg = "không giải mã được") { super(msg); this.name = "DecryptError"; }
}

export interface KeyMaterial { dek: Buffer; keyId: number }
interface KeyFileJson { v: 1; keyId: number; wrapped: string }

const BLOB_VER = 0x01;
const NONCE = 12;
const TAG = 16;

export function randomKey(keyId = 1): KeyMaterial {
  return { dek: randomBytes(32), keyId };
}

const RETRIES = 3;
const pause = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });
/** Thử lại vài lần, giãn cách tăng dần: lỗi thoáng qua không được biến thành "mất hộp thư". */
async function retry<T>(fn: () => T | Promise<T>): Promise<T> {
  for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= RETRIES - 1) throw e; await pause(60 * 4 ** i); } }
}

/** Đọc inbox.key. Không có file ⇒ null. Đang bị giữ ⇒ KeyBusyError. File hỏng / unwrap lỗi / DEK sai độ dài ⇒ KeyUnavailableError. */
export async function readKeyFile(path: string, wrapper: KeyWrapper, read: (p: string) => string = (p) => readFileSync(p, "utf8")): Promise<KeyMaterial | null> {
  if (!existsSync(path)) return null;
  let text: string;
  try { text = await retry(() => read(path)); } catch { throw new KeyBusyError(); }
  let j: KeyFileJson;
  try {
    j = JSON.parse(text) as KeyFileJson;
  } catch {
    throw new KeyUnavailableError("inbox.key hỏng");
  }
  if (!j || j.v !== 1 || typeof j.wrapped !== "string" || !Number.isInteger(j.keyId)) throw new KeyUnavailableError("inbox.key sai định dạng");
  let b64: string;
  try {
    b64 = await retry(() => wrapper.unwrap(j.wrapped));
  } catch {
    throw new KeyUnavailableError("không mở được khóa hộp thư trên tài khoản này");
  }
  const dek = Buffer.from(b64, "base64");
  if (dek.length !== 32) throw new KeyUnavailableError("DEK sai độ dài");
  return { dek, keyId: j.keyId };
}

/** Tạo DEK mới và ghi nguyên tử (tmp + fsync + rename). Không `.bak`: xóa hộp thư là hủy khóa, không được còn bản nào nằm lại. */
export async function createKeyFile(path: string, wrapper: KeyWrapper, keyId = 1): Promise<KeyMaterial> {
  const km = randomKey(keyId);
  const body: KeyFileJson = { v: 1, keyId, wrapped: await wrapper.wrap(km.dek.toString("base64")) };
  writeJsonAtomic(path, body, { mode: 0o600, backup: false });
  return km;
}

export function deleteKeyFile(path: string): void {
  for (const p of [path, path + ".tmp"]) { try { unlinkSync(p); } catch { /* không có */ } }
}

/** AAD gắn blob với đúng bảng/cột/hàng: tráo blob giữa hàng hoặc cột ⇒ giải mã lỗi. */
export function aadFor(table: string, column: string, rowId: string): string {
  return `${table}.${column}|${rowId}|v1`;
}

export type HmacPurpose = "dedupe" | "sender" | "conv" | "id";

/** Khóa phụ = HKDF(DEK, salt, "inbox-<mục đích>"). seal/open AES-256-GCM; hmac → 32 hex. */
export class InboxCipher {
  private readonly kEnc: Buffer;
  private readonly kMac = new Map<HmacPurpose, Buffer>();
  readonly keyId: number;

  constructor(km: KeyMaterial, salt: string) {
    this.keyId = km.keyId & 0xff;
    const derive = (info: string) => Buffer.from(hkdfSync("sha256", km.dek, Buffer.from(salt, "utf8"), Buffer.from(info, "utf8"), 32));
    this.kEnc = derive("inbox-enc");
    for (const p of ["dedupe", "sender", "conv", "id"] as const) this.kMac.set(p, derive(`inbox-${p}`));
  }

  seal(aad: string, plaintext: string): Uint8Array {
    const nonce = randomBytes(NONCE);
    const c = createCipheriv("aes-256-gcm", this.kEnc, nonce);
    c.setAAD(Buffer.from(aad, "utf8"));
    const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
    return new Uint8Array(Buffer.concat([Buffer.from([BLOB_VER, this.keyId]), nonce, ct, c.getAuthTag()]));
  }

  open(aad: string, blob: Uint8Array): string {
    const b = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
    if (b.length < 2 + NONCE + TAG || b[0] !== BLOB_VER) throw new DecryptError();
    if (b[1] !== this.keyId) throw new DecryptError("blob của khóa khác");
    try {
      const d = createDecipheriv("aes-256-gcm", this.kEnc, b.subarray(2, 2 + NONCE));
      d.setAAD(Buffer.from(aad, "utf8"));
      d.setAuthTag(b.subarray(b.length - TAG));
      return Buffer.concat([d.update(b.subarray(2 + NONCE, b.length - TAG)), d.final()]).toString("utf8");
    } catch {
      throw new DecryptError();
    }
  }

  hmac(purpose: HmacPurpose, s: string): string {
    return createHmac("sha256", this.kMac.get(purpose)!).update(s, "utf8").digest("hex").slice(0, 32);
  }

  /** Xóa khóa khỏi RAM (gọi khi wipe/đóng). */
  dispose(): void {
    this.kEnc.fill(0);
    for (const k of this.kMac.values()) k.fill(0);
  }
}

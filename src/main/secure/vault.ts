/**
 * Mã hóa nghỉ cho kho dữ liệu người dùng (`sessions.json`, `conversations.json`, …): "khóa dữ liệu" (DEK) + AES-256-GCM.
 *
 * VÌ SAO KHÔNG gọi safeStorage mỗi lần ghi: `sessions.json` ghi mỗi ≤5 giây, kho hội thoại ghi mỗi ~400 ms khi đang stream, và còn các đường ghi
 * ĐỒNG BỘ không thể chờ (đẩy dữ liệu khi lỗi chưa bắt `onFatalFlush`, `before-quit`). safeStorage đồng bộ sắp bị gỡ (Electron 46), bản Async trả
 * Promise ⇒ ghi bất đồng bộ làm đảo thứ tự ghi, mất bản cuối khi thoát. Thay vào đó (cùng mẫu hộp thư `inbox/crypto.ts`):
 *   1. Lúc khởi động, MỘT lần: mở DEK (32 byte ngẫu nhiên) bằng `seal.open` (DPAPI, Async) từ tệp `vault.key` — hoặc tạo mới + `seal.seal`.
 *   2. Mọi lần ghi/đọc sau đó dùng AES-256-GCM của Node: ĐỒNG BỘ, ~0,3 ms/130 KB, không chặn luồng chính đáng kể, thứ tự ghi y như cũ
 *      (vẫn là `writeJsonAtomic`: tmp → fsync → rename, đã có test mất điện).
 * Độ bảo vệ ngang DPAPI: ai không đăng nhập đúng tài khoản Windows thì không mở được DEK.
 *
 * Định dạng tệp: `AIENC1:` + base64( nonce(12) ‖ tag(16) ‖ ciphertext ). Văn bản gốc là JSON (không bao giờ bắt đầu bằng `AIENC1:`) nên phân biệt được
 * tuyệt đối với tệp chữ thường cũ. `vault.key`: JSON `{ "v": 1, "wrapped": "<base64 blob safeStorage của DEK dạng base64>" }`, ghi nguyên tử + `.bak`.
 *
 * AN TOÀN DỮ LIỆU:
 *  - DPAPI không khả dụng → trạng thái `unavailable`: KHÔNG mã hóa (ghi chữ thường như trước khi có tính năng này), KHÔNG đụng `vault.key`.
 *  - Không mở được DEK (khác tài khoản Windows/khóa hỏng) → `vault.key` được GIỮ NGUYÊN dưới tên `vault.key.unreadable-<ts>` rồi tạo DEK mới; các tệp
 *    mã hóa bằng DEK cũ bị `safe-fs` đổi tên `.unreadable-<ts>` khi đọc (không xóa, không ghi đè). Đăng nhập lại đúng tài khoản + đổi tên hai tệp là cứu được.
 *  - Ghi `vault.key` thất bại → `unavailable` (không bao giờ mã hóa bằng một khóa không lưu được).
 *  - Nếu `vault.key` bị xóa lúc app đang chạy (ví dụ "Xóa dữ liệu"), lần ghi kế tiếp ghi lại nó từ bản trong bộ nhớ.
 * Không import electron.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readJsonSafe, writeJsonAtomic, nodeOps, type FileCodec, type SafeFsOps } from "../safe-fs";
import type { Seal } from "./seal";

export const ENC_PREFIX = "AIENC1:";
const AAD = Buffer.from("agent-island:data:v1", "utf8");
const NONCE = 12;
const TAG = 16;

export type VaultState = "pending" | "ready" | "unavailable";

export class VaultError extends Error {
  constructor(msg = "không giải mã được") { super(msg); this.name = "VaultError"; }
}

/** Mã hóa văn bản bằng DEK 32 byte. Mỗi lần một nonce ngẫu nhiên mới. */
export function encryptText(dek: Buffer, text: string, rnd: (n: number) => Buffer = randomBytes): string {
  const nonce = rnd(NONCE);
  const c = createCipheriv("aes-256-gcm", dek, nonce);
  c.setAAD(AAD);
  const ct = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return ENC_PREFIX + Buffer.concat([nonce, c.getAuthTag(), ct]).toString("base64");
}

/** Giải mã `AIENC1:…`. Ném `VaultError` nếu sai khóa/bị sửa/cụt. */
export function decryptText(dek: Buffer, raw: string): string {
  if (!raw.startsWith(ENC_PREFIX)) throw new VaultError("không phải dữ liệu mã hóa");
  const b = Buffer.from(raw.slice(ENC_PREFIX.length).trim(), "base64");
  if (b.length < NONCE + TAG) throw new VaultError("dữ liệu mã hóa bị cụt");
  try {
    const d = createDecipheriv("aes-256-gcm", dek, b.subarray(0, NONCE));
    d.setAAD(AAD);
    d.setAuthTag(b.subarray(NONCE, NONCE + TAG));
    return Buffer.concat([d.update(b.subarray(NONCE + TAG)), d.final()]).toString("utf8");
  } catch { throw new VaultError(); }
}

export interface VaultOptions {
  seal: Seal;
  /** Đường dẫn `vault.key`. */
  keyFile: string;
  fs?: SafeFsOps;
  now?: () => number;
  random?: (n: number) => Buffer;
  log?: (m: string) => void;
}

interface KeyFile { v: 1; wrapped: string }
const keyShape = (v: unknown): KeyFile | undefined => {
  const o = v as Partial<KeyFile> | null;
  return o && typeof o === "object" && o.v === 1 && typeof o.wrapped === "string" && o.wrapped.length > 0 ? { v: 1, wrapped: o.wrapped } : undefined;
};

export class Vault {
  private dek: Buffer | undefined;
  private wrapped = "";
  private st: VaultState = "pending";
  private lastKeyCheck = 0;

  /** Cách DEK đã có: "existing" = mở từ vault.key; "created" = tạo mới (lần đầu); "replaced" = vault.key cũ không mở được nên đã giữ lại và tạo mới. */
  origin: "existing" | "created" | "replaced" | "none" = "none";

  constructor(private readonly o: VaultOptions) {}

  get state(): VaultState { return this.st; }
  active(): boolean { return this.st === "ready" && !!this.dek; }
  private get fs(): SafeFsOps { return this.o.fs ?? nodeOps; }
  private now(): number { return (this.o.now ?? Date.now)(); }
  private log(m: string): void { try { this.o.log?.(m); } catch { /* idem */ } }

  /** Mở/tạo DEK. Gọi một lần sau `app.whenReady`, TRƯỚC khi nạp kho dữ liệu. Không bao giờ ném. */
  async init(): Promise<VaultState> {
    if (this.st !== "pending") return this.st;
    try {
      if (!(await this.o.seal.available())) { this.st = "unavailable"; this.log("kho khóa Windows không khả dụng: dữ liệu giữ dạng chữ thường"); return this.st; }
      const r = readJsonSafe<KeyFile>(this.o.keyFile, { label: "vault-key", shape: keyShape, fs: this.fs });
      if (r.value) {
        try {
          const { text, stale } = await this.o.seal.openEx(r.value.wrapped);
          const dek = Buffer.from(text, "base64");
          if (dek.length !== 32) throw new VaultError("DEK sai độ dài");
          this.dek = dek; this.wrapped = r.value.wrapped; this.st = "ready"; this.origin = "existing";
          if (stale) { try { await this.persistKey(await this.o.seal.seal(text)); } catch { /* giữ khóa cũ, lần sau thử lại */ } }
          return this.st;
        } catch {
          // Không mở được (khác tài khoản Windows / blob hỏng): GIỮ NGUYÊN khóa cũ để cứu sau, rồi tạo khóa mới.
          this.preserveOldKey();
          this.origin = "replaced";
        }
      } else this.origin = "created";
      const dek = (this.o.random ?? randomBytes)(32);
      const wrapped = await this.o.seal.seal(dek.toString("base64"));
      await this.persistKey(wrapped);
      this.dek = dek; this.wrapped = wrapped; this.st = "ready";
      return this.st;
    } catch (e) {
      this.dek = undefined; this.st = "unavailable";
      this.log(`không khởi tạo được khóa dữ liệu (${e instanceof Error ? e.name : "lỗi"}): dữ liệu giữ dạng chữ thường`);
      return this.st;
    }
  }

  private preserveOldKey(): void {
    const f = this.o.keyFile;
    try {
      const ops = this.fs;
      if (ops.existsSync(f)) ops.renameSync(f, `${f}.unreadable-${this.now()}`);
      if (ops.existsSync(`${f}.bak`)) ops.renameSync(`${f}.bak`, `${f}.bak.unreadable-${this.now()}`);
    } catch { /* không đổi tên được: persistKey sẽ ghi đè file chính nhưng .bak/.unreadable giữ lại; chấp nhận */ }
  }

  private async persistKey(wrapped: string): Promise<void> {
    writeJsonAtomic(this.o.keyFile, { v: 1, wrapped } satisfies KeyFile, { mode: 0o600, fs: this.fs, backup: true });
    this.wrapped = wrapped;
  }

  /** `vault.key` bị xóa khi app đang chạy → ghi lại từ bản trong bộ nhớ (kiểm tối đa 1 lần/giây). */
  private ensureKeyFile(): void {
    const t = this.now();
    if (t - this.lastKeyCheck < 1000) return;
    this.lastKeyCheck = t;
    try { if (!this.fs.existsSync(this.o.keyFile)) writeJsonAtomic(this.o.keyFile, { v: 1, wrapped: this.wrapped } satisfies KeyFile, { mode: 0o600, fs: this.fs, backup: false }); }
    catch { /* lần ghi sau thử lại */ }
  }

  isEncoded(raw: string): boolean { return raw.startsWith(ENC_PREFIX); }
  encode(text: string): string {
    if (!this.active()) return text;
    this.ensureKeyFile();
    return encryptText(this.dek!, text, this.o.random);
  }
  decode(raw: string): string {
    if (!this.dek) throw new VaultError("khóa dữ liệu chưa sẵn sàng");
    return decryptText(this.dek, raw);
  }

  /** Bộ mã dùng chung cho `safe-fs`. */
  readonly codec: FileCodec = {
    active: () => this.active(),
    isEncoded: (raw) => this.isEncoded(raw),
    encode: (t) => this.encode(t),
    decode: (r) => this.decode(r),
  };
}

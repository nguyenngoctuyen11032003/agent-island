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
 *  - Khóa của safeStorage nằm trong `Local State` của userData, KHÔNG đi cùng thư mục dữ liệu này: app mở từ trong ứng dụng MSIX (Claude Desktop) thấy một
 *    %APPDATA% ảo khác, và trình gỡ cài đặt có thể xóa userData. Vì vậy `vault.key` giữ thêm `alt` (DEK bọc bằng safeStorage của các view khác) và `dp`
 *    (DEK bọc thẳng bằng DPAPI của tài khoản Windows, cùng gốc bảo vệ với safeStorage): view nào của cùng tài khoản cũng mở được đúng một DEK.
 *  - Vẫn không mở được DEK (khác tài khoản Windows/khóa hỏng) → `vault.key` được GIỮ NGUYÊN dưới tên `vault.key.unreadable-<ts>` rồi tạo DEK mới; các tệp
 *    mã hóa bằng DEK cũ bị `safe-fs` đổi tên `.unreadable-<ts>` khi đọc (không xóa, không ghi đè); `rescue.ts` tự gộp lại khi khóa cũ mở được.
 *  - Ghi `vault.key` thất bại → `unavailable` (không bao giờ mã hóa bằng một khóa không lưu được).
 *  - Nếu `vault.key` bị xóa lúc app đang chạy (ví dụ "Xóa dữ liệu"), lần ghi kế tiếp ghi lại nó từ bản trong bộ nhớ.
 * Không import electron.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readJsonSafe, writeJsonAtomic, nodeOps, type FileCodec, type SafeFsOps } from "../safe-fs";
import type { Dpapi, DpapiJob } from "./dpapi";
import { openOsCrypt, readOsKeyBlob } from "./os-key";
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
  /** DPAPI trực tiếp (Windows). Vắng = chỉ dùng safeStorage như trước. */
  dpapi?: Dpapi;
  /** Các tệp `Local State` khác có thể giữ khóa của `vault.key` đời cũ (chưa có `dp`). */
  localStates?: () => string[];
}

/** `wrapped` = bản bọc mới nhất (phiên bản cũ của app chỉ đọc trường này). */
export interface KeyFile { v: 1; wrapped: string; alt?: string[]; dp?: string }
const MAX_ALT = 4;
export const keyShape = (v: unknown): KeyFile | undefined => {
  const o = v as Partial<KeyFile> | null;
  if (!o || typeof o !== "object" || o.v !== 1 || typeof o.wrapped !== "string" || !o.wrapped) return undefined;
  const alt = Array.isArray(o.alt) ? o.alt.filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, MAX_ALT) : [];
  return { v: 1, wrapped: o.wrapped, ...(alt.length ? { alt } : {}), ...(typeof o.dp === "string" && o.dp ? { dp: o.dp } : {}) };
};
export const wrapsOf = (k: KeyFile): string[] => [k.wrapped, ...(k.alt ?? [])];
/** DEK dạng base64 → Buffer 32 byte, sai → undefined. */
export const parseDek = (text: string | undefined): Buffer | undefined => { const b = text === undefined ? undefined : Buffer.from(text, "base64"); return b?.length === 32 ? b : undefined; };

interface Opened { dek: Buffer; rewrap: boolean; replaces?: string }

export class Vault {
  private dek: Buffer | undefined;
  private file: KeyFile | undefined;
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
        const got = (await this.openWithSeal(r.value)) ?? (await this.openWithDpapi(r.value));
        if (got) {
          this.dek = got.dek; this.file = r.value; this.st = "ready"; this.origin = "existing";
          if (got.rewrap) { try { this.persistKey(await this.addWrap(r.value, got)); } catch { /* giữ khóa cũ, lần sau thử lại */ } }
          return this.st;
        }
        // Không mở được (khác tài khoản Windows / blob hỏng): GIỮ NGUYÊN khóa cũ để cứu sau, rồi tạo khóa mới.
        this.preserveOldKey();
        this.origin = "replaced";
        this.log("không mở được khóa dữ liệu cũ bằng tài khoản Windows này: đã giữ lại khóa cũ và tạo khóa mới");
      } else this.origin = "created";
      const dek = (this.o.random ?? randomBytes)(32);
      const wrapped = await this.o.seal.seal(dek.toString("base64"));
      this.persistKey({ v: 1, wrapped });
      this.dek = dek; this.st = "ready";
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

  private async openWithSeal(k: KeyFile): Promise<Opened | undefined> {
    for (const w of wrapsOf(k)) {
      try { const { text, stale } = await this.o.seal.openEx(w); const dek = parseDek(text); if (dek) return { dek, rewrap: stale, replaces: w }; } catch { /* bản bọc của view khác */ }
    }
    return undefined;
  }

  /** safeStorage của view này không mở được: thử bản bọc DPAPI, rồi khóa os_crypt của các view khác. Một lần gọi PowerShell. */
  private async openWithDpapi(k: KeyFile): Promise<Opened | undefined> {
    if (!this.o.dpapi) return undefined;
    const jobs: DpapiJob[] = k.dp ? [{ op: "open", data: k.dp }] : [];
    try { for (const f of this.o.localStates?.() ?? []) { const b = readOsKeyBlob(f); if (b) jobs.push({ op: "os-key", data: b }); } } catch { /* không liệt kê được */ }
    if (!jobs.length) return undefined;
    const res = (await this.o.dpapi.run(jobs)) ?? [];
    for (const [i, out] of res.entries()) {
      if (out === undefined) continue;
      const dek = jobs[i]!.op === "open" ? parseDek(out) : wrapsOf(k).map((w) => parseDek(openOsCrypt(Buffer.from(out, "base64"), Buffer.from(w, "base64")))).find(Boolean);
      if (dek) { this.log("khóa safeStorage của hồ sơ này khác lần trước: đã mở khóa dữ liệu bằng tài khoản Windows, dữ liệu giữ nguyên"); return { dek, rewrap: true }; }
    }
    return undefined;
  }

  /** Thêm bản bọc bằng safeStorage hiện tại (thay bản `replaces` nếu nó chỉ là bản cũ của cùng view), giữ các bản của view khác. */
  private async addWrap(k: KeyFile, o: Opened): Promise<KeyFile> {
    const alt = wrapsOf(k).filter((w) => w !== o.replaces).slice(0, MAX_ALT);
    return { v: 1, wrapped: await this.o.seal.seal(o.dek.toString("base64")), ...(alt.length ? { alt } : {}), ...(k.dp ? { dp: k.dp } : {}) };
  }

  /** Bổ sung bản bọc DPAPI cho `vault.key` nếu chưa có (một lần, chạy nền). `protect` đã tự mở lại thử. Không ném. */
  async ensureEscrow(): Promise<boolean> {
    if (!this.active() || !this.file || !this.o.dpapi) return false;
    if (this.file.dp) return true;
    try {
      const dp = (await this.o.dpapi.run([{ op: "protect", data: this.dek!.toString("base64") }]))?.[0];
      if (!dp) return false;
      this.persistKey({ ...this.file, dp });
      return true;
    } catch { return false; }
  }

  private persistKey(k: KeyFile): void {
    writeJsonAtomic(this.o.keyFile, k, { mode: 0o600, fs: this.fs, backup: true });
    this.file = k;
  }

  /** `vault.key` bị xóa khi app đang chạy → ghi lại từ bản trong bộ nhớ (kiểm tối đa 1 lần/giây). */
  private ensureKeyFile(): void {
    const t = this.now();
    if (t - this.lastKeyCheck < 1000) return;
    this.lastKeyCheck = t;
    try { if (this.file && !this.fs.existsSync(this.o.keyFile)) writeJsonAtomic(this.o.keyFile, this.file, { mode: 0o600, fs: this.fs, backup: false }); }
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

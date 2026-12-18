/**
 * Chứng chỉ TLS tự ký cho kênh duyệt quyền từ điện thoại (Prompt 14.3), chỉ dùng `node:crypto`/`node:tls`:
 * khóa ECDSA P-256, X.509 v3 dựng tay bằng ASN.1 DER tối giản, ký ECDSA-SHA256. Không openssl, không phụ thuộc npm.
 *
 * Giới hạn thật thà: trình duyệt điện thoại KHÔNG cho ghim chứng chỉ tự ký; người dùng phải bấm "vẫn tiếp tục" lần đầu
 * và (tốt nhất) so dấu vân tay SHA-256 trong cửa sổ thông tin chứng chỉ của trình duyệt với dấu vân tay hiện trên island.
 */
import { X509Certificate, createPrivateKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createSecureContext } from "node:tls";
import { isIP } from "node:net";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { nodeOps, writeAtomic, type SafeFsOps } from "../safe-fs";

export const CERT_VALIDITY_DAYS = 365;
/** Tái sinh khi còn ít hơn số ngày này. */
export const CERT_RENEW_BEFORE_DAYS = 30;
export const CERT_CN = "Agent Island";
const DAY = 86_400_000;

// ---------------------------------------------------------------- ASN.1 DER tối giản

const lenBytes = (n: number): Buffer => {
  if (n < 0x80) return Buffer.from([n]);
  const b: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) b.unshift(v & 0xff);
  return Buffer.from([0x80 | b.length, ...b]);
};
const tlv = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), lenBytes(body.length), body]);
};
const seq = (...p: Buffer[]) => tlv(0x30, ...p);
const set = (...p: Buffer[]) => tlv(0x31, ...p);
const octets = (b: Buffer) => tlv(0x04, b);
const bool = (v: boolean) => tlv(0x01, Buffer.from([v ? 0xff : 0x00]));
const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, "utf8"));
const explicit = (n: number, ...p: Buffer[]) => tlv(0xa0 | n, ...p);

/** INTEGER dương, mã hóa tối thiểu (thêm 0x00 đầu khi bit cao bật, bỏ 0x00 thừa). */
export function derInteger(v: Buffer | number): Buffer {
  let b: Buffer;
  if (typeof v === "number") {
    const h = v.toString(16);
    b = Buffer.from(h.length % 2 ? `0${h}` : h, "hex");
  } else b = Buffer.from(v);
  while (b.length > 1 && b[0] === 0 && !(b[1]! & 0x80)) b = b.subarray(1);
  if (b[0]! & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
  return tlv(0x02, b);
}

export function derOid(oid: string): Buffer {
  const p = oid.split(".").map(Number);
  const out: number[] = [p[0]! * 40 + p[1]!];
  for (const n of p.slice(2)) {
    const chunk: number[] = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) chunk.unshift((v & 0x7f) | 0x80);
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
}

const two = (n: number) => String(n).padStart(2, "0");
/** UTCTime trước năm 2050, GeneralizedTime từ 2050 (RFC 5280 4.1.2.5). */
export function derTime(ms: number): Buffer {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const rest = `${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}Z`;
  if (y >= 1950 && y < 2050) return tlv(0x17, Buffer.from(`${two(y % 100)}${rest}`, "ascii"));
  return tlv(0x18, Buffer.from(`${String(y).padStart(4, "0")}${rest}`, "ascii"));
}

/** Địa chỉ IP → byte (IPv4 4 byte, IPv6 16 byte). Chấp nhận `::`, `::ffff:a.b.c.d`, bỏ vùng `%zone`. */
export function ipBytes(ip: string): Buffer | null {
  const a = ip.replace(/%.*$/, "");
  const v = isIP(a);
  if (v === 4) return Buffer.from(a.split(".").map(Number));
  if (v !== 6) return null;
  let s = a;
  const m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (m) {
    const q = m[2]!.split(".").map(Number);
    s = m[1]! + ((q[0]! << 8) | q[1]!).toString(16) + ":" + ((q[2]! << 8) | q[3]!).toString(16);
  }
  const [head = "", tail] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = tail === undefined ? [] : tail ? tail.split(":") : [];
  const fill = tail === undefined ? 0 : 8 - h.length - t.length;
  const words = [...h, ...Array<string>(Math.max(0, fill)).fill("0"), ...t].map((w) => parseInt(w, 16));
  if (words.length !== 8 || words.some((w) => !Number.isFinite(w))) return null;
  const out = Buffer.alloc(16);
  words.forEach((w, i) => out.writeUInt16BE(w, i * 2));
  return out;
}

const OID = {
  ecdsaSha256: "1.2.840.10045.4.3.2",
  cn: "2.5.4.3",
  basicConstraints: "2.5.29.19",
  keyUsage: "2.5.29.15",
  extKeyUsage: "2.5.29.37",
  san: "2.5.29.17",
  serverAuth: "1.3.6.1.5.5.7.3.1",
};

const extension = (oid: string, critical: boolean, value: Buffer) => seq(derOid(oid), ...(critical ? [bool(true)] : []), octets(value));
const name = (cn: string) => seq(set(seq(derOid(OID.cn), utf8(cn))));

export interface SelfSignedInput {
  /** IP sẽ vào SAN (bắt buộc). */
  ip: string;
  now?: number;
  validityDays?: number;
  /** Chỉ để test ổn định. */
  serial?: Buffer;
}
export interface SelfSigned { certPem: string; keyPem: string; certDer: Buffer; notAfter: number }

const pem = (label: string, der: Buffer) => `-----BEGIN ${label}-----\n${(der.toString("base64").match(/.{1,64}/g) ?? []).join("\n")}\n-----END ${label}-----\n`;

/** Sinh khóa P-256 + chứng chỉ tự ký cho `ip`. Ném lỗi nếu IP không hợp lệ. */
export function generateSelfSigned(input: SelfSignedInput): SelfSigned {
  const ipb = ipBytes(input.ip);
  if (!ipb) throw new Error("IP không hợp lệ cho chứng chỉ");
  const now = input.now ?? Date.now();
  const notBefore = now - DAY; // trừ 1 ngày để đồng hồ điện thoại lệch không làm chứng chỉ "chưa hiệu lực"
  const notAfter = now + (input.validityDays ?? CERT_VALIDITY_DAYS) * DAY;
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const serial = input.serial ?? randomBytes(16);
  const sn = Buffer.from(serial);
  sn[0] = (sn[0]! & 0x7f) | 0x40; // dương, byte đầu khác 0
  const sigAlg = seq(derOid(OID.ecdsaSha256));
  const spki = publicKey.export({ type: "spki", format: "der" });
  const exts = seq(
    extension(OID.basicConstraints, true, seq()), // CA:FALSE
    extension(OID.keyUsage, true, tlv(0x03, Buffer.from([0x07, 0x80]))), // digitalSignature
    extension(OID.extKeyUsage, false, seq(derOid(OID.serverAuth))),
    extension(OID.san, false, seq(tlv(0x87, ipb))), // [7] iPAddress
  );
  const tbs = seq(
    explicit(0, derInteger(2)), // v3
    derInteger(sn),
    sigAlg,
    name(CERT_CN),
    seq(derTime(notBefore), derTime(notAfter)),
    name(CERT_CN),
    spki,
    explicit(3, exts),
  );
  const signature = sign("sha256", tbs, privateKey); // ECDSA, mã hóa DER theo mặc định
  const certDer = seq(tbs, sigAlg, tlv(0x03, Buffer.from([0x00]), signature));
  return {
    certPem: pem("CERTIFICATE", certDer),
    keyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    certDer,
    notAfter,
  };
}

// ---------------------------------------------------------------- dấu vân tay

/** "AB12 CD34 …" (SHA-256, 16 nhóm 4 ký tự hoa) từ PEM/DER của chứng chỉ. */
export function certFingerprint(cert: string | Buffer): string {
  const fp = new X509Certificate(cert).fingerprint256; // "AA:BB:…"
  return fp.replace(/:/g, "").match(/.{1,4}/g)!.join(" ");
}

/** So khớp dấu vân tay bất kể dấu cách/hai chấm/hoa-thường. */
export function sameFingerprint(a: string, b: string): boolean {
  const n = (s: string) => s.replace(/[\s:]/g, "").toUpperCase();
  return n(a).length === 64 && n(a) === n(b);
}

// ---------------------------------------------------------------- lưu trữ khóa riêng

/** Kho file nhỏ trong DATA_DIR (tiêm vào để test). Khóa riêng chỉ chủ sở hữu đọc được. */
export interface SecretFiles {
  read(name: string): string | null;
  write(name: string, data: string): void;
}

export interface FileStoreOptions {
  /** Windows: đặt ACL chỉ người dùng hiện tại bằng `icacls` (best-effort). Mặc định true. */
  restrictAcl?: boolean;
  /** Chỉ để test chèn lỗi/mất điện (mặc định fs thật). */
  fs?: SafeFsOps;
}

/** Ghi nguyên tử qua safe-fs (tmp → fsync → rename), KHÔNG `.bak` (khóa riêng), quyền 0600 trên POSIX và ACL một người dùng trên Windows (best-effort, lỗi bị bỏ qua). ACL đặt lên tệp tạm TRƯỚC khi đổi tên. */
export function fileSecretFiles(dir: string, opts: FileStoreOptions = {}): SecretFiles {
  const acl = (p: string) => {
    if (process.platform !== "win32" || opts.restrictAcl === false) return;
    const user = process.env.USERNAME;
    if (!user) return;
    try { execFileSync("icacls", [p, "/inheritance:r", "/grant:r", `${user}:F`], { stdio: "ignore", timeout: 5000, windowsHide: true }); } catch { /* best-effort */ }
  };
  return {
    read(name) {
      try { return readFileSync(join(dir, name), "utf8"); } catch { return null; }
    },
    write(name, data) {
      const base = opts.fs ?? nodeOps;
      writeAtomic(join(dir, name), data, { mode: 0o600, backup: false, fs: { ...base, writeFileSync: (p, d, o) => { base.writeFileSync(p, d, o); acl(p); } } });
    },
  };
}

/** Kho trong bộ nhớ (test). */
export function memorySecretFiles(): SecretFiles & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return { files, read: (n) => files.get(n) ?? null, write: (n, d) => void files.set(n, d) };
}

export const TLS_KEY_FILE = "phone-tls-key.pem";
export const TLS_CERT_FILE = "phone-tls-cert.pem";

// ---------------------------------------------------------------- nạp hoặc tạo

export interface TlsMaterial { key: string; cert: string; fingerprint: string; ip: string; notAfter: number; regenerated: boolean }
export type TlsResult = ({ ok: true } & TlsMaterial) | { ok: false; error: string };

/** Node có đọc được cặp khóa/chứng chỉ để chạy `https.createServer` không. */
export function validateTlsPair(key: string, cert: string): void {
  const x = new X509Certificate(cert);
  if (!x.checkPrivateKey(createPrivateKey(key))) throw new Error("khóa không khớp chứng chỉ");
  createSecureContext({ key, cert }); // ném lỗi nếu Node/OpenSSL không chấp nhận
}

/** Chứng chỉ đang lưu còn dùng được cho `ip` không (đúng IP trong SAN, còn hạn, khóa khớp)? */
function reusable(key: string | null, cert: string | null, ip: string, now: number): TlsMaterial | null {
  if (!key || !cert) return null;
  try {
    const x = new X509Certificate(cert);
    const notAfter = Date.parse(x.validTo);
    if (!(notAfter - now > CERT_RENEW_BEFORE_DAYS * DAY) || !(Date.parse(x.validFrom) <= now + DAY)) return null;
    if (!ipBytes(ip) || x.checkIP(ip.replace(/%.*$/, "")) === undefined) return null;
    if (!x.checkPrivateKey(createPrivateKey(key))) return null;
    // Chỉ một IP trong SAN: IP đổi là phải tái sinh (điện thoại sẽ cảnh báo lại, xem NOTES/pairing-net.md).
    if (!/^IP Address:[^,]+$/.test(x.subjectAltName ?? "")) return null;
    validateTlsPair(key, cert);
    return { key, cert, fingerprint: certFingerprint(cert), ip, notAfter, regenerated: false };
  } catch { return null; }
}

/**
 * Nạp chứng chỉ đã lưu nếu còn dùng được; nếu không (chưa có, IP đổi, sắp hết hạn, hỏng) thì sinh mới và lưu.
 * Không bao giờ ném lỗi: thất bại → `{ ok:false }` để tầng trên giữ `tlsOk:false` và KHÔNG mở cổng.
 */
export function loadOrCreateTls(opts: { files: SecretFiles; ip: string; now?: number }): TlsResult {
  const now = opts.now ?? Date.now();
  try {
    const old = reusable(opts.files.read(TLS_KEY_FILE), opts.files.read(TLS_CERT_FILE), opts.ip, now);
    if (old) return { ok: true, ...old };
    const g = generateSelfSigned({ ip: opts.ip, now });
    validateTlsPair(g.keyPem, g.certPem);
    // Khóa riêng ghi trước: nếu chứng chỉ ghi lỗi thì lần sau cặp không khớp và tự tái sinh.
    opts.files.write(TLS_KEY_FILE, g.keyPem);
    opts.files.write(TLS_CERT_FILE, g.certPem);
    return { ok: true, key: g.keyPem, cert: g.certPem, fingerprint: certFingerprint(g.certPem), ip: opts.ip, notAfter: g.notAfter, regenerated: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

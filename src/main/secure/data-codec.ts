/**
 * Bộ mã hóa nghỉ dùng chung cho các kho dữ liệu người dùng. KHÔNG import electron (test thuần Node dùng được).
 * `bindDataVault` được gọi MỘT lần ở `boot()` (xem `secure/boot.ts`) sau khi khóa dữ liệu đã mở; trước đó (và trong test) codec KHÔNG hoạt động:
 * ghi chữ thường như cũ, nhưng vẫn nhận ra tệp có tiền tố `AIENC1:`.
 */
import type { FileCodec } from "../safe-fs";
import { ENC_PREFIX, VaultError, type Vault } from "./vault";

let bound: Vault | undefined;

export function bindDataVault(v: Vault | undefined): void { bound = v; }
export const dataVault = (): Vault | undefined => bound;

export const dataCodec: FileCodec = {
  active: () => bound?.active() === true,
  isEncoded: (raw) => raw.startsWith(ENC_PREFIX),
  encode: (t) => (bound ? bound.encode(t) : t),
  decode: (r) => { if (!bound) throw new VaultError("khóa dữ liệu chưa sẵn sàng"); return bound.decode(r); },
};

/** Văn bản đọc được của một tệp dữ liệu (đã giải mã nếu cần). Trả undefined nếu mã hóa mà không mở được. Dùng cho "Xuất dữ liệu". */
export function readableText(raw: string): string | undefined {
  if (!dataCodec.isEncoded(raw)) return raw;
  try { return dataCodec.decode(raw); } catch { return undefined; }
}

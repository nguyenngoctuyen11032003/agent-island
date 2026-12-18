/** Tập con của `node:fs` mà dịch vụ quy tắc dùng (tiêm vào để test dùng thư mục tạm hoặc fs giả có lỗi). */
import * as nodeFs from "node:fs";
import { durableWriteFileSync, nodeOps, readJsonSafe, writeAtomic as safeWriteAtomic, type ReadJsonOptions, type ReadResult, type SafeFsOps } from "../safe-fs";

export interface PermFs {
  readFileSync(path: string, enc: "utf8"): string;
  writeFileSync(path: string, data: string): void;
  appendFileSync(path: string, data: string): void;
  renameSync(from: string, to: string): void;
  unlinkSync(path: string): void;
  mkdirSync(path: string, opts: { recursive: true }): void;
  existsSync(path: string): boolean;
  statSync(path: string): { size: number };
}

export const realFs: PermFs = {
  readFileSync: (p, enc) => nodeFs.readFileSync(p, enc),
  writeFileSync: (p, d) => durableWriteFileSync(p, d), // fsync trước khi đổi tên (M11)
  appendFileSync: (p, d) => nodeFs.appendFileSync(p, d),
  renameSync: (a, b) => nodeFs.renameSync(a, b),
  unlinkSync: (p) => nodeFs.unlinkSync(p),
  mkdirSync: (p, o) => void nodeFs.mkdirSync(p, o),
  existsSync: (p) => nodeFs.existsSync(p),
  statSync: (p) => nodeFs.statSync(p),
};

/** Thư mục cha của đường dẫn (cả \ và /), không cần `node:path`. */
export const dirOf = (p: string): string => { const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/")); return i <= 0 ? "." : p.slice(0, i); };

/** PermFs (tiêm vào, test dùng fs giả) → tầng của safe-fs. fs thật dùng thẳng `nodeOps`. */
export function safeOps(fs: PermFs): SafeFsOps {
  if (fs === realFs) return nodeOps;
  return {
    readFileSync: (p, e) => fs.readFileSync(p, e),
    writeFileSync: (p, d) => fs.writeFileSync(p, String(d)),
    renameSync: (a, b) => fs.renameSync(a, b),
    unlinkSync: (p) => fs.unlinkSync(p),
    existsSync: (p) => fs.existsSync(p),
    mkdirSync: (p, o) => fs.mkdirSync(p, o),
    statSync: (p) => fs.statSync(p),
  };
}

/**
 * Ghi nguyên tử: file tạm cùng thư mục → fsync → xoay `<file>.bak` (từ bản đang hợp lệ, tối đa 1 lần/phút) → đổi tên đè lên.
 * Ném lỗi nếu thất bại (người gọi tự bắt); file chính giữ nguyên bản cũ.
 */
export function writeAtomic(fs: PermFs, file: string, data: string, opts: { backup?: boolean } = {}): void {
  safeWriteAtomic(file, data, { fs: safeOps(fs), backup: opts.backup === false ? false : { minIntervalMs: 60_000 } });
}

/** Đọc JSON với phương án dự phòng (.tmp/.bak) và tự sửa, qua PermFs. Không ném. */
export function readJsonVia<T>(fs: PermFs, file: string, o: Omit<ReadJsonOptions<T>, "fs"> = {}): ReadResult<T> {
  return readJsonSafe<T>(file, { ...o, fs: safeOps(fs) });
}

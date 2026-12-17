/**
 * Lớp fs tối thiểu cho kiểm kê/xuất/xóa dữ liệu. Tiêm vào để thử trong thư mục tạm và để mô phỏng lỗi.
 * KHÔNG import electron. Mọi lệnh đồng bộ (thao tác của người dùng, dữ liệu nhỏ), không bao giờ đi theo liên kết khi lstat/unlink.
 */
import type { Stats } from "node:fs";
import { closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, rmdirSync, statSync, unlinkSync, writeSync } from "node:fs";

export interface PrivStat { isFile: boolean; isDirectory: boolean; isSymlink: boolean; size: number }
export interface PrivFs {
  /** Không đi theo liên kết. null nếu không có. */
  lstat(p: string): PrivStat | null;
  /** Đi theo liên kết. null nếu không có. */
  stat(p: string): PrivStat | null;
  readdir(p: string): string[];
  realpath(p: string): string | null;
  readFile(p: string): Buffer;
  /** Tạo tệp MỚI (cờ wx): ném lỗi nếu đã có, không bao giờ ghi đè. */
  writeNew(p: string, data: string | Buffer): void;
  /** Tạo thư mục (không đệ quy): ném EEXIST nếu đã có. */
  mkdir(p: string): void;
  /** Xóa tệp hoặc liên kết (không đi theo liên kết). */
  unlink(p: string): void;
  rmdir(p: string): void;
}

const toStat = (s: Stats): PrivStat => ({ isFile: s.isFile(), isDirectory: s.isDirectory(), isSymlink: s.isSymbolicLink(), size: s.size });

export const nodePrivFs: PrivFs = {
  lstat(p) { try { return toStat(lstatSync(p) as Stats); } catch { return null; } },
  stat(p) { try { return toStat(statSync(p) as Stats); } catch { return null; } },
  readdir(p) { return readdirSync(p); },
  realpath(p) { try { return realpathSync.native(p); } catch { return null; } },
  readFile(p) { return readFileSync(p); },
  writeNew(p, data) {
    const fd = openSync(p, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
    try { writeSync(fd, typeof data === "string" ? Buffer.from(data, "utf8") : data); } finally { closeSync(fd); }
  },
  mkdir(p) { mkdirSync(p, { recursive: false }); },
  unlink(p) { unlinkSync(p); },
  rmdir(p) { rmdirSync(p); },
};

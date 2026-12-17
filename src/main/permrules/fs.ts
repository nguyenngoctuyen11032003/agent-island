/** Tập con của `node:fs` mà dịch vụ quy tắc dùng (tiêm vào để test dùng thư mục tạm hoặc fs giả có lỗi). */
import * as nodeFs from "node:fs";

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
  writeFileSync: (p, d) => nodeFs.writeFileSync(p, d),
  appendFileSync: (p, d) => nodeFs.appendFileSync(p, d),
  renameSync: (a, b) => nodeFs.renameSync(a, b),
  unlinkSync: (p) => nodeFs.unlinkSync(p),
  mkdirSync: (p, o) => void nodeFs.mkdirSync(p, o),
  existsSync: (p) => nodeFs.existsSync(p),
  statSync: (p) => nodeFs.statSync(p),
};

/** Thư mục cha của đường dẫn (cả \ và /), không cần `node:path`. */
export const dirOf = (p: string): string => { const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/")); return i <= 0 ? "." : p.slice(0, i); };

/** Ghi nguyên tử: ghi file tạm cùng thư mục rồi đổi tên đè lên. Ném lỗi nếu thất bại (người gọi tự bắt). */
export function writeAtomic(fs: PermFs, file: string, data: string): void {
  fs.mkdirSync(dirOf(file), { recursive: true });
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* bỏ qua */ }
    throw e;
  }
}

/**
 * Thư viện Microsoft Visual C++ đi kèm app (resources/vcrt, lấy lúc build bằng scripts/fetch-vcrt.mjs): chép vào cạnh exe đã tải
 * (whisper.cpp, Piper) để Windows mới cài chạy được ngay, không cần trình cài hay quyền quản trị.
 */
import { copyFileSync, existsSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

/**
 * Chép những DLL còn thiếu từ `from` sang `dir`; tệp đã có thì giữ nguyên. Trả true nếu vừa chép thêm.
 * Không ném lỗi: hỏng (đĩa đầy, diệt virus chặn…) thì lượt chạy thử vẫn báo thiếu thư viện và còn nút "Sửa ngay".
 */
export function seedVcrt(from: string | undefined, dir: string): boolean {
  if (!from) return false;
  let added = false;
  let names: string[];
  try { names = readdirSync(from).filter((f) => /\.dll$/i.test(f)); } catch { return false; }
  for (const name of names) {
    const dest = join(dir, name);
    if (existsSync(dest)) continue;
    // Qua tên tạm: app bị tắt giữa chừng không để lại DLL cụt mà lần sau tưởng là đã có.
    const tmp = `${dest}.tmp`;
    try { copyFileSync(join(from, name), tmp); renameSync(tmp, dest); added = true; }
    catch { try { rmSync(tmp, { force: true }); } catch { /* bị khoá: lần sau ghi đè */ } }
  }
  return added;
}

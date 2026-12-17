/**
 * Kiểm kê dữ liệu của app trong thư mục dữ liệu. KHÔNG quét ổ đĩa: chỉ đi trong `dataDir`, không đi theo liên kết, có trần số mục.
 * Không import electron.
 */
import { join } from "node:path";
import { classifyData, shortPath, type PrivDataItemX } from "../../core/priv-data";
import type { PrivFs } from "./fs";

export interface PrivEnv {
  dataDir: string;
  home: string;
  fs: PrivFs;
  claudeDir?: string;
  codexDir?: string;
}

/** Trần an toàn khi đếm một thư mục gộp (cache lời bài hát có thể có nhiều tệp). */
export const MAX_WALK_ENTRIES = 50_000;
const MAX_DEPTH = 8;

export interface DirSummary { bytes: number; files: number; truncated: boolean }

/** Tổng dung lượng/số tệp dưới một thư mục. Không đi theo liên kết (liên kết tính 0 byte, 1 mục). */
export function summarizeDir(fs: PrivFs, dir: string): DirSummary {
  const sum: DirSummary = { bytes: 0, files: 0, truncated: false };
  let seen = 0;
  const go = (d: string, depth: number): void => {
    let names: string[];
    try { names = fs.readdir(d); } catch { return; }
    for (const n of names) {
      if (++seen > MAX_WALK_ENTRIES || depth > MAX_DEPTH) { sum.truncated = true; return; }
      const p = join(d, n);
      const st = fs.lstat(p);
      if (!st) continue;
      if (st.isSymlink) { sum.files++; continue; }
      if (st.isDirectory) go(p, depth + 1);
      else { sum.files++; sum.bytes += st.size; }
    }
  };
  go(dir, 0);
  return sum;
}

/** Danh sách mục dữ liệu của app (mỗi tệp cấp một; thư mục gộp một dòng, trừ thư mục `expand`). Đường dẫn hiển thị đã rút gọn `~`. */
export function dataInventory(env: PrivEnv): PrivDataItemX[] {
  const { dataDir, home, fs } = env;
  const root = fs.lstat(dataDir);
  if (!root || !root.isDirectory) return [];
  let names: string[];
  try { names = fs.readdir(dataDir).sort(); } catch { return []; }
  const items: PrivDataItemX[] = [];
  for (const name of names) {
    const abs = join(dataDir, name);
    const st = fs.lstat(abs);
    if (!st) continue;
    const c = classifyData(name, st.isDirectory);
    const base = { kind: c.kind, secret: c.secret, exportable: c.export !== "none", action: c.keep ? ("keep" as const) : ("delete" as const) };
    const keepNote = c.keep ? { note: "keep_hook" } : {};
    if (st.isSymlink) {
      // Liên kết: chỉ gỡ liên kết, đích không bị đụng. Không bao giờ xuất.
      items.push({ ...base, exportable: false, path: shortPath(abs, home), bytes: 0, note: "symlink" });
      continue;
    }
    if (st.isDirectory) {
      if (c.expand) {
        let inner: string[] = [];
        try { inner = fs.readdir(abs).sort(); } catch { /* không đọc được */ }
        for (const n2 of inner) {
          const a2 = join(abs, n2);
          const s2 = fs.lstat(a2);
          if (!s2) continue;
          const c2 = classifyData(`${name}/${n2}`, s2.isDirectory);
          if (s2.isDirectory || s2.isSymlink) {
            const sm = s2.isDirectory ? summarizeDir(fs, a2) : { bytes: 0, files: 1, truncated: false };
            items.push({ kind: c2.kind, secret: c2.secret, exportable: false, action: "delete", path: shortPath(a2, home), bytes: sm.bytes, dir: s2.isDirectory, files: sm.files, ...(s2.isSymlink ? { note: "symlink" } : {}) });
          } else {
            items.push({ kind: c2.kind, secret: c2.secret, exportable: c2.export !== "none", action: "delete", path: shortPath(a2, home), bytes: s2.size });
          }
        }
        continue;
      }
      const sm = summarizeDir(fs, abs);
      items.push({ ...base, ...keepNote, path: shortPath(abs, home) + "/", bytes: sm.bytes, dir: true, files: sm.files, exportable: false });
      continue;
    }
    items.push({ ...base, ...keepNote, path: shortPath(abs, home), bytes: st.size });
  }
  return items;
}

/** Bỏ trường nội bộ trước khi gửi sang renderer (hiện không có đường dẫn tuyệt đối; hàm giữ cho rõ ý). */
export const forRenderer = (xs: readonly PrivDataItemX[]): PrivDataItemX[] => xs.map((x) => ({ ...x }));

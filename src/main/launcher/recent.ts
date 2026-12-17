/** Tệp gần đây: đọc thư mục Recent của Windows (%APPDATA%\Microsoft\Windows\Recent, toàn lối tắt .lnk). Không đệ quy, chỉ đọc tên + mtime. */
import { join } from "node:path";
import type { RecentFile, RecentSource } from "./types";

export interface RecentFs {
  readdir(dir: string): Promise<string[]>;
  stat(path: string): Promise<{ mtimeMs: number }>;
}

export const defaultRecentDir = (env: NodeJS.ProcessEnv = process.env): string => join(env.APPDATA ?? "", "Microsoft", "Windows", "Recent");

export function createRecentSource(o: { dir: string; fs: RecentFs; resolve?: (lnk: string) => string | null; max?: number }): RecentSource {
  const max = o.max ?? 300;
  return {
    async list(): Promise<readonly RecentFile[]> {
      if (!o.dir) return [];
      let names: string[];
      try { names = await o.fs.readdir(o.dir); } catch { return []; }
      // Windows còn ghi vào Recent các lối tắt "ảo" của ứng dụng Store (ms-screensketch…, ms-gamingoverlay…; tên chứa = & %): không phải tệp của người dùng.
      const lnks = names.filter((n) => /\.lnk$/i.test(n) && n.toLowerCase() !== "desktop.ini" && !/^ms-/i.test(n) && !/[=&%]/.test(n));
      const out: RecentFile[] = [];
      // Từng lô nhỏ để không bắn hàng trăm stat cùng lúc.
      for (let i = 0; i < lnks.length; i += 32) {
        const batch = lnks.slice(i, i + 32);
        const stats = await Promise.all(batch.map(async (n) => { try { return (await o.fs.stat(join(o.dir, n))).mtimeMs; } catch { return 0; } }));
        batch.forEach((n, k) => { if (stats[k]) out.push({ path: join(o.dir, n), name: n, mtime: stats[k]! }); });
      }
      return out.sort((a, b) => b.mtime - a.mtime).slice(0, max);
    },
    target: o.resolve,
  };
}

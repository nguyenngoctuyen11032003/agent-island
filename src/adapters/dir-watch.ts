import { existsSync, watch, type FSWatcher } from "node:fs";

/**
 * Theo dõi thư mục bằng sự kiện của hệ điều hành (đứng yên thì không tốn CPU). Các lần ghi trong `gapMs` được gộp thành một lần gọi;
 * ghi liên tục thì vẫn gọi đều mỗi `gapMs` (không bị dời mãi). `refresh` gắn theo dõi cho thư mục mới xuất hiện; lượt quét định kỳ vẫn là đường dự phòng.
 */
export function watchDirs(dirs: () => string[], onChange: (files: string[]) => void, o: { gapMs: number; recursive?: boolean; match?: (file: string) => boolean }): { refresh(): void; close(): void } {
  const watchers = new Map<string, FSWatcher>();
  const changed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const drop = (dir: string) => { watchers.get(dir)?.close(); watchers.delete(dir); };
  const flush = () => { timer = undefined; const files = [...changed]; changed.clear(); onChange(files); };
  return {
    refresh() {
      for (const dir of dirs()) {
        if (watchers.has(dir) || !existsSync(dir)) continue;
        try {
          const w = watch(dir, { recursive: o.recursive === true, persistent: false }, (_event, name) => {
            const file = name ? String(name) : "";
            if (o.match && !o.match(file)) return;
            if (file) changed.add(`${dir}/${file}`);
            timer ??= setTimeout(flush, o.gapMs);
          });
          w.on("error", () => drop(dir));
          watchers.set(dir, w);
        } catch { /* không theo dõi được: còn lượt quét định kỳ */ }
      }
    },
    close() {
      clearTimeout(timer); timer = undefined; changed.clear();
      for (const dir of [...watchers.keys()]) drop(dir);
    },
  };
}

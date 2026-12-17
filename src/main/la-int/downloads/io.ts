/**
 * Lớp vào/ra của connector `downloads`: bản thật dùng fs.watch (theo sự kiện, MỘT thư mục, không đệ quy, không quét ổ đĩa),
 * statSync đúng tên tệp trong sự kiện, setTimeout. Tiêm bản giả để test (fs giả + đồng hồ giả).
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export interface DownloadsWatcher { close(): void }
export interface DownloadsIo {
  /** Thư mục Downloads của người dùng (chỉ gọi khi connector bật và `dir` trống). */
  downloadsDir(): string;
  isDir(dir: string): boolean;
  /** Theo dõi MỘT thư mục (không đệ quy). Ném nếu không mở được. */
  watch(dir: string, onEvent: (eventType: string, filename: string | null) => void, onError: (e: unknown) => void): DownloadsWatcher;
  /** Kích thước tệp thường `dir/name`; null nếu không tồn tại / không phải tệp / lỗi. `name` luôn là tên trơn (đã lọc ký tự đường dẫn). */
  statFile(dir: string, name: string): number | null;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

export function createRealDownloadsIo(opts: { downloadsDir?: () => string } = {}): DownloadsIo {
  return {
    downloadsDir: opts.downloadsDir ?? (() => path.join(os.homedir(), "Downloads")),
    isDir(dir) {
      try { return fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true; } catch { return false; }
    },
    watch(dir, onEvent, onError) {
      const w = fs.watch(dir, { persistent: false, recursive: false, encoding: "utf8" }, (type, name) => onEvent(type, typeof name === "string" ? name : null));
      w.on("error", onError);
      return { close: () => { try { w.close(); } catch { /* đã đóng */ } } };
    },
    statFile(dir, name) {
      try {
        const st = fs.statSync(path.join(dir, name), { throwIfNoEntry: false });
        return st?.isFile() ? st.size : null;
      } catch { return null; }
    },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
}

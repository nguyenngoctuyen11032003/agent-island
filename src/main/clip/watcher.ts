import { snapshotClipFormats, type ClipFormatReader } from "../../core/clip-private";
import type { ClipController } from "./controller";
import type { ClipForeground } from "./types";

/** Phần của `clipboard` (Electron) mà bộ theo dõi dùng (để test bằng đối tượng giả). */
export interface ClipboardLike extends ClipFormatReader {
  readText(): string;
  availableFormats(): string[];
}

export interface ClipWatcherDeps {
  clip: ClipboardLike;
  controller: ClipController;
  /** Ứng dụng ở tiền cảnh lúc sao chép; không có → nguồn không rõ. */
  foreground?: ClipForeground;
  /** Chu kỳ thăm dò cơ sở (ms), đọc lại mỗi nhịp (tiết kiệm pin: ecoMs). */
  baseMs(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
  /** Chữ do chính island chép (vd "Chép mã" của Thông báo) không được vào lịch sử; trả true và quên nó đi. */
  consumeTransient?(text: string): boolean;
  /** Bọc mỗi nhịp để bắt lỗi (host.guard). */
  guard?(fn: () => Promise<void>): () => void;
  /** Chờ tối đa bấy nhiêu ms để biết ứng dụng nguồn. */
  appTimeoutMs?: number;
}

/** Số nhịp liên tiếp không đổi → nhân chu kỳ (thích nghi): rảnh lâu thì thăm dò thưa đi. */
export function idleFactor(unchangedTicks: number): number {
  if (unchangedTicks < 20) return 1;
  if (unchangedTicks < 80) return 2;
  return 3;
}

const TEXT_FORMAT = "text/plain";

/**
 * Theo dõi clipboard bằng thăm dò thích nghi (Electron không có sự kiện đổi clipboard; thăm dò = `availableFormats` rồi `readText`).
 * Chỉ tồn tại timer khi đang `start()`: tắt = không timer, không đọc clipboard. Mỗi nhịp tự đặt lại timer SAU khi xong việc (không chồng nhịp).
 */
export function createClipWatcher(d: ClipWatcherDeps) {
  let timer: unknown;
  let running = false;
  let last = "";
  let idle = 0;
  const read = (): { sig: string; text: string; formats: string[] } => {
    const formats = d.clip.availableFormats();
    const text = formats.includes(TEXT_FORMAT) ? d.clip.readText() : "";
    return { sig: formats.join("\u0001") + "\u0000" + text, text, formats };
  };

  async function appOf(): Promise<string | undefined> {
    if (!d.foreground) return undefined;
    const to = d.appTimeoutMs ?? 400;
    let t: unknown;
    try {
      return await Promise.race([
        d.foreground.appName(),
        new Promise<undefined>((res) => { t = d.setTimer(() => res(undefined), to); }),
      ]);
    } catch { return undefined; } finally { if (t !== undefined) d.clearTimer(t); }
  }

  async function poll(): Promise<void> {
    if (!running) return;
    let changed = false;
    try {
      const cur = read();
      if (cur.sig !== last) {
        last = cur.sig;
        changed = true;
        if (cur.text && !d.consumeTransient?.(cur.text)) {
          // Chụp định dạng riêng tư NGAY (đồng bộ) trước khi chờ ứng dụng nguồn.
          const fmts = snapshotClipFormats(d.clip);
          const app = await appOf();
          if (running) d.controller.ingest({ text: cur.text, formats: fmts, ...(app ? { app } : {}) });
        }
      }
      d.controller.tick();
    } catch {
      // Đọc clipboard lỗi (đang bị ứng dụng khác giữ): bỏ nhịp này, thử lại nhịp sau. Không ghi nội dung/ngoại lệ chứa nội dung ra log.
    }
    idle = changed ? 0 : idle + 1;
    if (running) timer = d.setTimer(wrapped, Math.max(250, Math.round(d.baseMs() * idleFactor(idle))));
  }
  const wrapped = (): void => { if (d.guard) d.guard(poll)(); else void poll(); };

  return {
    start(): void {
      if (running) return;
      running = true;
      idle = 0;
      try { last = read().sig; } catch { last = ""; } // nội dung đang có sẵn khi bật không được lưu
      timer = d.setTimer(wrapped, Math.max(250, d.baseMs()));
    },
    stop(): void {
      running = false;
      if (timer !== undefined) { d.clearTimer(timer); timer = undefined; }
      last = "";
    },
    running: () => running,
    /** Island vừa tự ghi vào clipboard (copy/dán thuần): coi là đã thấy, khỏi nhận lại như bản sao chép mới. */
    noteSelfWrite(): void { if (running) { try { last = read().sig; } catch { /* bỏ qua */ } } },
  };
}
export type ClipWatcher = ReturnType<typeof createClipWatcher>;

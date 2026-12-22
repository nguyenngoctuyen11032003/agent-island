import { HISTORY_FORMAT, PRIVATE_FORMATS, type ClipFormatReader } from "../../core/clip-private";
import type { ClipController } from "./controller";
import type { ClipForeground } from "./types";

/**
 * Phần của `clipboard` (Electron) mà bộ theo dõi dùng (để test bằng đối tượng giả).
 * Electron 44+ ở tiến trình chính: readText/has trả Promise, không còn availableFormats/readBuffer (xem NOTES/electron-45.md).
 */
export interface ClipboardLike {
  readText(): string | Promise<string>;
  has(format: string): boolean | Promise<boolean>;
}

/**
 * Chụp định dạng riêng tư bằng API bất đồng bộ. Không đọc được → bản chụp ném lỗi → isPrivateClip coi là riêng tư (bỏ còn hơn lưu nhầm).
 * Electron 45 không còn readBuffer nên DWORD của CanIncludeInClipboardHistory không đọc được: có định dạng đó thì coi là riêng tư.
 */
export async function snapshotPrivateFormats(clip: ClipboardLike): Promise<ClipFormatReader> {
  const has = new Map<string, boolean>();
  try {
    for (const f of [...PRIVATE_FORMATS, HISTORY_FORMAT]) has.set(f, (await clip.has(f)) === true);
  } catch {
    return { has: () => { throw new Error("clipboard bận"); }, readBuffer: () => { throw new Error("clipboard bận"); } };
  }
  return {
    has: (f) => has.get(f) ?? false,
    readBuffer: () => { throw new Error("không đọc được định dạng trên Electron 45"); },
  };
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


/**
 * Theo dõi clipboard bằng thăm dò thích nghi (Electron không có sự kiện đổi clipboard; thăm dò = `readText` bất đồng bộ).
 * Chỉ tồn tại timer khi đang `start()`: tắt = không timer, không đọc clipboard. Mỗi nhịp tự đặt lại timer SAU khi xong việc (không chồng nhịp).
 */
export function createClipWatcher(d: ClipWatcherDeps) {
  let timer: unknown;
  let running = false;
  /** Tăng mỗi lần start()/stop(): nhịp đang dở của lần chạy trước (stop rồi start ngay) thấy số đổi thì bỏ, không đặt thêm timer thứ hai. */
  let epoch = 0;
  let last = "";
  let idle = 0;
  const read = async (): Promise<{ sig: string; text: string }> => {
    const text = (await Promise.resolve(d.clip.readText())) ?? "";
    return { sig: text, text };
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
    const mine = epoch;
    let changed = false;
    try {
      const cur = await read();
      if (cur.sig !== last) {
        last = cur.sig;
        changed = true;
        if (cur.text && !d.consumeTransient?.(cur.text)) {
          // Chụp định dạng riêng tư NGAY trước khi chờ ứng dụng nguồn (bản copy có thể đã đổi sau đó).
          const fmts = await snapshotPrivateFormats(d.clip);
          const app = await appOf();
          if (running && mine === epoch) d.controller.ingest({ text: cur.text, formats: fmts, ...(app ? { app } : {}) });
        }
      }
      d.controller.tick();
    } catch {
      // Đọc clipboard lỗi (đang bị ứng dụng khác giữ): bỏ nhịp này, thử lại nhịp sau. Không ghi nội dung/ngoại lệ chứa nội dung ra log.
    }
    if (mine !== epoch) return; // đã stop()/start() lại trong lúc đọc: chuỗi mới lo
    idle = changed ? 0 : idle + 1;
    if (running) timer = d.setTimer(wrapped, Math.max(250, Math.round(d.baseMs() * idleFactor(idle))));
  }
  const wrapped = (): void => { if (d.guard) d.guard(poll)(); else void poll(); };

  return {
    start(): void {
      if (running) return;
      running = true;
      epoch++;
      idle = 0;
      // Nội dung đang có sẵn khi bật không được lưu: ghi nhớ làm mốc trước nhịp đầu tiên.
      void read().then((c) => { last = c.sig; }, () => { last = ""; });
      timer = d.setTimer(wrapped, Math.max(250, d.baseMs()));
    },
    stop(): void {
      running = false;
      epoch++;
      if (timer !== undefined) { d.clearTimer(timer); timer = undefined; }
      last = "";
    },
    running: () => running,
    /** Island vừa tự ghi vào clipboard (copy/dán thuần): coi là đã thấy, khỏi nhận lại như bản sao chép mới. */
    noteSelfWrite(): void { if (running) void read().then((c) => { last = c.sig; }, () => { /* bỏ qua */ }); },
  };
}
export type ClipWatcher = ReturnType<typeof createClipWatcher>;

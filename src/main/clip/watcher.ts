import { createHash } from "node:crypto";
import { isInputMethodApp } from "../../core/clip-decide";
import { HISTORY_FORMAT, isPrivateClip, PRIVATE_FORMATS, type ClipFormatReader } from "../../core/clip-private";
import type { ClipController } from "./controller";
import type { ClipForeground } from "./types";

/**
 * Phần của `clipboard` (Electron) mà bộ theo dõi dùng (để test bằng đối tượng giả).
 * Electron 44+ ở tiến trình chính: readText/has trả Promise, không còn availableFormats/readBuffer (xem NOTES/electron-45.md).
 */
export interface ClipboardLike {
  readText(): string | Promise<string>;
  has(format: string): boolean | Promise<boolean>;
  /** Dữ liệu thô của một định dạng hệ điều hành (DWORD của CanIncludeInClipboardHistory). Không có → coi là không đọc được. */
  readRaw?(format: string): Promise<Uint8Array | undefined>;
  /** Ảnh PNG đang có trong clipboard. Không có hàm này → chỉ theo dõi chữ. */
  readImage?(): Promise<Uint8Array | undefined>;
}

/**
 * Chụp định dạng riêng tư bằng API bất đồng bộ. Không đọc được → bản chụp ném lỗi → isPrivateClip coi là riêng tư (bỏ còn hơn lưu nhầm).
 * `CanIncludeInClipboardHistory`: công cụ chụp màn hình của Windows cũng đặt cờ này với giá trị 1 (cho phép), nên phải đọc đúng DWORD.
 */
export async function snapshotPrivateFormats(clip: ClipboardLike): Promise<ClipFormatReader & { failed?: true }> {
  const has = new Map<string, boolean>();
  let history: Buffer | undefined;
  try {
    for (const f of [...PRIVATE_FORMATS, HISTORY_FORMAT]) has.set(f, (await clip.has(f)) === true);
    if (has.get(HISTORY_FORMAT)) { const b = await clip.readRaw?.(HISTORY_FORMAT); if (b) history = Buffer.from(b); }
  } catch {
    return { failed: true, has: () => { throw new Error("clipboard bận"); }, readBuffer: () => { throw new Error("clipboard bận"); } };
  }
  return {
    has: (f) => has.get(f) ?? false,
    readBuffer: () => { if (!history) throw new Error("không đọc được định dạng"); return history; },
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
  /** Chờ tối đa bấy nhiêu ms để biết ứng dụng nguồn (khi tên chỉ để hiển thị). */
  appTimeoutMs?: number;
  /** Ứng dụng không bao giờ được lưu. Có danh sách → chờ lâu hơn (`APP_WAIT_EXCLUDED`): tiến trình hỏi tên khởi động nguội mất vài giây. */
  excludedApps?(): readonly string[];
  /** Đồng hồ đo giá của mỗi lần đọc ảnh (test). */
  now?(): number;
  /** Người dùng đang ở trong một cửa sổ của app (đang gõ): phím đi qua tiến trình chính, đừng chặn nó để đọc lại ảnh đã đọc. */
  busy?(): boolean;
}

/** Số nhịp liên tiếp không đổi → nhân chu kỳ (thích nghi): rảnh lâu thì thăm dò thưa đi. */
export function idleFactor(unchangedTicks: number): number {
  if (unchangedTicks < 20) return 1;
  if (unchangedTicks < 80) return 2;
  return 3;
}


/** Chờ tên ứng dụng nguồn khi người dùng có danh sách loại trừ (ms). */
const APP_WAIT_EXCLUDED = 6_000;
/** Clipboard bận lúc hỏi cờ riêng tư: thử lại tối đa chừng này nhịp rồi coi là riêng tư. */
const MAX_BUSY_RETRIES = 3;
/** Chữ dài tối đa bấy nhiêu ký tự mà chưa hỏi ra ứng dụng nguồn thì hỏi lại một lần: mẩu do bộ gõ đặt vào thường rất ngắn. */
const SHORT_TEXT = 16;

/** Tiền tố dấu nhận diện của ảnh (ký tự NUL: không trùng với chữ người dùng chép). */
const IMG = "\u0000img:";
/** Trần thời gian chờ giữa hai lần đọc cùng một ảnh nằm yên (ms). */
const MAX_IMAGE_WAIT = 20_000;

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
  const now = d.now ?? (() => performance.now());
  /** Đọc ảnh tốn (giải mã + nén PNG, ~45 ms với 1080p, ~190 ms với 4K): ảnh nằm yên trong clipboard thì chờ tới lúc này mới đọc lại. */
  let imageDue = 0;
  type Read = { sig: string; text: string; image?: Uint8Array; formats?: ClipFormatReader };
  const read = async (force = false): Promise<Read> => {
    const text = (await Promise.resolve(d.clip.readText())) ?? "";
    // Có chữ thì chữ thắng (Word/Excel chép kèm cả ảnh của đoạn chữ).
    if (text || !d.clip.readImage || (await d.clip.has("image/png")) !== true) return { sig: text, text };
    if (!force && last.startsWith(IMG) && (now() < imageDue || d.busy?.())) return { sig: last, text };
    // Bản copy riêng tư: không đọc điểm ảnh, chỉ báo cho controller biết để ghi lý do bỏ qua.
    const formats = await snapshotPrivateFormats(d.clip);
    if (isPrivateClip(formats)) return { sig: `${IMG}private`, text, image: new Uint8Array(0), formats };
    const t0 = now();
    const image = await d.clip.readImage();
    const t1 = now();
    imageDue = t1 + Math.min(MAX_IMAGE_WAIT, (t1 - t0) * (idle < 40 ? 25 : 100));
    if (!image?.length) return { sig: "", text };
    return { sig: IMG + createHash("sha1").update(image).digest("hex"), text, image, formats };
  };

  /** Lần hỏi trước không có câu trả lời (PowerShell bị chính sách công ty chặn…): đừng bắt mỗi bản copy chờ lâu nữa. */
  let appDead = false;
  /** Hỏi lại cũng không ra: thôi hỏi lại cho tới khi có câu trả lời (máy chặn PowerShell khỏi chờ gấp đôi mỗi bản copy). */
  let retryUseless = false;
  async function appOf(): Promise<string | undefined> {
    if (!d.foreground) return undefined;
    const to = !appDead && (d.excludedApps?.().length ?? 0) > 0 ? APP_WAIT_EXCLUDED : d.appTimeoutMs ?? 400;
    let t: unknown;
    let app: string | undefined, late = false;
    try {
      // Đặt hạn chờ TRƯỚC khi hỏi: bộ hỏi thật tự hết hạn (nguội 6 s) rồi trả rỗng; cùng hạn thì đồng hồ đặt trước nổ trước,
      // nên lần treo đó vẫn tính là "không trả lời" (appDead), không phải câu trả lời rỗng.
      const timeout = new Promise<undefined>((res) => { t = d.setTimer(() => { late = true; res(undefined); }, to); });
      app = await Promise.race([d.foreground.appName(), timeout]);
    } catch { /* không biết nguồn */ } finally { if (t !== undefined) d.clearTimer(t); }
    appDead = late;
    return app;
  }

  /** Clipboard bận giữa lúc xét: nhịp sau xét lại đúng bản copy này. false = đã thử đủ số lần. */
  let busy = 0;
  const retryLater = (prev: string): boolean => {
    if (busy >= MAX_BUSY_RETRIES) { busy = 0; return false; }
    busy++; last = prev;
    return true;
  };
  /** Bản copy chữ: cờ riêng tư và ứng dụng nguồn chỉ có giá trị khi clipboard VẪN là chữ đã đọc; đã đổi thì bỏ, nhịp sau xét bản mới. */
  async function takeText(text: string, prev: string, alive: () => boolean): Promise<void> {
    const formats = await snapshotPrivateFormats(d.clip);
    if (formats.failed && retryLater(prev)) return;
    busy = 0;
    const same = async () => (await Promise.resolve(d.clip.readText())) === text;
    if (!formats.failed && !(await same())) return;
    let app: string | undefined;
    if (!formats.failed && !isPrivateClip(formats)) {
      app = await appOf();
      // Bộ hỏi tên trả rỗng (vd đang ấm nhưng trả chậm) thì mẩu của bộ gõ sẽ lọt: chữ rất ngắn được hỏi thêm một lần.
      // Đã chờ hết hạn (appDead: khởi động nguội quá 6 s hoặc treo) thì không hỏi nữa, vì lúc chờ không thăm dò được, bản copy khác sẽ mất.
      // Vẫn không biết nguồn → vẫn lưu, không bao giờ đoán theo độ dài.
      // Clipboard bận quanh lần hỏi lại → coi như đã đổi: không được làm mất bản copy đang xét.
      const still = () => same().catch(() => false);
      if (!app && d.foreground && !appDead && !retryUseless && text.length <= SHORT_TEXT && alive() && (await still())) {
        const again = await appOf();
        retryUseless = !again;
        // Câu trả lời chỉ thuộc bản copy này khi clipboard vẫn còn nguyên nó; đã đổi thì giữ chữ cũ như khi không biết nguồn.
        if (again && (await still())) app = again;
      }
      if (app) retryUseless = false;
    }
    if (app && !(await same())) return;
    // Chữ do bộ gõ đặt vào khi đang gõ: không phải bản copy, bỏ im lặng (không lastSkip, không báo).
    if (isInputMethodApp(app)) return;
    if (alive()) d.controller.ingest({ text, formats, ...(app ? { app } : {}) });
  }

  async function poll(): Promise<void> {
    if (!running) return;
    const mine = epoch;
    let changed = false;
    try {
      const cur = await read();
      if (cur.sig !== last) {
        const prev = last;
        last = cur.sig;
        changed = true;
        if (cur.image) {
          const app = await appOf();
          if (running && mine === epoch) d.controller.ingest({ text: "", image: cur.image, ...(cur.formats ? { formats: cur.formats } : {}), ...(app ? { app } : {}) });
        } else if (cur.text && !d.consumeTransient?.(cur.text)) {
          await takeText(cur.text, prev, () => running && mine === epoch);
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
      void read(true).then((c) => { last = c.sig; }, () => { last = ""; });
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
    async noteSelfWrite(): Promise<void> { if (running) await read(true).then((c) => { last = c.sig; }, () => { /* bỏ qua */ }); },
  };
}
export type ClipWatcher = ReturnType<typeof createClipWatcher>;

/**
 * "Registry ConsentStore vừa đổi" (app nào đó bắt đầu/ngừng dùng mic, camera, chụp màn hình), do probe tiền cảnh dùng chung báo bằng
 * RegNotifyChangeKeyValue (foreground.ts). Nhờ đó mục Cuộc gọi và hồ sơ không phải sinh `reg.exe` liên tục (~40 tiến trình/phút) để hỏi:
 * có theo dõi thì đọc NGAY khi đổi + đọc dự phòng thưa; probe chết hoặc không mở được khóa thì `live()` = false và bên dùng hỏi theo nhịp cũ.
 */
export interface ConsentWatch {
  live(): boolean;
  /** Gọi khi có thay đổi, và khi việc theo dõi vừa bật/tắt (để bên dùng đọc lại và tính lại nhịp). */
  on(cb: () => void): () => void;
  /** Probe báo một dòng "consent". */
  changed(): void;
  /** Probe dừng/chết. */
  down(): void;
}

/** Gộp loạt ghi liền nhau (Windows ghi vài giá trị một lúc). */
export const CONSENT_DEBOUNCE_MS = 150;
/** Bão ghi (ứng dụng khác ghi liên tục vào ConsentStore) không được làm đọc dày hơn mức này. */
export const CONSENT_MIN_GAP_MS = 3000;
/** Nhịp đọc dự phòng khi đang được theo dõi. */
export const CONSENT_SAFETY_MS = 60_000;

export function createConsentWatch(now: () => number = Date.now): ConsentWatch {
  const subs = new Set<() => void>();
  let live = false, last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fire = () => { timer = undefined; last = now(); for (const cb of [...subs]) { try { cb(); } catch { /* người nghe hỏng */ } } };
  const arm = () => { if (timer) return; timer = setTimeout(fire, Math.max(CONSENT_DEBOUNCE_MS, last + CONSENT_MIN_GAP_MS - now())); (timer as { unref?: () => void }).unref?.(); };
  return {
    live: () => live,
    on(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
    changed() { live = true; arm(); },
    down() { if (!live) return; live = false; arm(); },
  };
}

export const consentWatch = createConsentWatch();
export const isConsentLine = (line: string): boolean => line.startsWith('{"consent"');

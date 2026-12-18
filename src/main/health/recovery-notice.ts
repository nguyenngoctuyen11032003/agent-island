import { dataLabel, recoveryMessage, type RecoveryLike } from "../../core/safe-json";

/**
 * Báo người dùng khi dữ liệu vừa được khôi phục từ bản sao lưu (hoặc bị mất): MỘT thông báo hệ thống cho mỗi đợt.
 * Lõi không import electron: bộ nghe, đồng hồ hẹn giờ và hàm hiện thông báo được truyền vào.
 *
 * - Sự cố xảy ra lúc khởi động (nhiều kho nạp liền nhau) được gom trong `windowMs` thành một thông báo.
 * - Cùng một kho + cùng loại sự cố không báo lại trong lần chạy này (sự kiện được phát lại khi có người nghe mới).
 * - Sau một thông báo, đợt kế tiếp chờ tối thiểu `cooldownMs` (chống dội khi kho hỏng lặp lại).
 * - Nội dung chỉ có tên dữ liệu thân thiện (không đường dẫn, không nội dung file); chi tiết nằm ở Cài đặt › Sức khỏe.
 */
export interface NoticeEvent extends RecoveryLike { at?: number }
export interface RecoveryNoticeDeps {
  /** Đăng ký nghe sự cố (safe-fs `onRecovery`); trả hàm hủy. */
  subscribe(fn: (e: NoticeEvent) => void): () => void;
  /** Hiện thông báo hệ thống. */
  show(n: { title: string; body: string }): void;
  vi(): boolean;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(h: unknown): void;
  now?(): number;
  log?(m: string): void;
  windowMs?: number;
  cooldownMs?: number;
}

export interface RecoveryNoticeHandle { stop(): void; /** Hiện ngay phần đang chờ (dùng khi thoát/kiểm thử). */ flush(): void }

const MAX_NAMES = 4;

/** Câu thông báo cho một đợt sự cố (đã khử trùng). Một sự cố → câu chi tiết; nhiều → tóm tắt + trỏ tới trang Sức khỏe. */
export function noticeText(events: readonly NoticeEvent[], vi: boolean): string {
  if (events.length === 1) return recoveryMessage(events[0]!, vi);
  const names = [...new Set(events.map((e) => dataLabel(e.label, vi)))];
  const shown = names.slice(0, MAX_NAMES).join(", ") + (names.length > MAX_NAMES ? (vi ? ` và ${names.length - MAX_NAMES} mục khác` : ` and ${names.length - MAX_NAMES} more`) : "");
  const lost = events.some((e) => e.kind === "lost");
  const tail = vi ? "Xem Cài đặt › Nâng cao › Sức khỏe." : "See Settings › Advanced › Health.";
  return vi ? `${lost ? "Một số dữ liệu bị hỏng" : "Dữ liệu bị hỏng đã được khôi phục từ bản sao lưu"}: ${shown}. ${tail}`
    : `${lost ? "Some data was damaged" : "Damaged data was restored from backup"}: ${shown}. ${tail}`;
}

/** Câu thông báo khi giao diện sập liên tục và app tạm bỏ cuộc (sau đó tự thử lại). Không chứa chi tiết kỹ thuật. */
export const giveUpNoticeText = (vi: boolean): string =>
  vi ? "Giao diện bị sập liên tục; Agent Island sẽ thử lại sau 1 phút. Chi tiết trong nhật ký." : "The UI keeps crashing; Agent Island will retry in a minute. See the log for details.";

export function wireRecoveryNotice(d: RecoveryNoticeDeps): RecoveryNoticeHandle {
  const setTimer = d.setTimer ?? ((fn, ms) => { const h = setTimeout(fn, ms); (h as { unref?: () => void }).unref?.(); return h; });
  const clearTimer = d.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const now = d.now ?? Date.now;
  const windowMs = d.windowMs ?? 1500;
  const cooldownMs = d.cooldownMs ?? 60_000;
  const seen = new Set<string>();
  let pending: NoticeEvent[] = [];
  let timer: unknown;
  let lastShownAt = -Infinity;
  let stopped = false;

  const fire = () => {
    timer = undefined;
    if (stopped || pending.length === 0) return;
    const batch = pending;
    pending = [];
    lastShownAt = now();
    try {
      const vi = d.vi();
      const body = noticeText(batch, vi);
      d.log?.(`[health] ${body}`);
      d.show({ title: "Agent Island", body });
    } catch (e) { d.log?.(`[health] không hiện được thông báo khôi phục: ${(e as Error).message}`); }
  };
  const schedule = () => {
    if (timer !== undefined) return;
    const wait = Math.max(windowMs, lastShownAt + cooldownMs - now());
    timer = setTimer(fire, wait);
  };

  const off = d.subscribe((e) => {
    if (stopped) return;
    const key = `${e.label}|${e.kind}|${e.problem}`;
    if (seen.has(key)) return;
    seen.add(key);
    pending.push(e);
    schedule();
  });
  return {
    stop() { stopped = true; off(); if (timer !== undefined) clearTimer(timer); timer = undefined; pending = []; },
    flush() { if (timer !== undefined) { clearTimer(timer); } fire(); },
  };
}

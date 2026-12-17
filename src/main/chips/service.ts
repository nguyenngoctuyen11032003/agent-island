/**
 * Dịch vụ chip tiến độ (M5): gom các nguồn chip và phát `ProgressChip[]` với nhịp ≤ 2 lần/giây. KHÔNG import "electron".
 *
 * Nguồn hiện có: tải xuống (downloads.ts). Chip SAO CHÉP KHÔNG được làm: xem NOTES/ent-work.md
 * (Explorer không có API công khai cho tiến độ sao chép của tiến trình khác), nên `copiesSupported` luôn false.
 */
import type { ProgressChip } from "../../core/ent-types";
import { type DlFs, type DownloadsTracker, MAX_CHIPS, createDownloadsTracker } from "./downloads";

export const MIN_EMIT_GAP_MS = 500;
/** Chip sao chép chưa hỗ trợ (không có API đáng tin cậy). */
export const copiesSupported = false;

export interface ChipsDeps {
  /** Thư mục Tải xuống mặc định của người dùng (vd app.getPath("downloads")); dùng khi cấu hình để trống. */
  defaultDownloadsDir: string;
  fs?: DlFs;
  now?: () => number;
  /** Nhận danh sách chip mới (đã giảm nhịp). */
  onChange: (chips: ProgressChip[]) => void;
  totalHint?: (name: string) => number | undefined;
  activePollMs?: number;
  idlePollMs?: number;
}

export interface ChipsConfig { downloads: boolean; downloadsDir: string; copies?: boolean }

export interface ChipsService {
  /** Áp cấu hình (settings.ent.chips): bật/tắt, đổi thư mục. Gọi lại được nhiều lần. */
  configure(cfg: ChipsConfig): void;
  state(): ProgressChip[];
  dismiss(id: unknown): boolean;
  /** Đường dẫn tệp của chip để mở thư mục chứa (người tích hợp dùng shell.showItemInFolder). */
  pathOf(id: unknown): string | undefined;
  stop(): void;
}

export function createChipsService(deps: ChipsDeps): ChipsService {
  const now = deps.now ?? Date.now;
  let tracker: DownloadsTracker | undefined;
  let curDir = "";
  let chips: ProgressChip[] = [];
  let lastEmitAt = -Infinity;
  let lastSig = "";
  let pending: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    pending = undefined;
    const sig = JSON.stringify(chips);
    if (sig === lastSig) return;
    lastSig = sig;
    lastEmitAt = now();
    deps.onChange(chips.map((c) => ({ ...c })));
  };

  /** Phát ngay nếu đã ≥ 500 ms kể từ lần phát trước; không thì hẹn một lần phát cuối (gộp các thay đổi giữa chừng). */
  const request = (next: ProgressChip[]) => {
    chips = next.slice(0, MAX_CHIPS);
    const wait = lastEmitAt + MIN_EMIT_GAP_MS - now();
    if (wait <= 0) { if (pending) { clearTimeout(pending); pending = undefined; } flush(); return; }
    if (!pending) { pending = setTimeout(flush, wait); pending.unref?.(); }
  };

  const teardown = () => {
    tracker?.stop();
    tracker = undefined;
    if (pending) { clearTimeout(pending); pending = undefined; }
  };

  const svc: ChipsService = {
    configure(cfg) {
      const dir = (typeof cfg.downloadsDir === "string" && cfg.downloadsDir.trim()) || deps.defaultDownloadsDir;
      if (!cfg.downloads || !dir) { teardown(); curDir = ""; request([]); return; }
      if (tracker && dir === curDir) return;
      teardown();
      curDir = dir;
      tracker = createDownloadsTracker({
        dir, fs: deps.fs, now, totalHint: deps.totalHint, activePollMs: deps.activePollMs, idlePollMs: deps.idlePollMs,
        onChange: (list) => request(list),
      });
      tracker.start();
    },
    state: () => chips.map((c) => ({ ...c })),
    dismiss(id) {
      if (typeof id !== "string" || !tracker) return false;
      return tracker.dismiss(id);
    },
    pathOf(id) {
      return typeof id === "string" ? tracker?.pathOf(id) : undefined;
    },
    stop() { teardown(); curDir = ""; chips = []; },
  };
  return svc;
}

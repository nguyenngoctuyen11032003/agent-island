import type { ShelfItem } from "../core/types";
import type { ShelfMode, ShelfSettings, ShelfStats } from "../core/m8-types";
import { lanAddress } from "./shelf/lan";
import { ShareService, type ShareInfo } from "./shelf/share";
import { ShelfStore, type AddResult, type SetModeResult, type ShelfRecord, type ShelfStoreOptions } from "./shelf/store";

export { dispositionName, SHARE_LIFETIME_MS } from "./shelf/share";
export type { ShelfItem, ShareInfo, ShelfRecord, AddResult, SetModeResult };

/**
 * Kệ tạm (M8: Shelf kéo thả). Ghép hai mô-đun:
 *  - `shelf/store.ts` — các mục, giữ đường dẫn / sao chép (thư mục `shelf-copies`), tự dọn bản sao hết hạn bằng một timer;
 *  - `shelf/share.ts` — chia sẻ cho điện thoại bằng liên kết 10 phút qua mạng nội bộ.
 * Quy tắc: tệp gốc của người dùng KHÔNG BAO GIỜ bị xóa; chỉ bản sao do Shelf tạo mới bị dọn.
 */
export class Shelf {
  readonly store: ShelfStore;
  readonly sharing: ShareService;

  constructor(file: string | null = null, address: () => string | null = lanAddress, opts: Omit<ShelfStoreOptions, "file"> = {}) {
    this.sharing = new ShareService((id) => this.store.get(id), address);
    this.store = new ShelfStore({ ...opts, file, onGone: (id) => { this.sharing.endForItem(id); opts.onGone?.(id); } });
  }

  /** Tương thích cũ: mảng mục hiện tại. */
  get items(): ShelfItem[] { return this.store.items; }
  /** Tương thích cũ: index.ts gán `shelf.onChange = pushState`. Nhiều người nghe: dùng `subscribe`. */
  get onChange(): () => void { return this.store.onChange; }
  set onChange(fn: () => void) { this.store.onChange = fn; }
  subscribe(cb: () => void): () => void { return this.store.subscribe(cb); }

  /** Nối nguồn cài đặt thật (mode mặc định, giới hạn MB, tự dọn). */
  configure(o: { settings?: () => ShelfSettings }) { this.store.configure(o); }
  /** Cài đặt vừa đổi: tính lại hạn các bản sao và dọn. */
  applySettings() { this.store.applySettings(); }

  list(): ShelfRecord[] { return this.store.list(); }
  get(id: string): ShelfRecord | undefined { return this.store.get(id); }
  stats(): ShelfStats { return this.store.stats(); }
  /** Thêm đường dẫn. `mode` bỏ trống = chế độ mặc định trong cài đặt. Trả các mục mới + các đường dẫn bị bỏ qua (kèm lý do). */
  add(paths: readonly string[], opts: { mode?: ShelfMode } = {}): Promise<AddResult> { return this.store.add(paths, opts); }
  /** Thêm nội dung dán (ảnh/đoạn chữ) thành bản sao. */
  addBytes(name: string, bytes: Uint8Array): Promise<AddResult> { return this.store.addBytes(name, bytes); }
  setMode(id: string, mode: ShelfMode): Promise<SetModeResult> { return this.store.setMode(id, mode); }
  remove(id: string) { this.store.remove(id); }
  /** Xóa mọi mục và mọi bản sao do Shelf tạo (tệp gốc nguyên vẹn). */
  clear() { this.store.clear(); }
  sweep(): number { return this.store.sweep(); }

  /** Số liên kết đang sống. */
  get activeShares() { return this.sharing.activeShares; }
  share(id: string, vi = true): Promise<ShareInfo> { return this.sharing.share(id, vi); }

  stop() { this.sharing.stop(); this.store.stop(); }
}

import type { ClipImage, ClipItem } from "./m8-types";

/**
 * Kho lịch sử clipboard trong RAM (Prompt 12.4). Lõi thuần: đồng hồ truyền vào, không fs/electron.
 * - `maxItems` giới hạn số mục CHƯA ghim (mục cũ nhất bị đẩy ra); mục ghim không bị đẩy/hết hạn nhưng tối đa MAX_PINNED.
 * - Hết hạn theo `ttlMs` kể từ lần sao chép gần nhất; mục ghim không hết hạn.
 * - Sao chép lại nội dung đã có → đưa lên đầu (giữ id và ghim), không tạo mục mới.
 * - Ảnh: nhận trùng theo `hash`; tổng dung lượng ảnh không quá MAX_IMAGE_TOTAL (ảnh chưa ghim cũ nhất bị đẩy ra trước).
 * - Không bao giờ ghi nội dung ra log (kho không có log).
 */
export const MAX_PINNED = 50;
/** Ảnh gốc nằm trong RAM nên phải có trần: một ảnh / tất cả ảnh (byte PNG). */
export const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
export const MAX_IMAGE_TOTAL = 64 * 1024 * 1024;
/** Từ khóa tìm được mục ảnh, ngoài nhãn "Ảnh 1920×1080" và tên ứng dụng. */
const IMAGE_WORDS = "anh chup man hinh hinh image picture screenshot";

export interface ClipStoreOptions {
  now(): number;
  maxItems: number;
  ttlMs: number;
}
export interface ClipAddResult { item: ClipItem; created: boolean }

/** Bỏ dấu, đ → d, hạ chữ thường: "Nguyễn Đức" → "nguyen duc". */
export function foldText(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase();
}

export function createClipStore(o: ClipStoreOptions) {
  let items: ClipItem[] = []; // mới → cũ
  let seq = 0;
  let maxItems = o.maxItems;
  let ttlMs = o.ttlMs;

  const imageBytes = (of: (i: ClipItem) => boolean): number => items.reduce((n, i) => n + (i.image && of(i) ? i.image.bytes : 0), 0);

  /** Đẩy mục chưa ghim dư ra khỏi cuối danh sách. */
  function trim(): boolean {
    let n = 0, cut = false;
    let bytes = imageBytes((i) => i.pinned);
    const keep: ClipItem[] = [];
    for (const i of items) {
      if (i.pinned) { keep.push(i); continue; }
      const size = i.image?.bytes ?? 0;
      if (n >= maxItems || (size > 0 && bytes + size > MAX_IMAGE_TOTAL)) { cut = true; continue; }
      keep.push(i); n++; bytes += size;
    }
    if (cut) items = keep;
    return cut;
  }

  const store = {
    /** Mới → cũ, mục ghim lên trước. Trả bản sao (không lộ mảng nội bộ). */
    list(): ClipItem[] {
      const p = items.filter((i) => i.pinned), u = items.filter((i) => !i.pinned);
      return [...p, ...u].map((i) => ({ ...i }));
    },
    get(id: number): ClipItem | undefined { const i = items.find((x) => x.id === id); return i ? { ...i } : undefined; },
    get size() { return items.length; },
    get pinnedCount() { return items.reduce((n, i) => n + (i.pinned ? 1 : 0), 0); },
    add(text: string, app?: string, image?: ClipImage): ClipAddResult {
      const ts = o.now();
      const at = items.findIndex((i) => (image ? i.image?.hash === image.hash : !i.image && i.text === text));
      if (at >= 0) {
        const [it] = items.splice(at, 1);
        it!.ts = ts;
        if (app) it!.app = app;
        items.unshift(it!);
        return { item: { ...it! }, created: false };
      }
      const it: ClipItem = { id: ++seq, text, ts, pinned: false, ...(app ? { app } : {}), ...(image ? { image } : {}) };
      items.unshift(it);
      trim();
      return { item: { ...it }, created: true };
    },
    /** Xóa mục hết hạn; trả true nếu có thay đổi. Mục ghim không hết hạn. */
    expire(): boolean {
      const now = o.now();
      const before = items.length;
      items = items.filter((i) => i.pinned || now - i.ts < ttlMs);
      return items.length !== before;
    },
    /** Ghim/bỏ ghim. Ghim vượt MAX_PINNED, hoặc ảnh ghim vượt MAX_IMAGE_TOTAL → false. */
    pin(id: number, on: boolean): boolean {
      const i = items.find((x) => x.id === id);
      if (!i) return false;
      if (on && !i.pinned && store.pinnedCount >= MAX_PINNED) return false;
      if (on && !i.pinned && i.image && imageBytes((x) => x.pinned) + i.image.bytes > MAX_IMAGE_TOTAL) return false;
      i.pinned = on;
      if (!on) trim();
      return true;
    },
    remove(id: number): boolean {
      const n = items.length;
      items = items.filter((i) => i.id !== id);
      return items.length !== n;
    },
    /** Xóa hết (kể cả mục ghim). */
    clear(): boolean { const had = items.length > 0; items = []; return had; },
    /** Tìm: bỏ dấu, không phân biệt hoa thường; mọi từ của truy vấn phải có mặt (cả trong tên ứng dụng nguồn). */
    search(q: string): ClipItem[] {
      const terms = foldText(q).split(/\s+/).filter(Boolean);
      if (terms.length === 0) return store.list();
      return store.list().filter((i) => {
        const hay = foldText(i.text + " " + (i.app ?? "") + (i.image ? ` ${IMAGE_WORDS}` : ""));
        return terms.every((t) => hay.includes(t));
      });
    },
    setLimits(next: { maxItems: number; ttlMs: number }): boolean {
      maxItems = Math.max(1, Math.floor(next.maxItems));
      ttlMs = Math.max(1, next.ttlMs);
      const a = trim();
      const b = store.expire();
      return a || b;
    },
    /** Nạp lại từ đĩa (đã kiểm). Giữ thứ tự mới → cũ, cấp lại bộ đếm id. */
    restore(saved: readonly ClipItem[]): void {
      items = saved.map((i) => ({ ...i })).sort((a, b) => b.ts - a.ts);
      seq = items.reduce((m, i) => Math.max(m, i.id), seq);
      trim();
      store.expire();
    },
    /** Mục sớm nhất sẽ hết hạn (ms epoch) hoặc undefined nếu không có; để hẹn giờ dọn đúng lúc, khỏi poll. */
    nextExpiry(): number | undefined {
      let at: number | undefined;
      for (const i of items) if (!i.pinned) at = at === undefined ? i.ts + ttlMs : Math.min(at, i.ts + ttlMs);
      return at;
    },
  };
  return store;
}
export type ClipStore = ReturnType<typeof createClipStore>;

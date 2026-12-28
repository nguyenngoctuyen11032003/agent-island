import { createHash } from "node:crypto";
import { decideClip, isInputMethodApp, type ClipFormats } from "../../core/clip-decide";
import { createClipStore, type ClipStore } from "../../core/clip-store";
import type { ClipItem, ClipSettings, ClipSkipReason } from "../../core/m8-types";
import { createClipPersist, type ClipFs } from "./persist";
import type { ClipImageInfo, ClipStatusEx, SecretBox } from "./types";

/**
 * Bộ điều khiển lịch sử clipboard: ghép quyết định (core/clip-decide) + kho RAM (core/clip-store) + lưu đĩa mã hóa (persist).
 * Không import electron: đồng hồ, fs, hộp mã hóa, hẹn giờ đều truyền vào → test được bằng đồng hồ giả.
 * Không bao giờ ghi nội dung clipboard ra log (chỉ đếm/lý do).
 */
export interface ClipControllerDeps {
  now(): number;
  settings(): ClipSettings;
  box?: SecretBox;
  fs: ClipFs;
  /** Đường dẫn clip.bin. */
  file: string;
  log?(msg: string): void;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(h: unknown): void;
  /** Chờ trước khi ghi đĩa sau thay đổi (gộp nhiều lần sao chép). */
  saveDelayMs?: number;
  /** Đọc kích thước + dựng ảnh xem trước. Không cắm → không nhận ảnh. */
  describeImage?(png: Uint8Array): ClipImageInfo | undefined;
}

/** `image`: ảnh PNG gốc (khi đó `text` bỏ trống). */
export interface IngestInput { text: string; image?: Uint8Array; formats?: ClipFormats; app?: string }
export type IngestResult = { stored: true; item: ClipItem; created: boolean } | { stored: false; reason: ClipSkipReason };

const keyOf = (s: ClipSettings) => JSON.stringify([s.enabled, s.persist, s.maxItems, s.ttlMinutes]);

export function createClipController(d: ClipControllerDeps) {
  const settle = d.setTimer ?? ((fn: () => void, ms: number) => { const t = setTimeout(fn, ms); t.unref?.(); return t; });
  const unsettle = d.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const persist = createClipPersist({ file: d.file, ...(d.box ? { box: d.box } : {}), fs: d.fs });
  const cfg = d.settings();
  const store: ClipStore = createClipStore({ now: d.now, maxItems: cfg.maxItems, ttlMs: cfg.ttlMinutes * 60_000 });
  const listeners = new Set<() => void>();
  /** Ảnh PNG gốc theo hash: CHỈ trong RAM, không bao giờ ghi ra đĩa. Mục mất đi thì ảnh cũng được bỏ. */
  const blobs = new Map<string, Uint8Array>();
  let active = false;
  let lastSkip: ClipSkipReason | undefined;
  let prevKey = "";
  let wrote = false; // đã từng ghi/đọc file trong phiên này (để biết có cần xóa khi tắt)
  let saveTimer: unknown;
  let dirty = false;

  function dropOrphans(): void {
    if (blobs.size === 0) return;
    const used = new Set(store.list().map((i) => i.image?.hash));
    for (const h of [...blobs.keys()]) if (!used.has(h)) blobs.delete(h);
  }
  const notify = () => { dropOrphans(); for (const l of [...listeners]) { try { l(); } catch { /* người nghe hỏng không chặn người khác */ } } };
  const persistOn = (s: ClipSettings) => s.enabled && s.persist && persist.canEncrypt();

  function flush(): void {
    if (saveTimer !== undefined) { unsettle(saveTimer); saveTimer = undefined; }
    if (!dirty) return;
    dirty = false;
    if (!persistOn(d.settings())) return;
    if (persist.save(store.list().filter((i) => !i.image))) wrote = true;
    else d.log?.("không ghi được clip.bin (giữ trong RAM)");
  }
  function saveSoon(): void {
    dirty = true;
    if (!persistOn(d.settings()) || saveTimer !== undefined) return;
    saveTimer = settle(() => { saveTimer = undefined; flush(); }, d.saveDelayMs ?? 800);
  }

  /** Nạp lịch sử đã lưu, bỏ mẩu gõ của bộ gõ mà bản cũ đã lỡ lưu (mục đã ghim là do người dùng chọn giữ); có bỏ thì ghi lại tệp. */
  function restoreSaved(): void {
    const saved = persist.load();
    const kept = saved.filter((i) => i.pinned || !isInputMethodApp(i.app));
    store.restore(kept);
    if (kept.length < saved.length) saveSoon();
  }

  /** Đọc lại cài đặt: bật/tắt, giới hạn, lưu đĩa. Gọi khi khởi động và mỗi lần cài đặt đổi. */
  function applySettings(): void {
    const s = d.settings();
    const key = keyOf(s);
    if (key === prevKey) return;
    const [wasEnabled, wasPersist] = prevKey ? (JSON.parse(prevKey) as [boolean, boolean]) : [false, false];
    prevKey = key;
    if (!s.enabled) {
      // Tắt hẳn: xóa RAM và file (riêng tư). Dừng module (thoát app) KHÔNG đi đường này, chỉ gọi stop().
      const had = store.size > 0;
      store.clear(); lastSkip = undefined; dirty = false;
      if (saveTimer !== undefined) { unsettle(saveTimer); saveTimer = undefined; }
      if (wasEnabled || wrote || wasPersist) { persist.remove(); wrote = false; }
      if (had || wasEnabled) notify();
      return;
    }
    store.setLimits({ maxItems: s.maxItems, ttlMs: s.ttlMinutes * 60_000 });
    if (s.persist) {
      if (persist.canEncrypt()) {
        if (!wasEnabled && store.size === 0) { restoreSaved(); wrote = true; } // vừa bật / vừa khởi động: nạp lại lịch sử đã lưu
        else if (!wasPersist) { dirty = true; flush(); } // vừa bật "lưu đĩa": ghi ngay lịch sử hiện có
        else saveSoon();
      }
    } else if (wasPersist || wrote) { persist.remove(); wrote = false; dirty = false; }
    notify();
  }

  return {
    store,
    start(): void { active = true; prevKey = ""; applySettings(); },
    /** Dừng (thoát app/tắt module): ghi nốt lịch sử đã mã hóa rồi xóa RAM. File giữ nguyên để lần sau nạp lại. */
    stop(): void { flush(); active = false; store.clear(); blobs.clear(); prevKey = ""; lastSkip = undefined; },
    applySettings,
    ingest(i: IngestInput): IngestResult {
      const s = d.settings();
      if (!active || !s.enabled) return { stored: false, reason: "disabled" };
      const r = decideClip({ text: i.text, ...(i.image ? { image: { bytes: i.image.length } } : {}), ...(i.formats ? { formats: i.formats } : {}), ...(i.app ? { app: i.app } : {}), settings: s });
      if (!r.store) {
        // Chữ trống không phải "bỏ qua" đáng báo; "duplicate" ở đây không bao giờ xảy ra với chữ có nội dung.
        if (i.image || i.text.trim() !== "") { lastSkip = r.reason; notify(); }
        return { stored: false, reason: r.reason };
      }
      let a: ReturnType<ClipStore["add"]>;
      if (i.image) {
        const info = d.describeImage?.(i.image);
        if (!info) return { stored: false, reason: "duplicate" }; // không giải mã được: coi như không có gì mới
        const hash = createHash("sha256").update(i.image).digest("hex");
        a = store.add(`Ảnh ${info.w}×${info.h}`, i.app, { ...info, hash, bytes: i.image.length });
        blobs.set(hash, i.image);
      } else a = store.add(i.text, i.app);
      saveSoon();
      notify();
      return { stored: true, item: a.item, created: a.created };
    },
    /** Dọn mục hết hạn. Gọi mỗi nhịp theo dõi và trước mỗi lần đọc. */
    tick(): void { if (active && store.expire()) { saveSoon(); notify(); } },
    list(): ClipItem[] { if (active && store.expire()) { saveSoon(); notify(); } return active ? store.list() : []; },
    search(q: string): ClipItem[] { if (active && store.expire()) { saveSoon(); notify(); } return active ? store.search(q) : []; },
    textOf(id: number): string | undefined { return active ? store.get(id)?.text : undefined; },
    /** Ảnh PNG gốc của mục ảnh; undefined nếu là mục chữ hoặc không còn. */
    imageOf(id: number): Uint8Array | undefined { const h = active ? store.get(id)?.image?.hash : undefined; return h ? blobs.get(h) : undefined; },
    pin(id: number, on: boolean): boolean { const ok = active && store.pin(id, on); if (ok) { saveSoon(); notify(); } return ok; },
    remove(id: number): boolean { const ok = active && store.remove(id); if (ok) { saveSoon(); notify(); } return ok; },
    /** Xóa hết kể cả mục ghim, và xóa cả file đã lưu. */
    clear(): void { store.clear(); lastSkip = undefined; dirty = false; if (saveTimer !== undefined) { unsettle(saveTimer); saveTimer = undefined; } if (wrote || d.settings().persist) { persist.remove(); wrote = false; } notify(); },
    status(watching: boolean): ClipStatusEx {
      const s = d.settings();
      if (active && store.expire()) { dropOrphans(); saveSoon(); }
      const on = persistOn(s);
      return { enabled: s.enabled, count: active ? store.size : 0, pinned: active ? store.pinnedCount : 0, persisted: on, encrypted: persist.canEncrypt(), persistWanted: s.persist, watching, ...(lastSkip ? { lastSkip } : {}) };
    },
    onChange(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; },
    flush,
  };
}
export type ClipController = ReturnType<typeof createClipController>;

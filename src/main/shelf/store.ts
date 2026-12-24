import { randomUUID } from "node:crypto";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { constants, existsSync, lstatSync, readdirSync, rmSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { ShelfItem } from "../../core/types";
import { DEFAULT_SHELF_SETTINGS, type ShelfMode, type ShelfSettings, type ShelfStats } from "../../core/m8-types";
import { decideMode, expiryFor, isExpired, nextExpiry, SHELF_MAX_ITEMS, sumStats, timerDelay, type ShelfNote, type ShelfSkip } from "../../core/shelf-core";
import { classify, copyDirFor, copyPathFor, isCopyRoot, isOwnCopyPath } from "./paths";

import { readJsonSafe, writeJsonAtomic } from "../safe-fs";
/**
 * Một mục của kệ. `path` là đường dẫn THỰC DÙNG (kéo ra, chia sẻ): tệp gốc khi mode "path", bản sao khi mode "copy".
 * `source` luôn là tệp/thư mục gốc người dùng thả vào — Shelf KHÔNG BAO GIỜ xóa nó.
 */
export interface ShelfRecord extends ShelfItem {
  mode: ShelfMode;
  source: string;
  /** Chỉ bản sao có hạn. 0 = không hết hạn. */
  expiresAt: number;
  /** Lúc tạo bản sao, khi muộn hơn lúc thêm vào kệ (đổi "giữ đường dẫn" → "sao chép"): hạn tự dọn tính từ đây. */
  copiedAt?: number;
  /** Lý do đã chuyển từ "sao chép" sang "giữ đường dẫn". */
  note?: ShelfNote;
}

export interface SkippedPath { path: string; reason: ShelfSkip }
export interface AddResult { added: ShelfRecord[]; skipped: SkippedPath[] }
export type SetModeResult = { ok: true; entry: ShelfRecord } | { ok: false; reason: ShelfNote | "not-found" | "source-missing" | "disabled" };

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}
export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
};

export interface ShelfStoreOptions {
  /** Tệp lưu danh sách (null = chỉ trong bộ nhớ). */
  file?: string | null;
  /** Thư mục bản sao; mặc định <thư mục của file>/shelf-copies. Phải tên `shelf-copies`, không thì chế độ sao chép bị tắt. */
  copyRoot?: string | null;
  settings?: () => ShelfSettings;
  clock?: Clock;
  /** Gọi sau khi một mục rời kệ (để kết thúc liên kết chia sẻ). */
  onGone?: (id: string) => void;
}

const safeLstat = (p: string) => { try { return lstatSync(p); } catch { return null; } };
const norm = (p: string) => p.toLowerCase();

/**
 * Kho các mục của kệ: lưu/đọc, thêm (giữ đường dẫn hoặc sao chép), đổi chế độ, xóa, dọn bản sao hết hạn bằng MỘT timer
 * (chỉ tồn tại khi có bản sao có hạn). Quy tắc sống còn: chỉ xóa thư mục <gốc>/<id> do chính Shelf tạo; không bao giờ động tới `source`.
 */
export class ShelfStore {
  items: ShelfRecord[] = [];
  /** Người nghe thay đổi (index.ts đặt pushState, feature shf phát `shf:changed`). */
  private listeners = new Set<() => void>();
  onChange: () => void = () => {};
  private file: string | null;
  private copyRoot: string | null;
  private settings: () => ShelfSettings;
  private clock: Clock;
  private onGone: (id: string) => void;
  private timer: unknown = null;
  /** shelf.json có nhưng đang bị khóa lúc mở app. */
  private locked = false;
  private queue: Promise<unknown> = Promise.resolve();
  private uncSeen = new Map<string, { at: number; missing: boolean }>();

  constructor(o: ShelfStoreOptions = {}) {
    this.file = o.file ?? null;
    const root = o.copyRoot !== undefined ? o.copyRoot : this.file ? join(dirname(this.file), "shelf-copies") : null;
    this.copyRoot = isCopyRoot(root) ? resolve(root) : null;
    this.settings = o.settings ?? (() => DEFAULT_SHELF_SETTINGS);
    this.clock = o.clock ?? realClock;
    this.onGone = o.onGone ?? (() => {});
    // Danh sách hỏng/bị khóa thì "không có trong danh sách" không có nghĩa là rác: tệp gốc có thể đã mất, bản sao là bản duy nhất.
    if (this.load()) this.cleanOrphans(); else this.rescueCopies();
    this.sweep();
  }

  /** Đổi nguồn cài đặt sau khi tạo (feature shf nối vào cài đặt thật). */
  configure(o: { settings?: () => ShelfSettings; onGone?: (id: string) => void }) {
    if (o.settings) this.settings = o.settings;
    if (o.onGone) this.onGone = o.onGone;
  }

  subscribe(cb: () => void): () => void { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() {
    try { this.onChange(); } catch { /* người nghe lỗi không làm hỏng kệ */ }
    for (const l of [...this.listeners]) { try { l(); } catch { /* idem */ } }
  }

  // ───────────────────────── lưu/đọc ─────────────────────────
  /** Trả false khi danh sách vừa đọc KHÔNG đầy đủ (tệp hỏng, bị khóa, hoặc lấy từ bản lưu cũ hơn). */
  private load(): boolean {
    if (!this.file) return true;
    // M11: nạp tự sửa (hỏng/cụt → shelf.json.bak, báo qua safe-fs). Chưa có file hoặc không phải mảng → kệ trống.
    const read = readJsonSafe<unknown[]>(this.file, { label: "shelf", shape: (v) => (Array.isArray(v) ? v : undefined) });
    this.locked = read.unreadable;
    const complete = !read.restored && !read.lost && !read.unreadable;
    const raw = read.value;
    if (!raw) return complete;
    try {
      const out: ShelfRecord[] = [];
      for (const r of raw as Array<Partial<ShelfRecord>>) {
        if (!r || typeof r !== "object" || typeof r.path !== "string" || typeof r.id !== "string" || !isAbsolute(r.path)) continue;
        const mode: ShelfMode = r.mode === "copy" ? "copy" : "path";
        // Bản sao phải nằm đúng <gốc>/<id>/<tệp>: shelf.json bị sửa trỏ ra ngoài thì bỏ mục (KHÔNG xóa gì).
        if (mode === "copy" && !(this.copyRoot && isOwnCopyPath(this.copyRoot, r.id, r.path))) continue;
        out.push({
          id: r.id, name: typeof r.name === "string" ? r.name : basename(r.path), path: r.path, size: typeof r.size === "number" ? r.size : 0, dir: !!r.dir,
          addedAt: typeof r.addedAt === "number" ? r.addedAt : this.clock.now(), mode,
          source: mode === "copy" && typeof r.source === "string" && isAbsolute(r.source) ? r.source : r.path,
          expiresAt: mode === "copy" && typeof r.expiresAt === "number" ? r.expiresAt : 0,
          ...(mode === "copy" && typeof r.copiedAt === "number" ? { copiedAt: r.copiedAt } : {}),
          ...(r.note ? { note: r.note } : {}),
        });
        if (out.length >= SHELF_MAX_ITEMS) break;
      }
      this.items = out.map((i) => ({ ...i, missing: !existsSync(i.path) }));
    } catch { this.items = []; return false; }
    return complete;
  }

  /** Đưa các bản sao không còn trong danh sách trở lại kệ (không biết tệp gốc nữa nên `source` là chính bản sao); hạn tự dọn tính lại từ bây giờ. */
  private rescueCopies() {
    const root = this.copyRoot;
    if (!root || !existsSync(root)) return;
    const known = new Set(this.items.map((i) => i.id)), now = this.clock.now();
    let found = 0;
    try {
      for (const d of readdirSync(root, { withFileTypes: true })) {
        if (this.items.length >= SHELF_MAX_ITEMS) break;
        const dir = d.isDirectory() && !known.has(d.name) ? copyDirFor(root, d.name) : null;
        if (!dir) continue;
        const f = readdirSync(dir, { withFileTypes: true }).find((x) => x.isFile());
        if (!f) continue;
        const path = join(dir, f.name);
        this.items.push({ id: d.name, name: f.name, path, source: path, size: statSync(path).size, dir: false, addedAt: now, mode: "copy", expiresAt: expiryFor("copy", now, this.settings().autoCleanMinutes) });
        found++;
      }
    } catch { /* đọc được tới đâu hay tới đó; không xóa gì */ }
    if (found && !this.locked) this.save(); // đang bị khóa: danh sách thật còn nguyên trên đĩa, đừng ghi đè
  }

  private save() {
    if (!this.file) return;
    // Trước đây ghi thẳng (chết giữa chừng = file cụt); nay ghi tạm → đổi tên + .bak.
    try { writeJsonAtomic(this.file, this.items.map(({ missing: _m, ...i }) => i), { backup: { minIntervalMs: 60_000 } }); } catch { /* im lặng */ }
  }

  // ───────────────────────── xóa bản sao (chỉ do Shelf tạo) ─────────────────────────
  /** Xóa thư mục bản sao <gốc>/<id> của mục. Không bao giờ chạm `source`; id lạ hoặc gốc sai tên → không làm gì. */
  private removeCopy(rec: { id: string; mode: ShelfMode }) {
    if (rec.mode !== "copy" || !this.copyRoot) return;
    const dir = copyDirFor(this.copyRoot, rec.id);
    if (!dir || dirname(dir) !== this.copyRoot) return;
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); } catch { /* khóa tệp: để lần mở sau dọn mồ côi */ }
  }

  /** Thư mục con của gốc bản sao không thuộc mục nào (sót lại sau lỗi/tắt máy đột ngột) → xóa. Chỉ thư mục, chỉ trong gốc. */
  private cleanOrphans() {
    const root = this.copyRoot;
    if (!root || !existsSync(root)) return;
    try {
      const known = new Set(this.items.filter((i) => i.mode === "copy").map((i) => i.id));
      for (const d of readdirSync(root, { withFileTypes: true })) {
        if (!d.isDirectory() || known.has(d.name)) continue;
        const dir = copyDirFor(root, d.name);
        if (dir && dirname(dir) === root) { try { rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); } catch { /* bỏ qua */ } }
      }
    } catch { /* không đọc được: bỏ qua */ }
  }

  // ───────────────────────── truy vấn ─────────────────────────
  private isMissing(i: ShelfRecord): boolean {
    if (classify(i.path) !== "unc") return !existsSync(i.path);
    // Ổ mạng: stat có thể treo vài giây nếu máy chủ tắt → chỉ kiểm lại mỗi 30 giây.
    const c = this.uncSeen.get(i.id), now = this.clock.now();
    if (c && now - c.at < 30_000) return c.missing;
    const missing = !existsSync(i.path);
    this.uncSeen.set(i.id, { at: now, missing });
    return missing;
  }

  /** Danh sách hiện tại, cập nhật cờ `missing` (tệp nguồn/bản sao bị xóa hoặc di chuyển → missing, không ném lỗi). */
  list(): ShelfRecord[] {
    for (const i of this.items) i.missing = this.isMissing(i);
    return this.items;
  }
  get(id: string) { return this.items.find((i) => i.id === id); }
  stats(): ShelfStats { return sumStats(this.items); }
  private copiedBytes() { return sumStats(this.items).copiedBytes; }
  get copiesEnabled() { return this.copyRoot !== null; }

  // ───────────────────────── thêm ─────────────────────────
  /** Thêm các đường dẫn. Tuần tự hóa các lần gọi (sao chép bất đồng bộ nhưng kiểm trùng/giới hạn luôn nhất quán). */
  add(paths: readonly string[], opts: { mode?: ShelfMode } = {}): Promise<AddResult> {
    const run = this.queue.then(() => this.addNow(paths, opts));
    this.queue = run.catch(() => {});
    return run;
  }

  private async addNow(paths: readonly string[], opts: { mode?: ShelfMode }): Promise<AddResult> {
    const cfg = this.settings();
    const result: AddResult = { added: [], skipped: [] };
    if (!cfg.enabled) { for (const p of paths) result.skipped.push({ path: String(p), reason: "disabled" }); return result; }
    const requested: ShelfMode = opts.mode === "copy" || opts.mode === "path" ? opts.mode : cfg.mode;
    for (const p of paths) {
      const skip = (reason: ShelfSkip) => result.skipped.push({ path: String(p), reason });
      const kind = typeof p === "string" ? classify(p) : "other";
      if ((kind !== "drive" && kind !== "unc") || !isAbsolute(p)) { skip("invalid"); continue; }
      if (this.items.some((i) => norm(i.source) === norm(p) || norm(i.path) === norm(p))) { skip("duplicate"); continue; }
      if (this.items.length >= SHELF_MAX_ITEMS) { skip("limit"); continue; }
      const st = safeLstat(p);
      if (!st) { skip("missing"); continue; }
      // Không theo liên kết (symlink/junction): tránh đưa tệp ngoài ý muốn vào kệ hoặc sao chép nó.
      if (st.isSymbolicLink()) { skip("link"); continue; }
      if (!st.isFile() && !st.isDirectory()) { skip("invalid"); continue; }
      const id = randomUUID();
      const addedAt = this.clock.now();
      const size = st.isFile() ? st.size : 0;
      let d = decideMode({ requested, isDir: st.isDirectory(), isUnc: kind === "unc", size, maxCopyMB: cfg.maxCopyMB, copiedBytes: this.copiedBytes() });
      if (d.mode === "copy" && !this.copyRoot) d = { mode: "path", note: "copy-failed" };
      let path = p;
      if (d.mode === "copy") {
        const dst = await this.makeCopy(id, p, basename(p), size);
        if (dst) path = dst; else d = { mode: "path", note: "copy-failed" };
      }
      const rec: ShelfRecord = {
        id, name: basename(p), path, source: p, size, dir: st.isDirectory(), addedAt, mode: d.mode,
        expiresAt: expiryFor(d.mode, addedAt, cfg.autoCleanMinutes), ...(d.note ? { note: d.note } : {}),
      };
      this.items.unshift(rec);
      result.added.push(rec);
    }
    if (result.added.length) { this.save(); this.reschedule(); this.emit(); }
    return result;
  }

  /** Ghi nội dung dán (ảnh, đoạn chữ) thành một bản sao của chính kệ: không có tệp gốc nên `source` = `path`. */
  addBytes(name: string, bytes: Uint8Array): Promise<AddResult> {
    const run = this.queue.then(() => this.addBytesNow(name, bytes));
    this.queue = run.catch(() => {});
    return run;
  }

  private async addBytesNow(name: string, bytes: Uint8Array): Promise<AddResult> {
    const cfg = this.settings();
    const skip = (reason: ShelfSkip): AddResult => ({ added: [], skipped: [{ path: name, reason }] });
    if (!cfg.enabled) return skip("disabled");
    if (this.items.length >= SHELF_MAX_ITEMS) return skip("limit");
    const size = bytes.byteLength;
    const d = decideMode({ requested: "copy", isDir: false, isUnc: false, size, maxCopyMB: cfg.maxCopyMB, copiedBytes: this.copiedBytes() });
    if (d.mode !== "copy") return skip(d.note === "budget" ? "budget" : "too-large");
    const id = randomUUID();
    const dir = this.copyRoot ? copyDirFor(this.copyRoot, id) : null;
    const path = this.copyRoot ? copyPathFor(this.copyRoot, id, name) : null;
    if (!dir || !path) return skip("copy-failed");
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(path, bytes, { flag: "wx" });
    } catch {
      this.removeCopy({ id, mode: "copy" });
      return skip("copy-failed");
    }
    const addedAt = this.clock.now();
    const rec: ShelfRecord = { id, name: basename(path), path, source: path, size, dir: false, addedAt, mode: "copy", expiresAt: expiryFor("copy", addedAt, cfg.autoCleanMinutes) };
    this.items.unshift(rec);
    this.save(); this.reschedule(); this.emit();
    return { added: [rec], skipped: [] };
  }

  /** Sao chép tệp vào <gốc>/<id>/<tên-an-toàn>. Lỗi (khóa tệp, hết chỗ, kích thước lệch) → dọn nửa chừng và trả null. */
  private async makeCopy(id: string, src: string, name: string, size: number): Promise<string | null> {
    if (!this.copyRoot) return null;
    const dst = copyPathFor(this.copyRoot, id, name);
    const dir = copyDirFor(this.copyRoot, id);
    if (!dst || !dir) return null;
    try {
      await mkdir(dir, { recursive: true });
      await copyFile(src, dst, constants.COPYFILE_EXCL);
      if (statSync(dst).size !== size) throw new Error("size changed");
      return dst;
    } catch {
      this.removeCopy({ id, mode: "copy" });
      return null;
    }
  }

  // ───────────────────────── đổi chế độ / xóa ─────────────────────────
  async setMode(id: string, mode: ShelfMode): Promise<SetModeResult> {
    const run = this.queue.then(() => this.setModeNow(id, mode));
    this.queue = run.catch(() => {});
    return run;
  }

  private async setModeNow(id: string, mode: ShelfMode): Promise<SetModeResult> {
    const rec = this.get(id);
    if (!rec) return { ok: false, reason: "not-found" };
    if (rec.mode === mode) return { ok: true, entry: rec };
    const cfg = this.settings();
    if (mode === "copy") {
      const st = safeLstat(rec.source);
      if (!st || st.isSymbolicLink() || !(st.isFile() || st.isDirectory())) return { ok: false, reason: "source-missing" };
      const d = decideMode({ requested: "copy", isDir: st.isDirectory(), isUnc: classify(rec.source) === "unc", size: st.isFile() ? st.size : 0, maxCopyMB: cfg.maxCopyMB, copiedBytes: this.copiedBytes() });
      if (d.mode !== "copy") return { ok: false, reason: d.note ?? "too-large" };
      if (!this.copyRoot) return { ok: false, reason: "copy-failed" };
      const dst = await this.makeCopy(rec.id, rec.source, rec.name, st.size);
      if (!dst) return { ok: false, reason: "copy-failed" };
      rec.mode = "copy"; rec.path = dst; rec.size = st.size; rec.copiedAt = this.clock.now(); rec.expiresAt = expiryFor("copy", rec.copiedAt, cfg.autoCleanMinutes);
      delete rec.note;
    } else {
      if (rec.source === rec.path || !existsSync(rec.source)) return { ok: false, reason: "source-missing" }; // trùng = mục cứu lại, bản sao là bản duy nhất
      this.removeCopy(rec);
      rec.mode = "path"; rec.path = rec.source; rec.expiresAt = 0;
      delete rec.copiedAt;
      delete rec.note;
    }
    this.save(); this.reschedule(); this.emit();
    return { ok: true, entry: rec };
  }

  remove(id: string) {
    const rec = this.get(id);
    if (!rec) return;
    this.items = this.items.filter((i) => i.id !== id);
    this.removeCopy(rec);
    this.uncSeen.delete(id);
    this.onGone(id);
    this.save(); this.reschedule(); this.emit();
  }

  /** Xóa mọi mục và MỌI bản sao do Shelf tạo (tệp gốc nguyên vẹn). Gọi khi thoát nếu tắt "giữ kệ". */
  clear() {
    const old = this.items;
    this.items = [];
    for (const r of old) { this.removeCopy(r); this.onGone(r.id); }
    this.cleanOrphans();
    this.uncSeen.clear();
    this.save(); this.reschedule(); this.emit();
  }

  // ───────────────────────── tự dọn ─────────────────────────
  /** Xóa các BẢN SAO đã hết hạn (mục giữ đường dẫn không bao giờ hết hạn; tệp gốc không bao giờ bị xóa). Trả số mục đã dọn. */
  sweep(): number {
    const now = this.clock.now();
    const dead = this.items.filter((i) => isExpired(i, now));
    if (dead.length) {
      this.items = this.items.filter((i) => !dead.includes(i));
      for (const r of dead) { this.removeCopy(r); this.onGone(r.id); }
      this.save(); this.emit();
    }
    this.reschedule();
    return dead.length;
  }

  /** Cài đặt đổi (thời gian tự dọn): tính lại hạn của bản sao hiện có theo thời điểm tạo bản sao, rồi dọn. */
  applySettings() {
    const cfg = this.settings();
    let changed = false;
    for (const i of this.items) {
      if (i.mode !== "copy") continue;
      const e = expiryFor("copy", i.copiedAt ?? i.addedAt, cfg.autoCleanMinutes);
      if (e !== i.expiresAt) { i.expiresAt = e; changed = true; }
    }
    if (changed) { this.save(); this.emit(); }
    this.sweep();
  }

  /** MỘT timer duy nhất, đặt tới mốc hết hạn gần nhất; không có bản sao có hạn → không timer. */
  private reschedule() {
    if (this.timer !== null) { this.clock.clearTimeout(this.timer); this.timer = null; }
    const next = nextExpiry(this.items);
    if (next === null) return;
    this.timer = this.clock.setTimeout(() => { this.timer = null; this.sweep(); }, timerDelay(next, this.clock.now()));
  }

  /** Có timer đang chờ không (test/quan sát). */
  get hasTimer() { return this.timer !== null; }

  stop() {
    if (this.timer !== null) { this.clock.clearTimeout(this.timer); this.timer = null; }
  }
}

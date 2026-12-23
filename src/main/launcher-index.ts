import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { opendir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, isAbsolute, join, normalize, sep } from "node:path";
import { fold, isSubsequence, kindOfExt, scoreWords, type FileKind } from "../core/launcher";

/**
 * Một mục của chỉ mục: chỉ giữ `path`, tên đã fold và hạng (≈180 B/mục thay vì ≈780 B khi giữ thêm name/ext).
 * `name`/`ext` suy ra từ đường dẫn khi cần. rank 0 = ứng dụng (Start Menu): tên bỏ đuôi .lnk.
 */
export class Entry {
  constructor(readonly path: string, readonly folded: string, readonly rank: number) {}
  get name(): string { return this.rank === 0 ? basename(this.path, extname(this.path)) : basename(this.path); }
  get ext(): string { return extname(this.path).slice(1).toLowerCase(); }
}

export const makeEntry = (path: string, rank: number): Entry => new Entry(path, fold(rank === 0 ? basename(path, extname(path)) : basename(path)), rank);

export const MAX_FILES = 150_000;
export const MAX_DEPTH = 9;
/** Thư mục không bao giờ đi vào (hệ thống, kho phụ thuộc, bộ nhớ đệm). */
export const SKIP_DIRS = new Set(["node_modules", ".git", ".svn", ".hg", "$recycle.bin", "system volume information", "windows", "program files", "program files (x86)", "programdata", "appdata", ".cache", "__pycache__", ".gradle", ".m2", ".npm", ".nuget", "target", "dist", "build", ".next", ".venv", "venv", "recovery", "msocache", "$winreagent", "windows.old"]);

/** App: các lối tắt trong Start Menu (mở bằng shell, đúng như bấm vào lối tắt). */
export async function scanApps(): Promise<Entry[]> {
  if (process.platform !== "win32") return [];
  const roots = [join(process.env.ProgramData ?? "C:\\ProgramData", "Microsoft", "Windows", "Start Menu", "Programs"), join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs")];
  const out: Entry[] = [];
  const seen = new Set<string>();
  const walk = async (dir: string, depth: number) => {
    if (depth > 4) return;
    let d;
    try { d = await opendir(dir); } catch { return; }
    for await (const e of d) {
      const p = join(dir, e.name);
      if (e.isDirectory()) await walk(p, depth + 1);
      else if (/\.(lnk|url)$/i.test(e.name)) {
        const name = basename(e.name, extname(e.name));
        if (/^(uninstall|gỡ cài đặt)/i.test(name) || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        out.push(makeEntry(p, 0));
      }
    }
  };
  for (const r of roots) await walk(r, 0);
  return out;
}

/** Các ổ đĩa cố định (không quét ổ mạng/USB để khỏi treo). */
export function fixedDrives(): Promise<string[]> {
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve([]);
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady } | ForEach-Object { $_.Name }"], { windowsHide: true, timeout: 8000 }, (err, out) => {
      const drives = err ? [] : out.split(/\r?\n/).map((s) => s.trim()).filter((s) => /^[A-Za-z]:\\$/.test(s));
      resolve(drives.length ? drives : existsSync("C:\\") ? ["C:\\"] : []);
    });
  });
}

/** Cấu hình chỉ mục (lấy từ settings.features.lnc). */
/** Đường dẫn thật của thư mục chuẩn; undefined = không biết (dùng <home>\<tên>). */
export type KnownFolder = (name: "Desktop" | "Documents" | "Downloads") => string | undefined;
export interface IndexConfig { indexFiles: boolean; folders: readonly string[]; scanDrives: boolean }
export const DEFAULT_INDEX_CONFIG: IndexConfig = { indexFiles: true, folders: [], scanDrives: false };

const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isInside = (child: string, parent: string) => { const c = child.toLowerCase(), p = parent.toLowerCase().replace(/[\\/]+$/, ""); return c.startsWith(p + sep) || c.startsWith(p + "/"); };

/**
 * Thư mục sẽ quét. Tắt chỉ mục → rỗng. Người dùng chọn thư mục → chỉ các thư mục đó (đường dẫn tuyệt đối, tồn tại; thư mục nằm trong
 * thư mục khác đã chọn thì bỏ vì sẽ được quét rồi). Không chọn → bộ mặc định Desktop/Documents/Downloads
 * (`known` trả nơi Windows đang dùng thật: OneDrive hay người dùng có thể đã chuyển chúng khỏi C:\Users\<tên>).
 * Ổ đĩa chỉ thêm khi `scanDrives` (người dùng cho phép rõ ràng).
 */
export function resolveScanRoots(cfg: IndexConfig, o: { home: string; exists: (p: string) => boolean; drives: readonly string[]; known?: KnownFolder }): Array<{ path: string; rank: number }> {
  if (!cfg.indexFiles) return [];
  const chosen = cfg.folders.map((f) => (typeof f === "string" ? f.trim() : "")).filter((f) => f && isAbsolute(f)).map((f) => normalize(f));
  const base = chosen.length ? chosen : cfg.folders.length ? [] : (["Desktop", "Documents", "Downloads"] as const).map((d) => o.known?.(d) || join(o.home, d));
  const uniq: string[] = [];
  for (const p of base) if (!uniq.some((u) => samePath(u, p))) uniq.push(p);
  const roots = uniq.filter((p) => !uniq.some((u) => u !== p && isInside(p, u))).filter((p) => o.exists(p)).map((path) => ({ path, rank: 1 }));
  if (cfg.scanDrives) for (const d of o.drives) roots.push({ path: d, rank: 2 });
  return roots;
}

/** Phần của fs mà bộ quét dùng (thay được bằng bản giả khi test). */
export interface ScanDirent { name: string; isDirectory(): boolean; isFile(): boolean }
export interface ScanFs { opendir(dir: string): Promise<AsyncIterable<ScanDirent>> }
export const nodeScanFs: ScanFs = { opendir: (d) => opendir(d) };

export interface ScanOptions {
  fs?: ScanFs;
  maxFiles?: number;
  maxDepth?: number;
  /** Làm việc tối đa chừng này ms rồi nhường vòng lặp sự kiện (ưu tiên thấp). */
  sliceMs?: number;
  now?: () => number;
  yieldNow?: () => Promise<void>;
  /** Mảng nhận kết quả (để dùng được ngay khi đang quét). */
  out?: Entry[];
}

/**
 * Quét tệp, nhường vòng lặp sự kiện theo lát thời gian (mặc định ≤ 4 ms/lát) để app không bị đơ; hủy được bất cứ lúc nào.
 * Giới hạn số mục và độ sâu; bỏ thư mục hệ thống/node_modules/.git và thư mục ẩn.
 */
export async function scanFiles(roots: Array<{ path: string; rank: number }>, cancelled: () => boolean, opts: ScanOptions = {}): Promise<Entry[]> {
  const fs = opts.fs ?? nodeScanFs;
  const maxFiles = opts.maxFiles ?? MAX_FILES, maxDepth = opts.maxDepth ?? MAX_DEPTH, sliceMs = opts.sliceMs ?? 4;
  const now = opts.now ?? (() => performance.now());
  const yieldNow = opts.yieldNow ?? (() => new Promise<void>((r) => setImmediate(r)));
  const out = opts.out ?? [];
  const seen = new Set<string>();
  let tick = 0, sliceStart = now();
  const walk = async (dir: string, depth: number, rank: number) => {
    if (depth > maxDepth || out.length >= maxFiles || cancelled()) return;
    const key = dir.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    let d: AsyncIterable<ScanDirent>;
    try { d = await fs.opendir(dir); } catch { return; }
    const subdirs: string[] = [];
    try {
      for await (const e of d) {
        if (++tick % 32 === 0 && now() - sliceStart >= sliceMs) { await yieldNow(); sliceStart = now(); if (cancelled()) return; }
        if (e.isDirectory()) {
          const n = e.name.toLowerCase();
          if (!SKIP_DIRS.has(n) && !n.startsWith("$") && !(n.startsWith(".") && n.length > 1)) subdirs.push(join(dir, e.name));
        } else if (e.isFile() && !e.name.startsWith(".") && out.length < maxFiles) out.push(makeEntry(join(dir, e.name), rank));
      }
    } catch { /* thư mục không đọc được */ }
    for (const s of subdirs) { if (cancelled()) return; await walk(s, depth + 1, rank); }
  };
  for (const r of roots) await walk(r.path, 0, r.rank);
  return out;
}

export interface SearchOpts { kind?: FileKind; limit?: number }

/** Tìm theo tên; loại file lọc theo đuôi. Hạng thấp (thư mục người dùng) và tên ngắn được ưu tiên khi bằng điểm. */
export function searchEntries(list: readonly Entry[], query: string, opts: SearchOpts = {}, kindExts?: Set<string>): Entry[] {
  return searchScored(list, query, opts, kindExts).map((x) => x.e);
}

/**
 * Như searchEntries nhưng trả cả điểm. Lọc nhanh trước khi chấm: mọi từ phải nằm trong tên (hoặc, với một từ ≥ 3 chữ, là dãy con)
 * — chính là điều kiện để scoreFolded > 0, nên kết quả không đổi nhưng bỏ qua phần lớn mục mà không cấp phát gì.
 */
export function searchScored(list: readonly Entry[], query: string, opts: SearchOpts = {}, kindExts?: Set<string>): Array<{ e: Entry; s: number }> {
  const limit = opts.limit ?? 8;
  const q = fold(query).trim();
  const words = q ? q.split(/\s+/).filter(Boolean) : [];
  const single = words.length === 1 && words[0]!.length >= 3 ? words[0]! : "";
  const top: Array<{ e: Entry; s: number }> = [];
  const better = (a: { e: Entry; s: number }, b: { e: Entry; s: number }) => b.s - a.s || a.e.rank - b.e.rank || a.e.folded.length - b.e.folded.length;
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!;
    const n = e.folded;
    if (words.length) {
      let ok = true;
      for (let w = 0; w < words.length; w++) if (!n.includes(words[w]!)) { ok = false; break; }
      if (!ok && !(single && isSubsequence(single, n))) continue;
    }
    const s = scoreWords(n, q, words);
    if (s <= 0) continue;
    if (kindExts && !kindExts.has(e.ext)) continue;
    const item = { e, s };
    // Giữ top `limit` bằng chèn (limit nhỏ): tránh sắp xếp cả trăm nghìn mục.
    if (top.length === limit && better(item, top[limit - 1]!) >= 0) continue;
    let j = top.length;
    top.push(item);
    while (j > 0 && better(top[j]!, top[j - 1]!) < 0) { const t = top[j]!; top[j] = top[j - 1]!; top[j - 1] = t; j--; }
    if (top.length > limit) top.pop();
  }
  return top;
}

export { kindOfExt };

/** Cách dựng chỉ mục (thay được khi test). */
export interface IndexEnv {
  scanApps: () => Promise<Entry[]>;
  drives: () => Promise<string[]>;
  home: string;
  exists: (p: string) => boolean;
  known?: KnownFolder;
  scan?: ScanOptions;
  now?: () => number;
}

/**
 * Chỉ mục trong bộ nhớ: không ghi ra đĩa, không có timer. Dựng nền theo lát thời gian, hủy/dựng lại được.
 * Ứng dụng (Start Menu, vài trăm lối tắt) luôn được quét; tệp chỉ quét khi `indexFiles` và chỉ trong thư mục được phép.
 */
export class LauncherIndex {
  apps: Entry[] = [];
  files: Entry[] = [];
  builtAt = 0;
  private stopped = false;
  private gen = 0;
  private running: Promise<void> | null = null;
  private cfg: IndexConfig = { ...DEFAULT_INDEX_CONFIG, folders: [] };
  private scanned: string[] = [];
  private readonly env: IndexEnv;

  constructor(env: Partial<IndexEnv> = {}) {
    this.env = { scanApps, drives: fixedDrives, home: homedir(), exists: existsSync, ...env };
  }

  ready() { return this.builtAt > 0; }
  /** Đang dựng (quét nền). */
  get indexing(): boolean { return this.running !== null; }
  config(): IndexConfig { return { ...this.cfg, folders: [...this.cfg.folders] }; }
  status(): { indexing: boolean; count: number; folders: string[] } { return { indexing: this.indexing, count: this.files.length, folders: [...this.scanned] }; }

  /** Đổi cấu hình; true nếu phần quét tệp thay đổi (khi đó nên gọi refresh(true)). Tắt chỉ mục → hủy quét và bỏ danh sách tệp ngay. */
  configure(next: IndexConfig): boolean {
    const folders = [...next.folders];
    const changed = next.indexFiles !== this.cfg.indexFiles || next.scanDrives !== this.cfg.scanDrives || folders.length !== this.cfg.folders.length || folders.some((f, i) => f !== this.cfg.folders[i]);
    this.cfg = { indexFiles: next.indexFiles, folders, scanDrives: next.scanDrives };
    if (changed && !next.indexFiles) { this.gen++; this.files = []; this.scanned = []; }
    return changed;
  }

  refresh(force = false): Promise<void> {
    if (this.running) {
      if (!force) return this.running;
      this.gen++; // hủy lần quét đang chạy, rồi dựng lại sau khi nó dừng
      this.running = this.running.then(() => this.start());
      return this.running;
    }
    if (!force && this.builtAt && (this.env.now?.() ?? Date.now()) - this.builtAt < 20 * 60_000) return Promise.resolve();
    return this.start();
  }

  private start(): Promise<void> {
    const my = ++this.gen;
    const p: Promise<void> = this.build(my).catch(() => { /* quét lỗi: giữ chỉ mục cũ */ }).finally(() => { if (this.running === p) this.running = null; });
    this.running = p;
    return p;
  }

  private async build(my: number): Promise<void> {
    const stop = () => this.stopped || my !== this.gen;
    const apps = await this.env.scanApps();
    if (stop()) return;
    this.apps = apps;
    if (!this.cfg.indexFiles) { this.files = []; this.scanned = []; this.builtAt = this.env.now?.() ?? Date.now(); return; }
    const roots = resolveScanRoots(this.cfg, { home: this.env.home, exists: this.env.exists, known: this.env.known, drives: this.cfg.scanDrives ? await this.env.drives() : [] });
    if (stop()) return;
    this.scanned = roots.map((r) => r.path);
    // Lần dựng đầu: kết quả hiện dần (dùng được ngay). Lần sau: dựng mảng mới rồi đổi một lần để không mất chỉ mục cũ giữa chừng.
    const first = this.builtAt === 0;
    const out: Entry[] = first ? this.files : [];
    if (first) this.files.length = 0;
    const files = await scanFiles(roots, stop, { ...this.env.scan, out });
    if (stop()) { if (first) this.files = []; return; }
    this.files = files;
    this.builtAt = this.env.now?.() ?? Date.now();
  }

  /** Hủy quét đang chạy (giữ dữ liệu đã có). */
  cancel() { this.gen++; }
  clear() { this.stopped = true; this.gen++; this.apps = []; this.files = []; this.scanned = []; this.builtAt = 0; }
  resume() { this.stopped = false; }
}

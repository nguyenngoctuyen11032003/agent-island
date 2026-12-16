import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { opendir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, join } from "node:path";
import { fold, kindOfExt, scoreFolded, type FileKind } from "../core/launcher";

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

const MAX_FILES = 150_000;
const MAX_DEPTH = 9;
const SKIP_DIRS = new Set(["node_modules", ".git", ".svn", ".hg", "$recycle.bin", "system volume information", "windows", "program files", "program files (x86)", "programdata", "appdata", ".cache", "__pycache__", ".gradle", ".m2", ".npm", ".nuget", "target", "dist", "build", ".next", ".venv", "venv", "recovery", "msocache", "$winreagent", "windows.old"]);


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

/** Thư mục người dùng quét trước (xếp hạng cao hơn), rồi tới gốc các ổ. */
export function scanRoots(drives: string[]): Array<{ path: string; rank: number }> {
  const home = homedir();
  const user = ["Desktop", "Documents", "Downloads", "Pictures", "Videos", "Music", "OneDrive"].map((d) => join(home, d)).filter((p) => existsSync(p));
  return [...user.map((path) => ({ path, rank: 1 })), ...drives.map((path) => ({ path, rank: 2 }))];
}

/** Quét tệp, trả quyền điều khiển cho vòng lặp sự kiện đều đặn để app không bị đơ. */
export async function scanFiles(roots: Array<{ path: string; rank: number }>, cancelled: () => boolean): Promise<Entry[]> {
  const out: Entry[] = [];
  const seen = new Set<string>();
  let tick = 0;
  const walk = async (dir: string, depth: number, rank: number) => {
    if (depth > MAX_DEPTH || out.length >= MAX_FILES || cancelled()) return;
    const key = dir.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    let d;
    try { d = await opendir(dir); } catch { return; }
    const subdirs: string[] = [];
    try {
      for await (const e of d) {
        if (++tick % 400 === 0) await new Promise((r) => setImmediate(r));
        if (e.isDirectory()) {
          const n = e.name.toLowerCase();
          if (!SKIP_DIRS.has(n) && !n.startsWith("$") && !(n.startsWith(".") && n.length > 1)) subdirs.push(join(dir, e.name));
        } else if (e.isFile() && !e.name.startsWith(".") && out.length < MAX_FILES) out.push(makeEntry(join(dir, e.name), rank));
      }
    } catch { /* thư mục không đọc được */ }
    for (const s of subdirs) await walk(s, depth + 1, rank);
  };
  for (const r of roots) await walk(r.path, 0, r.rank);
  return out;
}

export interface SearchOpts { kind?: FileKind; limit?: number }

/** Tìm theo tên; loại file lọc theo đuôi. Hạng thấp (thư mục người dùng) và tên ngắn được ưu tiên khi bằng điểm. */
export function searchEntries(list: Entry[], query: string, opts: SearchOpts = {}, kindExts?: Set<string>): Entry[] {
  const limit = opts.limit ?? 8;
  const scored: Array<{ e: Entry; s: number }> = [];
  const q = fold(query).trim();
  for (const e of list) {
    const s = scoreFolded(e.folded, q);
    if (s <= 0) continue;
    if (kindExts && !kindExts.has(e.ext)) continue;
    scored.push({ e, s });
  }
  scored.sort((a, b) => b.s - a.s || a.e.rank - b.e.rank || a.e.folded.length - b.e.folded.length);
  return scored.slice(0, limit).map((x) => x.e);
}

export { kindOfExt };

/** Chỉ mục trong bộ nhớ: không ghi ra đĩa. Làm mới nền, không chặn lần mở đầu tiên. */
export class LauncherIndex {
  apps: Entry[] = [];
  files: Entry[] = [];
  builtAt = 0;
  private building = false;
  private stopped = false;

  ready() { return this.builtAt > 0; }

  async refresh(force = false): Promise<void> {
    if (this.building || (!force && Date.now() - this.builtAt < 20 * 60_000)) return;
    this.building = true;
    try {
      this.apps = await scanApps();
      const roots = scanRoots(await fixedDrives());
      this.files = await scanFiles(roots, () => this.stopped);
      this.builtAt = Date.now();
    } finally { this.building = false; }
  }

  clear() { this.stopped = true; this.apps = []; this.files = []; this.builtAt = 0; }
  resume() { this.stopped = false; }
}

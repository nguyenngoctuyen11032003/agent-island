import { lstat, mkdir, open, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { buildNote, extractTags, mergeTags, parseNote, stripTags, titleOf, type NoteFields } from "../../core/note-format";
import { isSafeNoteFileName, noteFileNames } from "../../core/note-name";
import { matchesQuery, snippet } from "../../core/note-search";
import type { NoteMeta } from "../../core/m8-types";

/**
 * Kho ghi chú Markdown CỤC BỘ (M8, 12.3). Không import electron; thư mục, đồng hồ và "thùng rác" truyền vào.
 * Không có đồng bộ đám mây hay mạng dưới mọi hình thức. Chỉ đọc/ghi/xóa file `.md`/`.markdown` TRỰC TIẾP trong thư mục
 * ghi chú (id = tên file trơn): không `..`, không đường dẫn, không đi theo liên kết/junction.
 */

export const NOTE_TEXT_MAX = 200_000;
/** Đọc tối đa ngần này byte đầu file khi liệt kê (tiêu đề, front matter, thẻ). */
export const HEAD_BYTES = 64 * 1024;
/** Khi tìm kiếm đọc tối đa ngần này byte mỗi file. */
export const SEARCH_BYTES = 256 * 1024;
/** `get` từ chối file lớn hơn mức này (không phải ghi chú ngắn: mở bằng ứng dụng khác). */
export const GET_MAX_BYTES = 1024 * 1024;
export const LIST_SCAN_MAX = 3000;
export const LIST_PARSE_MAX = 300;
export const LIST_LIMIT_DEFAULT = 100;
export const LIST_TOTAL_BYTES = 32 * 1024 * 1024;

export type NoteErrorCode = "empty" | "too-long" | "bad-dir" | "bad-id" | "not-found" | "too-large" | "no-export-dir" | "needs-confirm" | "trash-failed" | "io";
export class NoteError extends Error {
  constructor(readonly code: NoteErrorCode, message: string) { super(message); this.name = "NoteError"; }
}

export interface NoteStoreDeps {
  /** settings.notes.dir (có thể rỗng). */
  dir(): string;
  exportDir(): string;
  /** Thư mục mặc định khi `dir` rỗng (Documents/AgentIsland-Notes). */
  defaultDir(): string;
  now(): Date;
  /** Đưa vào thùng rác của hệ điều hành (Electron shell.trashItem). Không có → xóa thẳng sau khi người dùng xác nhận. */
  trashItem?(path: string): Promise<void>;
}

export interface SaveInput { text: string; tags?: readonly string[]; app?: string; voice?: boolean }
export interface ListOptions { query?: string; limit?: number }
export interface ListResult { notes: Array<NoteMeta & { snippet?: string }>; /** Còn ghi chú chưa đọc vì vượt giới hạn quét. */ truncated: boolean }
export interface NoteContent { meta: NoteMeta; body: string }
export interface ExportResult { file: string; path: string }

export interface NoteStore {
  /** Thư mục ghi chú đang dùng (đã giải quyết). Ném bad-dir nếu cài đặt sai. */
  dirPath(): string;
  save(input: SaveInput): Promise<NoteMeta>;
  /** Nối thêm một đoạn vào cuối ghi chú (ghi âm liên tục: mỗi đoạn nhận dạng xong được nối vào). */
  append(id: unknown, text: string): Promise<void>;
  list(opts?: ListOptions): Promise<ListResult>;
  get(id: unknown): Promise<NoteContent>;
  remove(id: unknown, opts?: { confirmed?: boolean }): Promise<{ trashed: boolean }>;
  exportNote(id: unknown, opts?: { tags?: boolean }): Promise<ExportResult>;
  /** Đường dẫn tuyệt đối của một ghi chú (đã kiểm), để mở bằng ứng dụng mặc định / hiện trong thư mục. */
  filePath(id: unknown): Promise<string>;
}

/** Thư mục từ cài đặt: rỗng → mặc định; phải là đường dẫn tuyệt đối, không có ký tự NUL. */
export function resolveDir(raw: string, def: string, label = "thư mục ghi chú"): string {
  const s = (raw ?? "").trim();
  const d = s === "" ? def : s;
  if (d.includes("\u0000") || d.length > 400 || !isAbsolute(d)) throw new NoteError("bad-dir", `Đường dẫn ${label} không hợp lệ (cần đường dẫn đầy đủ).`);
  return resolve(d);
}

const isNoteFile = (name: string) => /\.(md|markdown)$/i.test(name) && isSafeNoteFileName(name);
const errCode = (e: unknown) => (e as NodeJS.ErrnoException | null)?.code;

async function readHead(path: string, max: number): Promise<{ text: string; size: number }> {
  const fh = await open(path, "r");
  try {
    const st = await fh.stat();
    const len = Math.min(st.size, max);
    const buf = Buffer.alloc(len);
    const { bytesRead } = await fh.read(buf, 0, len, 0);
    let text = buf.subarray(0, bytesRead).toString("utf8");
    // Cắt giữa ký tự đa byte: bỏ ký tự thay thế ở cuối.
    if (st.size > max) text = text.replace(/\ufffd$/, "");
    return { text, size: st.size };
  } finally { await fh.close(); }
}

export function createNoteStore(d: NoteStoreDeps): NoteStore {
  const dirPath = () => resolveDir(d.dir(), d.defaultDir());
  let appending: Promise<unknown> = Promise.resolve();

  /** Đường dẫn của id đã kiểm: tên trơn, nằm trong thư mục, là file thường (không phải liên kết/junction). */
  async function fileOf(id: unknown): Promise<{ dir: string; path: string; name: string }> {
    if (!isSafeNoteFileName(id)) throw new NoteError("bad-id", "Mã ghi chú không hợp lệ.");
    const dir = dirPath();
    const path = join(dir, id);
    const rel = relative(dir, path);
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel) || rel.includes("\\") || rel.includes("/")) throw new NoteError("bad-id", "Mã ghi chú không hợp lệ.");
    let st;
    try { st = await lstat(path); } catch { throw new NoteError("not-found", "Không thấy ghi chú."); }
    if (!st.isFile()) throw new NoteError("bad-id", "Không phải file ghi chú.");
    return { dir, path, name: id };
  }

  const metaOf = (name: string, text: string, birth: number): { meta: NoteMeta; body: string } => {
    const p = parseNote(text);
    const meta: NoteMeta = {
      id: name, file: name,
      title: titleOf(p.body, name.replace(/\.(md|markdown)$/i, "")),
      createdAt: p.fields.created ?? birth,
      tags: mergeTags(p.fields.tags, extractTags(p.body)),
    };
    if (p.fields.app) meta.app = p.fields.app;
    if (p.fields.voice) meta.voice = true;
    return { meta, body: p.body };
  };

  return {
    dirPath,

    async save(input) {
      const text = typeof input.text === "string" ? input.text : "";
      if (text.trim() === "") throw new NoteError("empty", "Ghi chú trống.");
      if (text.length > NOTE_TEXT_MAX) throw new NoteError("too-long", `Ghi chú dài quá ${NOTE_TEXT_MAX} ký tự.`);
      const dir = dirPath();
      const now = d.now();
      const built = buildNote(text, { now: now.getTime(), tags: input.tags, app: input.app, voice: input.voice });
      if (built.body.trim() === "") throw new NoteError("empty", "Ghi chú trống.");
      try { await mkdir(dir, { recursive: true }); } catch (e) { throw new NoteError("io", `Không tạo được thư mục ghi chú: ${(e as Error).message}`); }
      // Ghi không đè: flag "wx"; trùng tên (cùng giây, cùng tiêu đề) thì thử hậu tố -2, -3…
      for (const name of noteFileNames(now, built.title, dir.length)) {
        try {
          await writeFile(join(dir, name), built.text, { flag: "wx", encoding: "utf8" });
        } catch (e) {
          if (errCode(e) === "EEXIST") continue;
          throw new NoteError("io", `Không ghi được ghi chú: ${(e as Error).message}`);
        }
        const f: NoteFields = built.fields;
        const meta: NoteMeta = { id: name, file: name, title: built.title, createdAt: f.created ?? now.getTime(), tags: f.tags };
        if (f.app) meta.app = f.app;
        if (f.voice) meta.voice = true;
        return meta;
      }
      throw new NoteError("io", "Không tìm được tên file trống.");
    },

    async list(opts = {}) {
      const dir = dirPath();
      const limit = Math.max(1, Math.min(300, Math.floor(opts.limit ?? LIST_LIMIT_DEFAULT) || LIST_LIMIT_DEFAULT));
      const query = (opts.query ?? "").slice(0, 200);
      let entries;
      try { entries = await readdir(dir, { withFileTypes: true }); }
      catch (e) { if (errCode(e) === "ENOENT") return { notes: [], truncated: false }; throw new NoteError("io", `Không đọc được thư mục ghi chú: ${(e as Error).message}`); }
      // Dirent.isFile() là false với liên kết/junction: không đi theo.
      let names = entries.filter((e) => e.isFile() && isNoteFile(e.name)).map((e) => e.name);
      let truncated = false;
      if (names.length > LIST_SCAN_MAX) { names = names.sort().slice(-LIST_SCAN_MAX); truncated = true; }
      const stats: Array<{ name: string; birth: number; mtime: number }> = [];
      for (let i = 0; i < names.length; i += 64) {
        const part = await Promise.all(names.slice(i, i + 64).map(async (name) => {
          try { const st = await stat(join(dir, name)); return { name, birth: st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs, mtime: st.mtimeMs }; } catch { return null; }
        }));
        for (const s of part) if (s) stats.push(s);
      }
      stats.sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? 1 : -1));
      let todo = stats;
      if (todo.length > LIST_PARSE_MAX) { todo = todo.slice(0, LIST_PARSE_MAX); truncated = true; }
      const searching = query.trim() !== "";
      const out: Array<NoteMeta & { snippet?: string }> = [];
      let budget = LIST_TOTAL_BYTES;
      for (const s of todo) {
        if (budget <= 0) { truncated = true; break; }
        let head;
        try { head = await readHead(join(dir, s.name), searching ? SEARCH_BYTES : HEAD_BYTES); } catch { continue; }
        budget -= head.text.length;
        const { meta, body } = metaOf(s.name, head.text, s.birth);
        if (searching) {
          if (!matchesQuery(query, { title: meta.title, tags: meta.tags, app: meta.app, body })) continue;
          out.push({ ...meta, snippet: snippet(body, query) });
        } else out.push(meta);
      }
      out.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
      return { notes: out.slice(0, limit), truncated: truncated || out.length > limit };
    },

    async append(id, text) {
      const f = await fileOf(id);
      const add = typeof text === "string" ? text.trim() : "";
      if (add === "") return;
      // Nối lần lượt (hai đoạn xong cùng lúc không đè nhau) và chỉ ghi phần đuôi: app chết giữa chừng không làm mất phần đã ghi.
      const run = appending.then(async () => {
        const fh = await open(f.path, "r+");
        try {
          const cur = await fh.readFile();
          if (cur.toString("utf8").length + add.length + 2 > NOTE_TEXT_MAX * 2) throw new NoteError("too-long", "Ghi chú cuộc họp đã đầy: dừng ghi và bắt đầu cuộc họp mới.");
          let end = cur.length;
          while (end > 0 && (cur[end - 1] === 0x20 || (cur[end - 1]! >= 0x09 && cur[end - 1]! <= 0x0d))) end--;
          const tail = Buffer.from(`\n\n${add}\n`, "utf8");
          await fh.write(tail, 0, tail.length, end);
          if (end + tail.length < cur.length) await fh.truncate(end + tail.length);
          await fh.datasync();
        } finally { await fh.close(); }
      });
      appending = run.catch(() => undefined);
      await run;
    },
    async get(id) {
      const f = await fileOf(id);
      const st = await stat(f.path);
      if (st.size > GET_MAX_BYTES) throw new NoteError("too-large", "Ghi chú quá lớn để xem ở đây; hãy mở bằng ứng dụng khác.");
      let text: string;
      try { text = await readFile(f.path, "utf8"); } catch (e) { throw new NoteError("io", `Không đọc được ghi chú: ${(e as Error).message}`); }
      const { meta, body } = metaOf(f.name, text, st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs);
      return { meta, body };
    },

    async remove(id, opts = {}) {
      const f = await fileOf(id);
      if (d.trashItem) {
        // Có thùng rác: đưa vào đó (khôi phục được). Lỗi thì báo, KHÔNG âm thầm xóa vĩnh viễn.
        try { await d.trashItem(f.path); } catch (e) { throw new NoteError("trash-failed", `Không chuyển được vào thùng rác: ${(e as Error).message}`); }
        return { trashed: true };
      }
      if (opts.confirmed !== true) throw new NoteError("needs-confirm", "Xóa vĩnh viễn cần được xác nhận.");
      try { await rm(f.path, { force: false }); } catch (e) { throw new NoteError("io", `Không xóa được: ${(e as Error).message}`); }
      return { trashed: false };
    },

    async exportNote(id, opts = {}) {
      const f = await fileOf(id);
      const raw = d.exportDir().trim();
      if (raw === "") throw new NoteError("no-export-dir", "Chưa đặt thư mục xuất.");
      const outDir = resolveDir(raw, "", "thư mục xuất");
      const st = await stat(f.path);
      if (st.size > GET_MAX_BYTES) throw new NoteError("too-large", "Ghi chú quá lớn để xuất nhanh.");
      let data: Buffer | string;
      try {
        const buf = await readFile(f.path);
        // Có thẻ: bản sao y nguyên từng byte. Không thẻ: bỏ tags/app trong front matter và dòng chỉ gồm thẻ.
        data = opts.tags === false ? stripTags(buf.toString("utf8")) : buf;
      } catch (e) { throw new NoteError("io", `Không đọc được ghi chú: ${(e as Error).message}`); }
      try { await mkdir(outDir, { recursive: true }); } catch (e) { throw new NoteError("io", `Không tạo được thư mục xuất: ${(e as Error).message}`); }
      const dot = f.name.lastIndexOf(".");
      const stem = f.name.slice(0, dot), ext = f.name.slice(dot);
      // Không ghi đè: file đã có thì đổi tên "-2", "-3"… (wx chống tranh chấp).
      for (let i = 1; i <= 999; i++) {
        const name = i === 1 ? f.name : `${stem}-${i}${ext}`;
        const path = join(outDir, name);
        try { await writeFile(path, data, { flag: "wx" }); }
        catch (e) { if (errCode(e) === "EEXIST") continue; throw new NoteError("io", `Không ghi được file xuất: ${(e as Error).message}`); }
        return { file: name, path };
      }
      throw new NoteError("io", "Không tìm được tên file xuất trống.");
    },

    async filePath(id) { return (await fileOf(id)).path; },
  };
}


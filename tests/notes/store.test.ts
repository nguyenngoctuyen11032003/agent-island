import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, existsSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseNote } from "../../src/core/note-format";
import { createNoteStore, GET_MAX_BYTES, LIST_PARSE_MAX, NoteError, resolveDir, type NoteStore, type NoteStoreDeps } from "../../src/main/notes/store";

let root: string;
let notes: string;
let out: string;
let clock: Date;
const mk = (over: Partial<NoteStoreDeps> = {}): NoteStore => createNoteStore({
  dir: () => notes, exportDir: () => out, defaultDir: () => join(root, "default"), now: () => clock, ...over,
});
const code = async (p: Promise<unknown>) => { try { await p; return "no-error"; } catch (e) { return e instanceof NoteError ? e.code : `other:${(e as Error).message}`; } };
const files = (d = notes) => (existsSync(d) ? readdirSync(d).sort() : []);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ai-notes-"));
  notes = join(root, "notes");
  out = join(root, "export");
  clock = new Date(2026, 11, 17, 10, 20, 30);
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe("store.save", () => {
  it("tạo thư mục, ghi Markdown có front matter, trả NoteMeta", async () => {
    const s = mk();
    const m = await s.save({ text: "Họp nhóm #work\nchi tiết", app: "Code.exe", tags: ["code"] });
    expect(m.file).toBe("2026-12-17-102030-Họp-nhóm-work.md");
    expect(m.id).toBe(m.file);
    expect(m.title).toBe("Họp nhóm #work");
    expect(m.tags).toEqual(["code", "work"]);
    expect(m.app).toBe("Code");
    expect(m.createdAt).toBe(clock.getTime());
    const text = readFileSync(join(notes, m.file), "utf8");
    expect(text.startsWith("---\ncreated: ")).toBe(true);
    const p = parseNote(text);
    expect(p.fields.tags).toEqual(["code", "work"]);
    expect(p.body).toBe("Họp nhóm #work\nchi tiết\n");
  });
  it("thư mục rỗng → dùng mặc định", async () => {
    const s = mk({ dir: () => "" });
    await s.save({ text: "x" });
    expect(files(join(root, "default"))).toHaveLength(1);
  });
  it("đường dẫn tương đối / có NUL bị từ chối", async () => {
    expect(await code(mk({ dir: () => "relative/notes" }).save({ text: "x" }))).toBe("bad-dir");
    expect(await code(mk({ dir: () => "C:\\a\u0000b" }).save({ text: "x" }))).toBe("bad-dir");
    expect(() => resolveDir("  ", "rel")).toThrow();
  });
  it("trống / quá dài bị từ chối", async () => {
    const s = mk();
    expect(await code(s.save({ text: "  \n " }))).toBe("empty");
    expect(await code(s.save({ text: "---\ntags: [a]\n---\n   " }))).toBe("empty");
    expect(await code(s.save({ text: "x".repeat(200_001) }))).toBe("too-long");
    expect(files()).toEqual([]);
  });
  it("không bao giờ ghi đè: cùng giây, cùng tiêu đề → hậu tố", async () => {
    const s = mk();
    const a = await s.save({ text: "trùng" });
    const b = await s.save({ text: "trùng" });
    const c = await s.save({ text: "trùng" });
    expect([a.file, b.file, c.file]).toEqual(["2026-12-17-102030-trùng.md", "2026-12-17-102030-trùng-2.md", "2026-12-17-102030-trùng-3.md"]);
  });
  it("file có sẵn cùng tên (do người dùng) giữ nguyên nội dung", async () => {
    mkdirSync(notes, { recursive: true });
    writeFileSync(join(notes, "2026-12-17-102030-trùng.md"), "của người dùng");
    const m = await mk().save({ text: "trùng" });
    expect(m.file).toBe("2026-12-17-102030-trùng-2.md");
    expect(readFileSync(join(notes, "2026-12-17-102030-trùng.md"), "utf8")).toBe("của người dùng");
  });
  it("tiêu đề có ký tự cấm / tên dành riêng vẫn ra tên hợp lệ", async () => {
    const s = mk();
    const a = await s.save({ text: "CON" });
    const b = await s.save({ text: 'a<b>:"/\\|?*' });
    expect(a.file).toBe("2026-12-17-102030-CON-note.md");
    expect(b.file).toMatch(/^2026-12-17-102030-a-b/);
    expect(files()).toHaveLength(2);
  });
  it("chữ đã có front matter (dán) được gộp, giữ khóa lạ", async () => {
    const m = await mk().save({ text: "---\ncreated: 2020-01-01T00:00:00.000Z\naliases: [a]\n---\nthân" });
    expect(m.createdAt).toBe(Date.parse("2020-01-01T00:00:00.000Z"));
    expect(readFileSync(join(notes, m.file), "utf8")).toContain("aliases: [a]");
  });
  it("ghi chú giọng nói có voice: true", async () => {
    const m = await mk().save({ text: "nhắc tôi họp", voice: true });
    expect(m.voice).toBe(true);
    expect(parseNote(readFileSync(join(notes, m.file), "utf8")).fields.voice).toBe(true);
  });
});

describe("store.list / tìm kiếm", () => {
  it("mới → cũ theo `created`, đọc front matter, cả file người dùng tự viết không có front matter", async () => {
    mkdirSync(notes, { recursive: true });
    const put = (n: string, t: string) => writeFileSync(join(notes, n), t);
    put("cu.md", "---\ncreated: 2025-01-01T00:00:00.000Z\ntags: [a]\n---\nGhi chú cũ");
    put("moi.md", "---\ncreated: 2026-06-01T00:00:00.000Z\ntags: [b]\napp: Code\nvoice: true\n---\nGhi chú mới");
    put("tu-viet.md", "# Tiêu đề tự viết\nchữ #thẻ-riêng\r\n");
    writeFileSync(join(notes, "khong-phai.txt"), "bỏ");
    writeFileSync(join(notes, "anh.png"), "bỏ");
    mkdirSync(join(notes, "thu-muc.md"));
    const r = await mk().list();
    expect(r.truncated).toBe(false);
    expect(r.notes.map((n) => n.file)).toEqual(["tu-viet.md", "moi.md", "cu.md"]);
    const tv = r.notes[0]!;
    expect(tv.title).toBe("Tiêu đề tự viết");
    expect(tv.tags).toEqual(["thẻ-riêng"]);
    expect(r.notes[1]).toMatchObject({ title: "Ghi chú mới", tags: ["b"], app: "Code", voice: true, createdAt: Date.parse("2026-06-01T00:00:00.000Z") });
  });
  it("thư mục chưa tồn tại → rỗng, không tạo thư mục", async () => {
    expect(await mk().list()).toEqual({ notes: [], truncated: false });
    expect(existsSync(notes)).toBe(false);
  });
  it("file không đọc được/binary không làm vỡ danh sách", async () => {
    mkdirSync(notes, { recursive: true });
    writeFileSync(join(notes, "bin.md"), Buffer.from([0xff, 0xfe, 0x00, 0x80, 0x81]));
    writeFileSync(join(notes, "ok.md"), "ok");
    const r = await mk().list();
    expect(r.notes.map((n) => n.file).sort()).toEqual(["bin.md", "ok.md"]);
  });
  it("giới hạn số ghi chú trả về và báo truncated", async () => {
    const s = mk();
    for (let i = 0; i < 12; i++) { clock = new Date(2026, 0, 1, 0, 0, i); await s.save({ text: `n${i}` }); }
    const r = await s.list({ limit: 5 });
    expect(r.notes).toHaveLength(5);
    expect(r.truncated).toBe(true);
    expect(r.notes[0]!.title).toBe("n11");
  });
  it("quá nhiều file: chỉ đọc LIST_PARSE_MAX file mới nhất, báo truncated", async () => {
    mkdirSync(notes, { recursive: true });
    const n = LIST_PARSE_MAX + 20;
    for (let i = 0; i < n; i++) {
      const f = join(notes, `f${String(i).padStart(4, "0")}.md`);
      writeFileSync(f, `---\ncreated: ${new Date(2026, 0, 1, 0, 0, i).toISOString()}\n---\nnote ${i}`);
      utimesSync(f, new Date(2026, 0, 1, 0, 0, i), new Date(2026, 0, 1, 0, 0, i));
    }
    const r = await mk().list({ limit: 300 });
    expect(r.truncated).toBe(true);
    expect(r.notes.length).toBe(LIST_PARSE_MAX);
    expect(r.notes[0]!.title).toBe(`note ${n - 1}`);
  }, 120_000); // ghi hơn 2.000 file thật: hạn chỉ để chặn treo, ổ đĩa hay trình quét bận thì chậm nhiều lần
  it("file lớn: chỉ đọc phần đầu để lấy tiêu đề", async () => {
    mkdirSync(notes, { recursive: true });
    writeFileSync(join(notes, "lon.md"), "Tiêu đề lớn\n" + "x".repeat(5 * 1024 * 1024));
    const r = await mk().list();
    expect(r.notes[0]!.title).toBe("Tiêu đề lớn");
  });
  it("tìm kiếm: bỏ dấu, nhiều từ, theo thẻ, có đoạn trích; không khớp thì loại", async () => {
    const s = mk();
    clock = new Date(2026, 0, 1, 0, 0, 1); await s.save({ text: "Họp nhóm\nBáo cáo doanh thu quý bốn #work" });
    clock = new Date(2026, 0, 1, 0, 0, 2); await s.save({ text: "Mua sữa\nvà trứng #nha" });
    expect((await s.list({ query: "doanh thu" })).notes.map((n) => n.title)).toEqual(["Họp nhóm"]);
    expect((await s.list({ query: "HOP bao cao" })).notes).toHaveLength(1);
    expect((await s.list({ query: "#nha" })).notes.map((n) => n.title)).toEqual(["Mua sữa"]);
    expect((await s.list({ query: "không có" })).notes).toEqual([]);
    const hit = (await s.list({ query: "trung" })).notes[0]!;
    expect(hit.snippet).toContain("trứng");
  });
  it("không liệt kê liên kết (symlink) dù trỏ ra ngoài", async function () {
    mkdirSync(notes, { recursive: true });
    const secret = join(root, "bi-mat.md");
    writeFileSync(secret, "bí mật");
    try { symlinkSync(secret, join(notes, "lk.md"), "file"); } catch { return; /* không có quyền tạo symlink: bỏ qua */ }
    writeFileSync(join(notes, "that.md"), "thật");
    const r = await mk().list();
    expect(r.notes.map((n) => n.file)).toEqual(["that.md"]);
    expect(await code(mk().get("lk.md"))).toBe("bad-id");
    expect(await code(mk().remove("lk.md", { confirmed: true }))).toBe("bad-id");
    expect(existsSync(secret)).toBe(true);
  });
});

describe("store: junction/liên kết thư mục tên .md", () => {
  it("không liệt kê, không đọc, không xóa, không xuất (junction không cần quyền quản trị)", async () => {
    mkdirSync(notes, { recursive: true });
    const outside = join(root, "ngoai");
    mkdirSync(outside);
    writeFileSync(join(outside, "x.md"), "ngoài");
    symlinkSync(outside, join(notes, "lk.md"), "junction");
    writeFileSync(join(notes, "that.md"), "thật");
    const s = mk();
    expect((await s.list()).notes.map((n) => n.file)).toEqual(["that.md"]);
    for (const op of [() => s.get("lk.md"), () => s.remove("lk.md", { confirmed: true }), () => s.exportNote("lk.md"), () => s.filePath("lk.md")]) expect(await code(op())).toBe("bad-id");
    expect(existsSync(join(outside, "x.md"))).toBe(true);
  });
});

describe("store.get / chống đường dẫn lạ", () => {
  it("đọc theo id; tách thân khỏi front matter", async () => {
    const s = mk();
    const m = await s.save({ text: "Tiêu đề\nthân", tags: ["x"] });
    const g = await s.get(m.id);
    expect(g.body).toBe("Tiêu đề\nthân\n");
    expect(g.meta).toMatchObject({ id: m.id, title: "Tiêu đề", tags: ["x"] });
  });
  it("id sai bị chặn: '..', đường dẫn, kiểu, đuôi", async () => {
    mkdirSync(notes, { recursive: true });
    writeFileSync(join(root, "ngoai.md"), "ngoài thư mục");
    const s = mk();
    for (const bad of ["../ngoai.md", "..\\ngoai.md", join(root, "ngoai.md"), "a/b.md", "x.txt", "", 5, null, undefined, { id: 1 }, "con.md", "a.md."]) {
      expect(await code(s.get(bad)), String(bad)).toBe("bad-id");
      expect(await code(s.remove(bad, { confirmed: true })), String(bad)).toBe("bad-id");
      expect(await code(s.exportNote(bad)), String(bad)).toBe("bad-id");
      expect(await code(s.filePath(bad)), String(bad)).toBe("bad-id");
    }
    expect(existsSync(join(root, "ngoai.md"))).toBe(true);
  });
  it("không thấy → not-found; thư mục tên .md → bad-id", async () => {
    mkdirSync(join(notes, "d.md"), { recursive: true });
    const s = mk();
    expect(await code(s.get("khong-co.md"))).toBe("not-found");
    expect(await code(s.get("d.md"))).toBe("bad-id");
  });
  it("file quá lớn → too-large", async () => {
    mkdirSync(notes, { recursive: true });
    writeFileSync(join(notes, "lon.md"), "x".repeat(GET_MAX_BYTES + 1));
    expect(await code(mk().get("lon.md"))).toBe("too-large");
  });
});

describe("store.remove", () => {
  it("có thùng rác: gọi trashItem với đường dẫn đã kiểm, không xóa vĩnh viễn tự ý", async () => {
    const calls: string[] = [];
    const s = mk({ trashItem: async (p) => { calls.push(p); } });
    const m = await s.save({ text: "x" });
    expect(await s.remove(m.id)).toEqual({ trashed: true });
    expect(calls).toEqual([join(notes, m.file)]);
    expect(existsSync(join(notes, m.file))).toBe(true); // đồ giả không xóa
  });
  it("thùng rác lỗi → báo lỗi, file còn nguyên", async () => {
    const s = mk({ trashItem: async () => { throw new Error("không có thùng rác"); } });
    const m = await s.save({ text: "x" });
    expect(await code(s.remove(m.id, { confirmed: true }))).toBe("trash-failed");
    expect(existsSync(join(notes, m.file))).toBe(true);
  });
  it("không có thùng rác: cần xác nhận mới xóa thẳng", async () => {
    const s = mk();
    const m = await s.save({ text: "x" });
    expect(await code(s.remove(m.id))).toBe("needs-confirm");
    expect(await code(s.remove(m.id, { confirmed: false }))).toBe("needs-confirm");
    expect(existsSync(join(notes, m.file))).toBe(true);
    expect(await s.remove(m.id, { confirmed: true })).toEqual({ trashed: false });
    expect(existsSync(join(notes, m.file))).toBe(false);
  });
});

describe("store.exportNote", () => {
  it("có thẻ: sao chép y nguyên từng byte; không ghi đè, đổi tên -2, -3", async () => {
    const s = mk();
    const m = await s.save({ text: "Nội dung #a", tags: ["b"], app: "Code" });
    const a = await s.exportNote(m.id, { tags: true });
    const b = await s.exportNote(m.id);
    const c = await s.exportNote(m.id);
    expect(a.file).toBe(m.file);
    expect(b.file).toBe(m.file.replace(/\.md$/, "-2.md"));
    expect(c.file).toBe(m.file.replace(/\.md$/, "-3.md"));
    expect(readFileSync(a.path)).toEqual(readFileSync(join(notes, m.file)));
    expect(files(out)).toHaveLength(3);
  });
  it("không thẻ: bỏ tags/app trong front matter và dòng chỉ thẻ", async () => {
    const s = mk();
    const m = await s.save({ text: "Nội dung\n#a #b\nhết", tags: ["b"], app: "Code" });
    const r = await s.exportNote(m.id, { tags: false });
    const p = parseNote(readFileSync(r.path, "utf8"));
    expect(p.fields.tags).toEqual([]);
    expect(p.fields.app).toBeUndefined();
    expect(p.body).toBe("Nội dung\nhết\n");
    // bản gốc không đổi
    expect(parseNote(readFileSync(join(notes, m.file), "utf8")).fields.tags).toEqual(["b", "a"]);
  });
  it("file đã có ở thư mục xuất của người dùng không bị đè", async () => {
    const s = mk();
    const m = await s.save({ text: "x" });
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, m.file), "của người dùng");
    const r = await s.exportNote(m.id);
    expect(r.file).not.toBe(m.file);
    expect(readFileSync(join(out, m.file), "utf8")).toBe("của người dùng");
  });
  it("chưa đặt / đặt sai thư mục xuất", async () => {
    const m = await mk().save({ text: "x" });
    expect(await code(mk({ exportDir: () => "" }).exportNote(m.id))).toBe("no-export-dir");
    expect(await code(mk({ exportDir: () => "tuong-doi" }).exportNote(m.id))).toBe("bad-dir");
  });
});

describe("append: ghi âm cuộc họp", () => {
  const meeting = async () => { const s = mk(); const m = await s.save({ text: "Cuộc họp giao ban" }); return { s, id: m.id }; };
  it("nhiều đoạn nối cùng lúc: không mất đoạn nào", async () => {
    const { s, id } = await meeting(); await Promise.all(Array.from({ length: 12 }, (_, i) => s.append(id, `Đoạn ${i} tiếng Việt`)));
    const { body } = await s.get(id); for (let i = 0; i < 12; i++) expect(body).toContain(`Đoạn ${i} tiếng Việt`);
    expect(body).not.toContain("\n\n\n");
  });
  it("chỉ ghi thêm vào cuối, không viết lại phần đã có (mất điện giữa chừng không làm mất cả cuộc họp)", async () => {
    const { s, id } = await meeting(); await s.append(id, "Đoạn một");
    const p = join(notes, id); const raw = Buffer.concat([readFileSync(p), Buffer.from([0xff, 0xfe]), Buffer.from(" \r\n\r\n")]); writeFileSync(p, raw); // byte lạ do trình soạn thảo khác
    await s.append(id, "Đoạn hai"); const out = readFileSync(p); const keep = raw.length - 5;
    expect(out.subarray(0, keep).equals(raw.subarray(0, keep))).toBe(true); expect(out.subarray(keep).toString("utf8")).toBe("\n\nĐoạn hai\n");
  });
});

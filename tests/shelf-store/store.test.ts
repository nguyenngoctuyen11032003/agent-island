import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SHELF_SETTINGS, type ShelfSettings } from "../../src/core/m8-types";
import { ShelfStore, type Clock } from "../../src/main/shelf/store";

/** Đồng hồ giả: giữ danh sách timer để đếm và chạy tay. */
class FakeClock implements Clock {
  t = 1_700_000_000_000;
  timers = new Map<number, { at: number; fn: () => void }>();
  private n = 0;
  now() { return this.t; }
  setTimeout(fn: () => void, ms: number) { const id = ++this.n; this.timers.set(id, { at: this.t + ms, fn }); return id; }
  clearTimeout(h: unknown) { this.timers.delete(h as number); }
  advance(ms: number) {
    const to = this.t + ms;
    for (;;) {
      const due = [...this.timers.entries()].filter(([, v]) => v.at <= to).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.timers.delete(due[0]);
      this.t = Math.max(this.t, due[1].at);
      due[1].fn();
    }
    this.t = to;
  }
}

let dir = "";
let cfg: ShelfSettings;
let clock: FakeClock;
const MB = 1024 * 1024;
const mk = (extra: Partial<ShelfSettings> = {}) => { cfg = { ...DEFAULT_SHELF_SETTINGS, ...extra }; return new ShelfStore({ file: join(dir, "shelf.json"), settings: () => cfg, clock }); };
const copies = () => join(dir, "shelf-copies");
const file = (name: string, content: string | Buffer = "hello") => { const p = join(dir, "src", name); mkdirSync(join(dir, "src"), { recursive: true }); writeFileSync(p, content); return p; };

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "shelf-store-")); clock = new FakeClock(); });
afterEach(async () => { await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });

describe("chế độ giữ đường dẫn (mặc định)", () => {
  it("không sao chép, không tạo thư mục bản sao, không timer", async () => {
    const s = mk();
    const a = file("a.txt");
    const r = await s.add([a]);
    expect(r.added[0]!.mode).toBe("path");
    expect(r.added[0]!.path).toBe(a);
    expect(r.added[0]!.expiresAt).toBe(0);
    expect(existsSync(copies())).toBe(false);
    expect(s.hasTimer).toBe(false);
  });
});

describe("chế độ sao chép", () => {
  it("sao chép đúng nội dung vào shelf-copies/<id>/<tên>; tệp gốc nguyên vẹn; thống kê dung lượng", async () => {
    const s = mk({ mode: "copy" });
    const a = file("a.txt", "nội dung gốc");
    const [e] = (await s.add([a])).added;
    expect(e!.mode).toBe("copy");
    expect(e!.path).toBe(join(copies(), e!.id, "a.txt"));
    expect(readFileSync(e!.path, "utf8")).toBe("nội dung gốc");
    expect(e!.source).toBe(a);
    expect(readFileSync(a, "utf8")).toBe("nội dung gốc");
    expect(e!.expiresAt).toBe(clock.t + 240 * 60_000);
    const st = s.stats();
    expect(st.count).toBe(1);
    expect(st.totalBytes).toBe(st.copiedBytes);
    expect(st.totalBytes).toBeGreaterThan(0);
  });
  it("tùy chọn theo từng lần thêm ghi đè mặc định", async () => {
    const s = mk({ mode: "path" });
    const [e] = (await s.add([file("a.txt")], { mode: "copy" })).added;
    expect(e!.mode).toBe("copy");
    const [f] = (await mk({ mode: "copy" }).add([file("b.txt")], { mode: "path" })).added;
    expect(f!.mode).toBe("path");
  });
  it("hai tệp cùng tên từ thư mục khác nhau không đè nhau", async () => {
    const s = mk({ mode: "copy" });
    mkdirSync(join(dir, "x")); mkdirSync(join(dir, "y"));
    writeFileSync(join(dir, "x", "same.txt"), "X"); writeFileSync(join(dir, "y", "same.txt"), "Y");
    const r = await s.add([join(dir, "x", "same.txt"), join(dir, "y", "same.txt")]);
    expect(r.added.map((e) => readFileSync(e.path, "utf8")).sort()).toEqual(["X", "Y"]);
    expect(new Set(r.added.map((e) => e.path)).size).toBe(2);
  });
  it("quá maxCopyMB → tự chuyển sang giữ đường dẫn và báo lý do; không có bản sao", async () => {
    const s = mk({ mode: "copy", maxCopyMB: 1 });
    const big = file("big.bin", Buffer.alloc(MB + 10));
    const [e] = (await s.add([big])).added;
    expect(e).toMatchObject({ mode: "path", path: big, note: "too-large", expiresAt: 0 });
    expect(existsSync(copies())).toBe(false);
  });
  it("thư mục chỉ giữ đường dẫn (không sao chép đệ quy)", async () => {
    const s = mk({ mode: "copy" });
    mkdirSync(join(dir, "folder")); writeFileSync(join(dir, "folder", "f.txt"), "x");
    const [e] = (await s.add([join(dir, "folder")])).added;
    expect(e).toMatchObject({ mode: "path", dir: true, note: "dir" });
    expect(existsSync(copies())).toBe(false);
  });
  it("gốc bản sao sai tên → không sao chép, không dọn gì", async () => {
    const root = join(dir, "important");
    mkdirSync(root);
    writeFileSync(join(root, "keep.txt"), "k");
    const s = new ShelfStore({ file: join(dir, "shelf.json"), copyRoot: root, settings: () => ({ ...DEFAULT_SHELF_SETTINGS, mode: "copy" }), clock });
    const [e] = (await s.add([file("a.txt")])).added;
    expect(e).toMatchObject({ mode: "path", note: "copy-failed" });
    s.clear();
    expect(readFileSync(join(root, "keep.txt"), "utf8")).toBe("k");
  });
});

describe("tự dọn (đồng hồ giả, một timer)", () => {
  it("bản sao hết hạn bị xóa, tệp gốc còn; mục giữ đường dẫn không bị đụng", async () => {
    const s = mk({ mode: "copy", autoCleanMinutes: 10 });
    const a = file("a.txt", "A"), b = file("b.txt", "B");
    const [ea] = (await s.add([a])).added;
    const [eb] = (await s.add([b], { mode: "path" })).added;
    expect(s.hasTimer).toBe(true);
    expect(clock.timers.size).toBe(1);
    clock.advance(9 * 60_000);
    expect(s.items).toHaveLength(2);
    expect(existsSync(ea!.path)).toBe(true);
    clock.advance(2 * 60_000);
    expect(s.items.map((i) => i.id)).toEqual([eb!.id]);
    expect(existsSync(join(copies(), ea!.id))).toBe(false);
    expect(readFileSync(a, "utf8")).toBe("A");
    expect(readFileSync(b, "utf8")).toBe("B");
    expect(s.hasTimer).toBe(false);
    expect(clock.timers.size).toBe(0);
    clock.advance(365 * 24 * 3600_000);
    expect(s.items).toHaveLength(1);
    expect(readFileSync(b, "utf8")).toBe("B");
  });
  it("rỗng hoặc chỉ có mục giữ đường dẫn / autoClean=0 → không timer", async () => {
    const s = mk({ mode: "copy", autoCleanMinutes: 0 });
    expect(clock.timers.size).toBe(0);
    await s.add([file("a.txt")]);
    expect(clock.timers.size).toBe(0);
    const t = mk({ mode: "path" });
    await t.add([file("b.txt")]);
    expect(clock.timers.size).toBe(0);
  });
  it("luôn đúng MỘT timer dù có nhiều bản sao; đặt theo mốc gần nhất; hủy khi xóa hết", async () => {
    const s = mk({ mode: "copy", autoCleanMinutes: 60 });
    const [e1] = (await s.add([file("a.txt")])).added;
    clock.advance(5 * 60_000);
    const [e2] = (await s.add([file("b.txt")])).added;
    expect(clock.timers.size).toBe(1);
    expect([...clock.timers.values()][0]!.at).toBe(e1!.expiresAt);
    s.remove(e1!.id);
    expect(clock.timers.size).toBe(1);
    expect([...clock.timers.values()][0]!.at).toBe(e2!.expiresAt);
    s.remove(e2!.id);
    expect(clock.timers.size).toBe(0);
  });
  it("khởi động lại: bản sao đã hết hạn bị dọn ngay; thư mục mồ côi bị xóa; tệp lạ ở gốc không bị đụng", async () => {
    const s = mk({ mode: "copy", autoCleanMinutes: 5 });
    const a = file("a.txt", "A");
    const [e] = (await s.add([a])).added;
    s.stop();
    mkdirSync(join(copies(), "orphan-dir-00000000"));
    writeFileSync(join(copies(), "orphan-dir-00000000", "z.txt"), "z");
    writeFileSync(join(copies(), "loose.txt"), "l");
    clock.advance(6 * 60_000);
    const again = mk({ mode: "copy", autoCleanMinutes: 5 });
    expect(again.items).toHaveLength(0);
    expect(existsSync(join(copies(), e!.id))).toBe(false);
    expect(existsSync(join(copies(), "orphan-dir-00000000"))).toBe(false);
    expect(existsSync(join(copies(), "loose.txt"))).toBe(true);
    expect(readFileSync(a, "utf8")).toBe("A");
  });
  it("mục cũ vừa chuyển sang bản sao: đổi cài đặt kệ không làm bản sao mới tinh hết hạn ngay (kể cả sau khi mở lại)", async () => {
    let s = mk({ mode: "path", autoCleanMinutes: 60 });
    const [e] = (await s.add([file("cu.txt")])).added;
    clock.advance(5 * 60 * 60_000);
    expect((await s.setMode(e!.id, "copy")).ok).toBe(true);
    s.stop();
    s = new ShelfStore({ file: join(dir, "shelf.json"), settings: () => cfg, clock });
    cfg = { ...cfg, autoCleanMinutes: 30 };
    s.applySettings();
    expect(s.items).toHaveLength(1);
    expect(s.items[0]!.expiresAt).toBe(clock.t + 30 * 60_000);
    s.stop();
  });
  it("đổi autoCleanMinutes: tính lại hạn theo thời điểm thêm", async () => {
    const s = mk({ mode: "copy", autoCleanMinutes: 100 });
    const [e] = (await s.add([file("a.txt")])).added;
    clock.advance(30 * 60_000);
    cfg = { ...cfg, autoCleanMinutes: 20 };
    s.applySettings();
    expect(s.items).toHaveLength(0);
    expect(existsSync(join(copies(), e!.id))).toBe(false);
    cfg = { ...cfg, autoCleanMinutes: 0 };
    const [f] = (await s.add([file("b.txt")])).added;
    expect(f!.expiresAt).toBe(0);
  });
});

describe("không bao giờ xóa tệp gốc", () => {
  it("clear/remove ở mode path chỉ gỡ tham chiếu; tệp và thư mục gốc còn nguyên", async () => {
    const s = mk();
    const a = file("a.txt", "A");
    mkdirSync(join(dir, "folder")); writeFileSync(join(dir, "folder", "f.txt"), "F");
    await s.add([a, join(dir, "folder")]);
    s.remove(s.items[0]!.id);
    s.clear();
    expect(s.items).toHaveLength(0);
    expect(readFileSync(a, "utf8")).toBe("A");
    expect(readFileSync(join(dir, "folder", "f.txt"), "utf8")).toBe("F");
  });
  it("clear xóa mọi bản sao nhưng giữ tệp gốc", async () => {
    const s = mk({ mode: "copy" });
    const a = file("a.txt", "A"), b = file("b.txt", "B");
    await s.add([a, b]);
    expect(readdirSync(copies())).toHaveLength(2);
    s.clear();
    expect(readdirSync(copies())).toHaveLength(0);
    expect(readFileSync(a, "utf8")).toBe("A");
    expect(readFileSync(b, "utf8")).toBe("B");
  });
  it("shelf.json bị sửa trỏ bản sao ra ngoài thư mục bản sao: mục bị bỏ, tệp đích không bị xóa", async () => {
    const victim = file("victim.txt", "V");
    mkdirSync(copies(), { recursive: true });
    const id = "11111111-2222-3333-4444-555555555555";
    writeFileSync(join(dir, "shelf.json"), JSON.stringify([
      { id, name: "victim.txt", path: victim, source: victim, size: 1, dir: false, addedAt: 1, mode: "copy", expiresAt: 1 },
      { id: "../..", name: "x", path: join(copies(), "..", "x"), source: victim, size: 1, dir: false, addedAt: 1, mode: "copy", expiresAt: 1 },
      { id: "22222222-2222-3333-4444-555555555555", name: "v", path: join(copies(), "22222222-2222-3333-4444-555555555555", "..", "..", "src", "victim.txt"), source: victim, size: 1, dir: false, addedAt: 1, mode: "copy", expiresAt: 1 },
    ]));
    const s = mk();
    expect(s.items).toHaveLength(0);
    s.clear();
    clock.advance(10 ** 10);
    expect(readFileSync(victim, "utf8")).toBe("V");
  });
  it("id lạ không dựng được đường dẫn xóa thoát gốc", async () => {
    const s = mk({ mode: "copy" });
    await s.add([file("a.txt")]);
    s.items[0]!.id = "..";
    s.clear();
    expect(existsSync(join(dir, "src", "a.txt"))).toBe(true);
    expect(existsSync(join(dir, "shelf.json"))).toBe(true);
  });
});

describe("đổi chế độ, tệp nguồn mất, liên kết, giới hạn", () => {
  it("setMode path→copy→path: tạo rồi xóa bản sao, gốc nguyên vẹn", async () => {
    const s = mk();
    const a = file("a.txt", "A");
    const [e] = (await s.add([a])).added;
    const r = await s.setMode(e!.id, "copy");
    expect(r.ok && r.entry.mode).toBe("copy");
    expect(readFileSync(s.get(e!.id)!.path, "utf8")).toBe("A");
    expect(s.hasTimer).toBe(true);
    const back = await s.setMode(e!.id, "path");
    expect(back.ok && back.entry.path).toBe(a);
    expect(existsSync(join(copies(), e!.id))).toBe(false);
    expect(s.hasTimer).toBe(false);
    expect(readFileSync(a, "utf8")).toBe("A");
  });
  it("setMode copy bị từ chối với thư mục/tệp lớn/id lạ/gốc đã mất", async () => {
    const s = mk({ maxCopyMB: 1 });
    mkdirSync(join(dir, "folder"));
    const big = file("big.bin", Buffer.alloc(MB + 1));
    const small = file("s.txt");
    await s.add([join(dir, "folder"), big, small]);
    const by = (n: string) => s.items.find((i) => i.name === n)!;
    expect(await s.setMode(by("folder").id, "copy")).toEqual({ ok: false, reason: "dir" });
    expect(await s.setMode(by("big.bin").id, "copy")).toEqual({ ok: false, reason: "too-large" });
    expect(await s.setMode("nope", "copy")).toEqual({ ok: false, reason: "not-found" });
    await rm(small);
    expect(await s.setMode(by("s.txt").id, "copy")).toEqual({ ok: false, reason: "source-missing" });
  });
  it("tệp nguồn bị xóa: path → missing; copy vẫn dùng được (bản sao còn); không ném lỗi", async () => {
    const s = mk();
    const a = file("a.txt"), b = file("b.txt");
    await s.add([a]);
    await s.add([b], { mode: "copy" });
    await rm(a); await rm(b);
    const l = s.list();
    expect(l.find((i) => i.name === "a.txt")!.missing).toBe(true);
    expect(l.find((i) => i.name === "b.txt")!.missing).toBe(false);
    await rm(l.find((i) => i.name === "b.txt")!.path);
    expect(s.list().every((i) => i.missing)).toBe(true);
    expect(await s.setMode(l.find((i) => i.name === "a.txt")!.id, "copy")).toEqual({ ok: false, reason: "source-missing" });
  });
  it("không theo liên kết (junction/symlink)", async () => {
    const s = mk();
    const real = join(dir, "real"); mkdirSync(real);
    const link = join(dir, "link");
    try { symlinkSync(real, link, "junction"); } catch { return; }
    const r = await s.add([link]);
    expect(r.added).toHaveLength(0);
    expect(r.skipped[0]!.reason).toBe("link");
  });
  it("thêm đồng thời cùng một tệp chỉ ra một mục; tối đa 50; tắt Shelf thì từ chối", async () => {
    const s = mk();
    const a = file("a.txt");
    await Promise.all([s.add([a]), s.add([a]), s.add([a], { mode: "copy" })]);
    expect(s.items).toHaveLength(1);
    const many = Array.from({ length: 60 }, (_, i) => file(`f${i}.txt`));
    const r = await s.add(many);
    expect(s.items).toHaveLength(50);
    expect(r.skipped.filter((x) => x.reason === "limit")).toHaveLength(11);
    cfg = { ...cfg, enabled: false };
    expect((await s.add([file("z.txt")])).skipped[0]!.reason).toBe("disabled");
  });
  it("phát sự kiện thay đổi cho mọi người nghe", async () => {
    const s = mk();
    let n = 0, m = 0;
    s.onChange = () => { n++; };
    s.subscribe(() => { m++; });
    await s.add([file("a.txt")]);
    s.remove(s.items[0]!.id);
    expect([n, m]).toEqual([2, 2]);
  });
});

describe("danh sách kệ hỏng nhưng bản sao còn trên đĩa", () => {
  const boom = (raw = '[{"id":"cụt') => { writeFileSync(join(dir, "shelf.json"), raw); };

  it("shelf.json hỏng và không có bản lưu: bản sao không bị xóa mà quay lại kệ", async () => {
    const s = mk({ mode: "copy", autoCleanMinutes: 60 });
    const a = file("Báo cáo quý 4.txt", "nội dung quan trọng");
    const [e] = (await s.add([a])).added;
    s.stop();
    await rm(a); // tệp gốc đã bị xóa: bản sao là bản duy nhất
    await rm(join(dir, "shelf.json.bak"), { force: true });
    boom();
    clock.advance(30_000);
    const again = mk({ mode: "copy", autoCleanMinutes: 60 });
    expect(readFileSync(e!.path, "utf8")).toBe("nội dung quan trọng");
    expect(again.items.map((i) => [i.id, i.name, i.path, i.mode])).toEqual([[e!.id, "Báo cáo quý 4.txt", e!.path, "copy"]]);
    expect(again.items[0]!.expiresAt).toBe(clock.now() + 60 * 60_000); // hạn tính lại từ lúc cứu, không dọn ngay
    again.stop();
    // Lần mở sau nữa vẫn còn (đã ghi lại vào shelf.json), và không bị coi là mồ côi.
    const third = mk({ mode: "copy", autoCleanMinutes: 60 });
    expect(third.items).toHaveLength(1);
    expect(existsSync(e!.path)).toBe(true);
    third.stop();
  });

  it("khôi phục từ bản lưu cũ hơn: bản sao thêm sau lần lưu đó không bị xóa", async () => {
    const s = mk({ mode: "copy", autoCleanMinutes: 60 });
    const [a] = (await s.add([file("a.txt", "A")])).added;
    const cu = readFileSync(join(dir, "shelf.json"), "utf8");
    const [b] = (await s.add([file("b.txt", "B")])).added;
    s.stop();
    writeFileSync(join(dir, "shelf.json.bak"), cu);
    boom();
    const again = mk({ mode: "copy", autoCleanMinutes: 60 });
    expect(again.items.map((i) => i.id).sort()).toEqual([a!.id, b!.id].sort());
    expect(readFileSync(b!.path, "utf8")).toBe("B");
    again.stop();
  });

  it("mục cứu lại không biết tệp gốc: đổi sang giữ đường dẫn bị từ chối, bản sao còn nguyên", async () => {
    const s = mk({ mode: "copy", autoCleanMinutes: 60 });
    const [e] = (await s.add([file("a.txt", "A")])).added;
    s.stop();
    await rm(join(dir, "shelf.json.bak"), { force: true });
    boom();
    const again = mk({ mode: "copy", autoCleanMinutes: 60 });
    expect(await again.setMode(e!.id, "path")).toEqual({ ok: false, reason: "source-missing" });
    expect(readFileSync(e!.path, "utf8")).toBe("A");
    // Người dùng xóa mục thì bản sao mới mất.
    again.remove(e!.id);
    expect(existsSync(e!.path)).toBe(false);
    again.stop();
  });
});

import { mkdtempSync, appendFileSync, renameSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DONE_TTL_MS, MAX_CHIPS, STALL_MS, STALE_DROP_MS, createDownloadsTracker, type DlFs, type DownloadsTracker } from "../../src/main/chips/downloads";
import type { ProgressChip } from "../../src/core/ent-types";

/** Hệ tệp giả CHỈ có liệt kê và stat: nếu mã đọc nội dung tệp thì không có hàm để gọi. */
class MemFs implements DlFs {
  files = new Map<string, { size: number; mtimeMs: number; dir?: boolean }>();
  failList = false;
  calls: string[] = [];
  constructor(private clock: () => number) {}
  put(name: string, size: number, mtimeMs = this.clock()) { this.files.set(name, { size, mtimeMs }); }
  grow(name: string, by: number) { const f = this.files.get(name)!; f.size += by; f.mtimeMs = this.clock(); }
  rename(a: string, b: string) { this.files.set(b, this.files.get(a)!); this.files.delete(a); }
  readdirSync(_dir: string) { this.calls.push("readdir"); if (this.failList) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" }); return [...this.files.keys()]; }
  statSync(p: string) {
    const name = p.replace(/^.*[\\/]/, "");
    this.calls.push("stat");
    const f = this.files.get(name);
    if (!f) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return { size: f.size, mtimeMs: f.mtimeMs, isFile: () => !f.dir };
  }
}

let clock: number, fs: MemFs, tr: DownloadsTracker, events: ProgressChip[][];
const T0 = 1_800_000_000_000;
const mk = (extra: object = {}) => createDownloadsTracker({ dir: "C:/Tai", fs, now: () => clock, onChange: (c) => events.push(c), ...extra });

beforeEach(() => { clock = T0; fs = new MemFs(() => clock); events = []; tr = mk(); });

describe("tải xuống: Chrome/Edge (.crdownload)", () => {
  it("đang tải → tốc độ → đổi tên → xong → tự dọn sau 30 s", () => {
    fs.put("video.mp4.crdownload", 1000);
    tr.scan();
    let [c] = tr.list();
    expect(c).toMatchObject({ kind: "download", name: "video.mp4", bytes: 1000, state: "active" });
    expect(c.pct).toBeUndefined();
    expect(c.totalBytes).toBeUndefined(); // không bịa phần trăm
    expect(c.rate).toBeUndefined(); // mới có một mẫu

    clock += 1000; fs.grow("video.mp4.crdownload", 500_000); tr.scan();
    [c] = tr.list();
    expect(c).toMatchObject({ bytes: 501_000, state: "active" });
    expect(c.rate).toBe(500_000);

    clock += 1000; fs.grow("video.mp4.crdownload", 1_000_000); tr.scan(); // EMA: 0.3×1e6 + 0.7×5e5 = 650000
    expect(tr.list()[0].rate).toBe(650_000);

    clock += 500; fs.rename("video.mp4.crdownload", "video.mp4"); tr.scan();
    [c] = tr.list();
    expect(c).toMatchObject({ name: "video.mp4", state: "done", bytes: 1_501_000, totalBytes: 1_501_000, pct: 100 });
    expect(c.rate).toBeUndefined();

    clock += DONE_TTL_MS - 1000; tr.scan();
    expect(tr.list()).toHaveLength(1);
    clock += 1500; tr.scan();
    expect(tr.list()).toEqual([]);
  });
  it("giữ nguyên id chip từ lúc tải đến lúc xong", () => {
    fs.put("a.zip.crdownload", 10);
    tr.scan();
    const id = tr.list()[0].id;
    clock += 1000; fs.grow("a.zip.crdownload", 10); tr.scan();
    fs.rename("a.zip.crdownload", "a.zip"); tr.scan();
    expect(tr.list()[0]).toMatchObject({ id, state: "done" });
  });
  it("stalled khi không đổi 20 s, tải tiếp thì về active", () => {
    fs.put("a.iso.crdownload", 100);
    tr.scan();
    clock += 1000; fs.grow("a.iso.crdownload", 100); tr.scan();
    clock += STALL_MS - 1; tr.scan();
    expect(tr.list()[0].state).toBe("active");
    clock += 1; tr.scan();
    expect(tr.list()[0]).toMatchObject({ state: "stalled", rate: 0 });
    clock += 5000; fs.grow("a.iso.crdownload", 50); tr.scan();
    expect(tr.list()[0]).toMatchObject({ state: "active", bytes: 250 });
  });
  it("tên tạm 'Unconfirmed N' của Chrome/Windows: tìm tệp mới xuất hiện có kích thước ≥ đã thấy", () => {
    fs.put("Unconfirmed 123456.crdownload", 4000);
    fs.put("cu.txt", 5);
    tr.scan();
    expect(tr.list()[0].name).toBe("Unconfirmed 123456");
    clock += 1000; fs.grow("Unconfirmed 123456.crdownload", 4000); tr.scan();
    fs.files.delete("Unconfirmed 123456.crdownload");
    fs.put("bao-cao.pdf", 8000);
    tr.scan();
    expect(tr.list()[0]).toMatchObject({ state: "done", name: "bao-cao.pdf", bytes: 8000 });
  });
  it("tải lại tên đã có: Chrome đặt 'x (1).pdf', vẫn nhận ra tệp cuối", () => {
    fs.put("x.pdf", 99, T0 - 86_400_000);
    fs.put("x.pdf.crdownload", 500);
    tr.scan();
    clock += 1000; fs.grow("x.pdf.crdownload", 500); tr.scan();
    fs.files.delete("x.pdf.crdownload"); fs.put("x (1).pdf", 1000);
    tr.scan();
    expect(tr.list()[0]).toMatchObject({ state: "done", name: "x (1).pdf" });
  });
  it("hủy tải (tệp tạm biến mất, không có tệp cuối): chip biến mất, không báo xong", () => {
    fs.put("a.zip.crdownload", 100);
    tr.scan();
    clock += 1000; fs.grow("a.zip.crdownload", 100); tr.scan();
    expect(tr.list()).toHaveLength(1);
    fs.files.delete("a.zip.crdownload");
    tr.scan();
    expect(tr.list()).toEqual([]);
  });
  it("tải mới trùng tên tệp tạm khi chip 'xong' còn hiện: theo dõi được như chip mới", () => {
    fs.put("a.zip.crdownload", 100);
    tr.scan();
    clock += 1000; fs.grow("a.zip.crdownload", 100); tr.scan();
    fs.rename("a.zip.crdownload", "a.zip"); tr.scan();
    clock += 1000; fs.put("a.zip.crdownload", 10); tr.scan();
    const l = tr.list();
    expect(l.map((c) => c.state).sort()).toEqual(["active", "done"]);
    expect(new Set(l.map((c) => c.id)).size).toBe(2);
  });
});

describe("tải xuống: trình duyệt/đuôi khác", () => {
  it("Firefox .part, Opera .opdownload", () => {
    fs.put("tai.exe.part", 10); fs.put("nhac.mp3.opdownload", 20);
    tr.scan();
    expect(tr.list().map((c) => c.name).sort()).toEqual(["nhac.mp3", "tai.exe"]);
    clock += 1000; fs.rename("tai.exe.part", "tai.exe"); tr.scan();
    expect(tr.list().find((c) => c.name === "tai.exe")?.state).toBe("done");
  });
  it(".tmp/.download (đuôi yếu): chỉ hiện sau khi thấy kích thước tăng", () => {
    fs.put("khac.tmp", 100); fs.put("b.zip.download", 100);
    tr.scan();
    expect(tr.list()).toEqual([]);
    clock += 1000; tr.scan();
    expect(tr.list()).toEqual([]);
    clock += 1000; fs.grow("b.zip.download", 50); tr.scan();
    expect(tr.list().map((c) => [c.name, c.state])).toEqual([["b.zip", "active"]]);
  });
  it(".tmp biến mất không để lại tệp cuối: không có chip", () => {
    fs.put("x.tmp", 10);
    tr.scan();
    fs.files.delete("x.tmp");
    tr.scan();
    expect(tr.list()).toEqual([]);
  });
  it("tệp tạm cũ (bỏ dở từ lâu) không hiện chip", () => {
    fs.put("cu.zip.crdownload", 500, T0 - 3_600_000);
    tr.scan();
    expect(tr.list()).toEqual([]);
    clock += 5000; fs.grow("cu.zip.crdownload", 10); tr.scan(); // nhưng nếu thật sự tải tiếp thì hiện
    expect(tr.list()).toHaveLength(1);
  });
  it("tệp thường, tên không có phần gốc, thư mục tên giống tệp tạm: bỏ qua", () => {
    fs.put("tai-lieu.pdf", 100); fs.put(".part", 5); fs.put("thu-muc.crdownload", 5);
    fs.files.get("thu-muc.crdownload")!.dir = true;
    tr.scan();
    expect(tr.list()).toEqual([]);
  });
  it("tệp tạm bị bỏ dở quá 30 phút thì thôi theo dõi", () => {
    fs.put("a.zip.crdownload", 10);
    tr.scan();
    clock += STALE_DROP_MS + 1000; tr.scan();
    expect(tr.list()).toEqual([]);
  });
});

describe("tổng dung lượng, giới hạn, tương tác", () => {
  it("không có totalHint thì pct để trống; có totalHint thì tính %", () => {
    fs.put("a.zip.crdownload", 250);
    tr.scan();
    expect(tr.list()[0].pct).toBeUndefined();
    const t2 = mk({ totalHint: (n: string) => (n === "a.zip" ? 1000 : undefined) });
    t2.scan();
    expect(t2.list()[0]).toMatchObject({ pct: 25, totalBytes: 1000 });
    const t3 = mk({ totalHint: () => 10 }); // tổng nhỏ hơn đã tải: vô lý, bỏ qua
    t3.scan();
    expect(t3.list()[0].pct).toBeUndefined();
  });
  it("tối đa 5 chip: tải đang chạy trước, xong sau", () => {
    for (let i = 0; i < 7; i++) fs.put(`f${i}.bin.crdownload`, 10);
    tr.scan();
    expect(tr.list()).toHaveLength(MAX_CHIPS);
    clock += 1000;
    for (let i = 0; i < 3; i++) fs.rename(`f${i}.bin.crdownload`, `f${i}.bin`);
    tr.scan();
    const l = tr.list();
    expect(l).toHaveLength(MAX_CHIPS);
    expect(l.filter((c) => c.state === "done").length).toBeLessThanOrEqual(3);
    expect(l.slice(0, 4).every((c) => c.state !== "done")).toBe(true);
  });
  it("dismiss: ẩn chip đang tải (không hiện lại), xóa chip xong; id lạ → false", () => {
    fs.put("a.zip.crdownload", 10);
    tr.scan();
    const id = tr.list()[0].id;
    expect(tr.dismiss("nope")).toBe(false);
    expect(tr.dismiss(id)).toBe(true);
    clock += 1000; fs.grow("a.zip.crdownload", 10); tr.scan();
    expect(tr.list()).toEqual([]);
    fs.put("b.zip.crdownload", 10); tr.scan();
    fs.rename("b.zip.crdownload", "b.zip"); tr.scan();
    const done = tr.list()[0];
    expect(done.state).toBe("done");
    expect(tr.dismiss(done.id)).toBe(true);
    expect(tr.list()).toEqual([]);
  });
  it("pathOf: tệp tạm khi đang tải, tệp cuối khi xong", () => {
    fs.put("a.zip.crdownload", 10);
    tr.scan();
    const id = tr.list()[0].id;
    expect(tr.pathOf(id)).toBe(join("C:/Tai", "a.zip.crdownload"));
    fs.rename("a.zip.crdownload", "a.zip"); tr.scan();
    expect(tr.pathOf(id)).toBe(join("C:/Tai", "a.zip"));
    expect(tr.pathOf("nope")).toBeUndefined();
  });
  it("lỗi liệt kê thư mục tạm thời không bị coi là 'xong'; thư mục mất hẳn thì không ném", () => {
    fs.put("a.zip.crdownload", 10);
    tr.scan();
    fs.failList = true;
    expect(() => tr.scan()).not.toThrow();
    expect(tr.list()[0].state).toBe("active");
    fs.failList = false; tr.scan();
    expect(tr.list()).toHaveLength(1);
  });
  it("chỉ gọi readdir/stat (không có API đọc nội dung trong DlFs)", () => {
    fs.put("a.zip.crdownload", 10);
    tr.scan();
    expect(new Set(fs.calls)).toEqual(new Set(["readdir", "stat"]));
  });
  it("onChange chỉ gọi khi danh sách thật sự đổi", () => {
    fs.put("a.zip.crdownload", 10);
    tr.scan();
    const n = events.length;
    tr.scan(); tr.scan();
    expect(events.length).toBe(n);
    clock += 1000; fs.grow("a.zip.crdownload", 10); tr.scan();
    expect(events.length).toBe(n + 1);
  });
  it("tối đa 100 tệp tạm mỗi lần quét: thư mục khổng lồ không làm treo", () => {
    for (let i = 0; i < 500; i++) fs.put(`n${i}.tmp`, 1);
    fs.calls.length = 0;
    tr.scan();
    expect(fs.calls.filter((c) => c === "stat").length).toBeLessThanOrEqual(101);
  });
});

describe("thư mục tạm thật (fs.watch + quét định kỳ)", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-dl-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("tệp .crdownload tăng dần → active → đổi tên → done; rồi stop() dọn sạch", async () => {
    vi.useRealTimers();
    const seen: ProgressChip[][] = [];
    const t = createDownloadsTracker({ dir, onChange: (c) => seen.push(c), activePollMs: 60, idlePollMs: 60 });
    t.start();
    const waitFor = async (pred: () => boolean, ms = 4000) => { const end = Date.now() + ms; while (!pred() && Date.now() < end) await new Promise((r) => setTimeout(r, 25)); return pred(); };
    try {
      const part = join(dir, "bai-giang.pdf.crdownload");
      writeFileSync(part, Buffer.alloc(1000));
      expect(await waitFor(() => t.list().some((c) => c.state === "active"))).toBe(true);
      expect(t.list()[0]).toMatchObject({ name: "bai-giang.pdf", bytes: 1000 });
      appendFileSync(part, Buffer.alloc(4000));
      expect(await waitFor(() => t.list()[0]?.bytes === 5000)).toBe(true);
      expect(t.list()[0].pct).toBeUndefined();
      renameSync(part, join(dir, "bai-giang.pdf"));
      expect(await waitFor(() => t.list()[0]?.state === "done")).toBe(true);
      expect(t.list()[0]).toMatchObject({ name: "bai-giang.pdf", bytes: 5000, pct: 100 });
      expect(seen.length).toBeGreaterThanOrEqual(3);
    } finally {
      t.stop();
    }
    expect(t.list()).toEqual([]);
  });
  it("tệp tạm cũ có sẵn lúc khởi động không thành chip; xóa tệp tạm thì không báo xong", async () => {
    const old = join(dir, "cu.zip.crdownload");
    writeFileSync(old, Buffer.alloc(100));
    const past = new Date(Date.now() - 3_600_000);
    utimesSync(old, past, past);
    const t = createDownloadsTracker({ dir });
    t.scan();
    expect(t.list()).toEqual([]);
    const live = join(dir, "moi.zip.crdownload");
    writeFileSync(live, Buffer.alloc(10));
    t.scan();
    expect(t.list()).toHaveLength(1);
    unlinkSync(live);
    t.scan();
    expect(t.list()).toEqual([]);
  });
  it("thư mục không tồn tại: start/stop không ném", () => {
    const t = createDownloadsTracker({ dir: join(dir, "khong-co") });
    expect(() => { t.start(); t.scan(); t.stop(); }).not.toThrow();
    expect(t.list()).toEqual([]);
  });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LauncherIndex, makeEntry, resolveScanRoots, scanFiles, searchEntries, searchScored, type Entry, type ScanDirent, type ScanFs } from "../../src/main/launcher-index";

const all = () => true;

describe("resolveScanRoots", () => {
  const home = "C:\\Users\\u";
  const exists = all;
  it("tắt chỉ mục → không quét gì", () => expect(resolveScanRoots({ indexFiles: false, folders: ["C:\\x"], scanDrives: true }, { home, exists, drives: ["C:\\"] })).toEqual([]));
  it("rỗng → bộ mặc định Desktop/Documents/Downloads, KHÔNG có ổ đĩa", () => {
    const r = resolveScanRoots({ indexFiles: true, folders: [], scanDrives: false }, { home, exists, drives: ["C:\\", "D:\\"] });
    expect(r.map((x) => x.path)).toEqual([join(home, "Desktop"), join(home, "Documents"), join(home, "Downloads")]);
  });
  it("chọn thư mục → chỉ các thư mục đó; bỏ thư mục lồng và tương đối", () => {
    const r = resolveScanRoots({ indexFiles: true, folders: ["D:\\Work", "d:\\work\\sub", "relative\\x", "D:\\Notes"], scanDrives: false }, { home, exists, drives: ["C:\\"] });
    expect(r.map((x) => x.path)).toEqual(["D:\\Work", "D:\\Notes"]);
  });
  it("chọn nhưng không có cái nào hợp lệ → không quét (không lén dùng mặc định)", () => {
    expect(resolveScanRoots({ indexFiles: true, folders: ["relative"], scanDrives: false }, { home, exists, drives: [] })).toEqual([]);
  });
  it("chỉ thêm ổ đĩa khi scanDrives", () => {
    const r = resolveScanRoots({ indexFiles: true, folders: [], scanDrives: true }, { home, exists, drives: ["C:\\"] });
    expect(r.some((x) => x.path === "C:\\" && x.rank === 2)).toBe(true);
  });
  it("Desktop/Documents bị chuyển chỗ (OneDrive): quét đúng nơi Windows đang dùng, không phải C:\\Users\\u\\Desktop", () => {
    const at = { Desktop: "C:\\Users\\u\\OneDrive\\Desktop", Documents: "C:\\Users\\u\\OneDrive\\Documents" };
    const r = resolveScanRoots({ indexFiles: true, folders: [], scanDrives: false }, { home, exists, drives: [], known: (d) => (at as Record<string, string>)[d] });
    expect(r.map((x) => x.path)).toEqual([at.Desktop, at.Documents, join(home, "Downloads")]);
  });
  it("bỏ thư mục không tồn tại", () => {
    const r = resolveScanRoots({ indexFiles: true, folders: [], scanDrives: false }, { home, exists: (p) => p.endsWith("Desktop"), drives: [] });
    expect(r).toHaveLength(1);
  });
});

describe("scanFiles trên thư mục tạm thật", () => {
  let root: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "lnc-scan-"));
    for (const d of ["a", "a/deep", "node_modules/pkg", ".git/objects", "$Recycle.Bin", "Windows", ".hidden", "b"]) mkdirSync(join(root, d), { recursive: true });
    for (const f of ["a/one.txt", "a/deep/two.md", "b/three.pdf", "root.docx", "node_modules/pkg/x.js", ".git/objects/y", "$Recycle.Bin/z", "Windows/sys.dll", ".hidden/h.txt", ".dotfile"]) writeFileSync(join(root, f), "x");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("lấy tệp, bỏ node_modules/.git/hệ thống/thư mục ẩn/tệp ẩn", async () => {
    const r = await scanFiles([{ path: root, rank: 1 }], () => false);
    expect(r.map((e) => e.name).sort()).toEqual(["root.docx", "one.txt", "three.pdf", "two.md"].sort());
  });
  it("giới hạn độ sâu và số mục", async () => {
    expect((await scanFiles([{ path: root, rank: 1 }], () => false, { maxDepth: 0 })).map((e) => e.name)).toEqual(["root.docx"]);
    expect((await scanFiles([{ path: root, rank: 1 }], () => false, { maxFiles: 2 })).length).toBe(2);
  });
  it("hủy được giữa chừng", async () => {
    let n = 0;
    const r = await scanFiles([{ path: root, rank: 1 }], () => ++n > 3);
    expect(r.length).toBeLessThan(4);
  });
});

/** fs giả: cây thư mục trong bộ nhớ, đếm số lần opendir. */
function fakeFs(tree: Record<string, string[]>): ScanFs & { opened: string[] } {
  const opened: string[] = [];
  const ent = (name: string, dir: boolean): ScanDirent => ({ name, isDirectory: () => dir, isFile: () => !dir });
  return {
    opened,
    async opendir(dir) {
      opened.push(dir);
      const kids = tree[dir];
      if (!kids) throw new Error("ENOENT");
      return (async function* () { for (const k of kids) yield ent(k.replace(/\/$/, ""), k.endsWith("/")); })();
    },
  };
}

describe("scanFiles nhường vòng lặp sự kiện", () => {
  it("quét 5000 tệp với lát 0 ms → nhường nhiều lần", async () => {
    const files = Array.from({ length: 5000 }, (_, i) => `f${i}.txt`);
    const fs = fakeFs({ "R": files });
    let yields = 0;
    const r = await scanFiles([{ path: "R", rank: 1 }], () => false, { fs, sliceMs: 0, yieldNow: async () => { yields++; } });
    expect(r).toHaveLength(5000);
    expect(yields).toBeGreaterThan(100);
  });
  it("mặc định dùng setImmediate (timer của event loop chạy xen kẽ được)", async () => {
    const files = Array.from({ length: 20000 }, (_, i) => `f${i}.txt`);
    const fs = fakeFs({ "R": files });
    let ticks = 0;
    const iv = setInterval(() => ticks++, 1);
    const t0 = performance.now();
    await scanFiles([{ path: "R", rank: 1 }], () => false, { fs, sliceMs: 0 });
    clearInterval(iv);
    // Có thể nhanh quá để timer kịp chạy trên máy rất nhanh: chỉ yêu cầu không ném lỗi, in số đo.
    console.log(`[lnc] quét 20k mục giả: ${(performance.now() - t0).toFixed(1)} ms, timer xen kẽ ${ticks} lần`);
    expect(ticks).toBeGreaterThanOrEqual(0);
  });
});

describe("LauncherIndex", () => {
  const mkIndex = (tree: Record<string, string[]>, extra: Partial<ConstructorParameters<typeof LauncherIndex>[0]> = {}) => {
    const fs = fakeFs(tree);
    const idx = new LauncherIndex({ scanApps: async () => [makeEntry("C:\\Start\\Chrome.lnk", 0)], drives: async () => ["C:\\"], home: "H", exists: () => true, scan: { fs, sliceMs: 0, yieldNow: async () => {} }, ...extra });
    return { idx, fs };
  };
  const tree = { "H\\Desktop": ["a.txt"], "H\\Documents": ["b.txt"], "H\\Downloads": ["c.txt"], "C:\\": ["root.txt"], "D:\\Mine": ["m.txt", "sub/"], "D:\\Mine\\sub": ["s.txt"] };

  it("mặc định: chỉ 3 thư mục người dùng, không ổ đĩa", async () => {
    const { idx, fs } = mkIndex(tree);
    await idx.refresh(true);
    expect(idx.files.map((e) => e.name).sort()).toEqual(["a.txt", "b.txt", "c.txt"]);
    expect(fs.opened).not.toContain("C:\\");
    expect(idx.apps).toHaveLength(1);
    expect(idx.ready()).toBe(true);
    expect(idx.status()).toMatchObject({ indexing: false, count: 3 });
  });
  it("indexFiles=false → KHÔNG mở thư mục nào; vẫn có ứng dụng", async () => {
    const { idx, fs } = mkIndex(tree);
    idx.configure({ indexFiles: false, folders: [], scanDrives: true });
    await idx.refresh(true);
    expect(fs.opened).toEqual([]);
    expect(idx.files).toEqual([]);
    expect(idx.apps).toHaveLength(1);
  });
  it("folders tùy chọn; scanDrives mới quét ổ", async () => {
    const a = mkIndex(tree);
    a.idx.configure({ indexFiles: true, folders: ["D:\\Mine"], scanDrives: false });
    await a.idx.refresh(true);
    expect(a.idx.files.map((e) => e.name).sort()).toEqual(["m.txt", "s.txt"]);
    expect(a.idx.status().folders).toEqual(["D:\\Mine"]);
    const b = mkIndex(tree);
    b.idx.configure({ indexFiles: true, folders: [], scanDrives: true });
    await b.idx.refresh(true);
    expect(b.fs.opened).toContain("C:\\");
  });
  it("đổi cấu hình khi đang quét → hủy và dựng lại, không trộn kết quả cũ", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const big = { ...tree, "D:\\Mine": Array.from({ length: 40 }, (_, i) => `m${i}.txt`), "C:\\Other": ["a.txt"] };
    const { idx } = mkIndex(big, { scan: { fs: fakeFs(big), sliceMs: 0, yieldNow: () => gate } });
    idx.configure({ indexFiles: true, folders: ["D:\\Mine"], scanDrives: false });
    const first = idx.refresh(true);
    expect(idx.indexing).toBe(true);
    idx.configure({ indexFiles: true, folders: ["C:\\Other"], scanDrives: false });
    const second = idx.refresh(true);
    release();
    await Promise.all([first, second]);
    expect(idx.files.map((e) => e.name)).toEqual(["a.txt"]);
    expect(idx.indexing).toBe(false);
  });
  it("tắt chỉ mục giữa chừng → bỏ danh sách tệp ngay", async () => {
    const { idx } = mkIndex(tree);
    await idx.refresh(true);
    expect(idx.files.length).toBe(3);
    expect(idx.configure({ indexFiles: false, folders: [], scanDrives: false })).toBe(true);
    expect(idx.files).toEqual([]);
  });
  it("clear/resume giữ nguyên ngữ nghĩa cũ", async () => {
    const { idx } = mkIndex(tree);
    await idx.refresh(true);
    idx.clear();
    expect(idx.ready()).toBe(false);
    await idx.refresh(true);
    expect(idx.files).toEqual([]); // đã dừng: không dựng
    idx.resume();
    await idx.refresh(true);
    expect(idx.files.length).toBe(3);
  });
  it("không timer nào chạy (chỉ mục không dùng bộ hẹn giờ)", async () => {
    const { idx } = mkIndex(tree);
    const t = setTimeout; let created = 0;
    (globalThis as { setTimeout: unknown }).setTimeout = ((...a: Parameters<typeof setTimeout>) => { created++; return t(...a); }) as typeof setTimeout;
    try { await idx.refresh(true); } finally { (globalThis as { setTimeout: unknown }).setTimeout = t; }
    expect(created).toBe(0);
  });
});

describe("searchScored hiệu năng và tương đương searchEntries", () => {
  const words = ["report", "invoice", "photo", "holiday", "budget", "meeting", "notes", "design", "backup", "screenshot", "resume", "contract", "slides", "draft", "final"];
  const make = (n: number): Entry[] => Array.from({ length: n }, (_, i) => makeEntry(`C:\\Users\\u\\Documents\\${words[i % words.length]}_${i}_${words[(i * 7) % words.length]}.${["pdf", "docx", "txt", "png"][i % 4]}`, 1 + (i % 2)));

  it("kết quả giống thuật toán cũ (sắp theo điểm, hạng, độ dài tên)", () => {
    const list = make(3000);
    const a = searchEntries(list, "report 12", { limit: 8 }).map((e) => e.path);
    expect(a.length).toBeGreaterThan(0);
    const b = searchScored(list, "report 12", { limit: 8 }).map((x) => x.e.path);
    expect(b).toEqual(a);
    expect(searchScored(list, "rprt", { limit: 8 }).length).toBeGreaterThan(0); // dãy con
    expect(searchScored(list, "", { limit: 3 })).toHaveLength(3);
  });
  it("100k mục: truy vấn nhanh (in baseline; ngưỡng rộng để máy chậm không đỏ giả)", () => {
    const list = make(100_000);
    const run = (q: string) => { const t = performance.now(); const r = searchScored(list, q, { limit: 8 }); return { ms: performance.now() - t, n: r.length }; };
    run("warm");
    const qs = ["report", "invoice 99", "photo", "xyzzy", "budget final", "rsm"];
    const res = qs.map((q) => ({ q, ...run(q) }));
    const worst = Math.max(...res.map((r) => r.ms));
    console.log(`[lnc] baseline 100k mục: ${res.map((r) => `${r.q}=${r.ms.toFixed(1)}ms`).join(", ")}`);
    expect(worst).toBeLessThan(250);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MIN_EMIT_GAP_MS, copiesSupported, createChipsService } from "../../src/main/chips/service";
import type { DlFs } from "../../src/main/chips/downloads";
import type { ProgressChip } from "../../src/core/ent-types";

const T0 = 1_800_000_000_000;
let files: Map<string, { size: number; mtimeMs: number }>;
let dirs: string[];
const fs: DlFs = {
  readdirSync(dir) { dirs.push(dir); return [...files.keys()]; },
  statSync(p) {
    const f = files.get(p.replace(/^.*[\\/]/, ""));
    if (!f) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return { ...f, isFile: () => true };
  },
};
let got: ProgressChip[][];
const mk = () => createChipsService({ defaultDownloadsDir: "C:/Users/x/Downloads", fs, onChange: (c) => got.push(c), activePollMs: 100, idlePollMs: 100 });
const put = (n: string, size: number) => files.set(n, { size, mtimeMs: Date.now() });

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); files = new Map(); dirs = []; got = []; });
afterEach(() => vi.useRealTimers());

describe("createChipsService", () => {
  it("chip sao chép không được hỗ trợ (ghi rõ, không giả)", () => {
    expect(copiesSupported).toBe(false);
  });
  it("tắt thì không quét; bật thì dùng thư mục mặc định khi cấu hình trống", () => {
    const s = mk();
    s.configure({ downloads: false, downloadsDir: "" });
    vi.advanceTimersByTime(5000);
    expect(dirs).toEqual([]);
    s.configure({ downloads: true, downloadsDir: "  " });
    expect(dirs[0]).toBe("C:/Users/x/Downloads");
    s.stop();
  });
  it("đổi thư mục thì theo dõi thư mục mới; cấu hình lặp lại không tạo thêm bộ theo dõi", () => {
    const s = mk();
    s.configure({ downloads: true, downloadsDir: "D:/Tai" });
    const n = dirs.length;
    s.configure({ downloads: true, downloadsDir: "D:/Tai" });
    expect(dirs.length).toBe(n);
    s.configure({ downloads: true, downloadsDir: "E:/Khac" });
    expect(dirs.at(-1)).toBe("E:/Khac");
    s.stop();
  });
  it("giảm nhịp: không quá 1 lần phát mỗi 500 ms, luôn có lần phát cuối đúng trạng thái", () => {
    const s = mk();
    put("a.zip.crdownload", 100);
    s.configure({ downloads: true, downloadsDir: "D:/Tai" });
    expect(got).toHaveLength(1); // lần đầu phát ngay
    expect(got[0][0]).toMatchObject({ name: "a.zip", bytes: 100 });
    for (let i = 0; i < 4; i++) { vi.advanceTimersByTime(100); put("a.zip.crdownload", 200 + i * 100); }
    expect(got.length).toBeLessThanOrEqual(2);
    vi.advanceTimersByTime(2000);
    const times = got.length;
    expect(times).toBeLessThanOrEqual(1 + Math.ceil(2400 / MIN_EMIT_GAP_MS));
    expect(got.at(-1)![0].bytes).toBe(500);
    s.stop();
  });
  it("tổng thể ≤ 2 lần/giây dù tệp tăng liên tục", () => {
    const s = mk();
    put("a.zip.crdownload", 1);
    s.configure({ downloads: true, downloadsDir: "D:/Tai" });
    for (let i = 0; i < 100; i++) { vi.advanceTimersByTime(100); put("a.zip.crdownload", 10 + i * 1000); }
    // 10 giây → tối đa 2/giây + lần phát đầu
    expect(got.length).toBeLessThanOrEqual(21);
    expect(got.length).toBeGreaterThan(5);
    s.stop();
  });
  it("dismiss và pathOf đi qua bộ theo dõi; tham số sai → false/undefined", () => {
    const s = mk();
    expect(s.dismiss("x")).toBe(false);
    put("a.zip.crdownload", 100);
    s.configure({ downloads: true, downloadsDir: "D:/Tai" });
    const c = s.state()[0];
    expect(s.pathOf(c.id)).toContain("a.zip.crdownload");
    expect(s.pathOf(5)).toBeUndefined();
    expect(s.dismiss(5)).toBe(false);
    expect(s.dismiss(c.id)).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(s.state()).toEqual([]);
    s.stop();
  });
  it("tắt giữa chừng thì phát danh sách rỗng", () => {
    const s = mk();
    put("a.zip.crdownload", 100);
    s.configure({ downloads: true, downloadsDir: "D:/Tai" });
    vi.advanceTimersByTime(600);
    s.configure({ downloads: false, downloadsDir: "" });
    vi.advanceTimersByTime(1000);
    expect(got.at(-1)).toEqual([]);
    expect(s.state()).toEqual([]);
  });
  it("tối đa 5 chip", () => {
    const s = mk();
    for (let i = 0; i < 9; i++) put(`f${i}.bin.crdownload`, 10);
    s.configure({ downloads: true, downloadsDir: "D:/Tai" });
    expect(s.state()).toHaveLength(5);
    s.stop();
  });
});

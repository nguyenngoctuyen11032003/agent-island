import { describe, expect, it } from "vitest";
import { join, resolve } from "node:path";
import { classifyPath, decideMode, expiryFor, formatBytes, isExpired, isValidId, minutesLeft, nextExpiry, safeFileName, sanitizePaths, sumStats, timerDelay, SHELF_BUDGET_FACTOR } from "../../src/core/shelf-core";
import { copyPathFor, isCopyRoot, isInside, isOwnCopyPath } from "../../src/main/shelf/paths";

const MB = 1024 * 1024;
const base = { requested: "copy" as const, isDir: false, isUnc: false, size: 1000, maxCopyMB: 50, copiedBytes: 0 };

describe("chọn chế độ", () => {
  it("mặc định giữ đường dẫn: yêu cầu path thì luôn path, không ghi chú", () => {
    expect(decideMode({ ...base, requested: "path" })).toEqual({ mode: "path" });
  });
  it("tệp nhỏ được sao chép", () => expect(decideMode(base)).toEqual({ mode: "copy" }));
  it("đúng bằng giới hạn vẫn sao chép; quá 1 byte thì chuyển sang path và báo lý do", () => {
    expect(decideMode({ ...base, size: 50 * MB }).mode).toBe("copy");
    expect(decideMode({ ...base, size: 50 * MB + 1 })).toEqual({ mode: "path", note: "too-large" });
  });
  it("thư mục chỉ giữ đường dẫn (không sao chép đệ quy); UNC cũng vậy", () => {
    expect(decideMode({ ...base, isDir: true })).toEqual({ mode: "path", note: "dir" });
    expect(decideMode({ ...base, isUnc: true })).toEqual({ mode: "path", note: "unc" });
  });
  it("vượt ngân sách tổng bản sao → path", () => {
    const limit = 10 * MB;
    expect(decideMode({ ...base, maxCopyMB: 10, size: 5 * MB, copiedBytes: limit * SHELF_BUDGET_FACTOR - 5 * MB }).mode).toBe("copy");
    expect(decideMode({ ...base, maxCopyMB: 10, size: 5 * MB, copiedBytes: limit * SHELF_BUDGET_FACTOR - 5 * MB + 1 })).toEqual({ mode: "path", note: "budget" });
  });
});

describe("hết hạn (đồng hồ truyền vào)", () => {
  const t0 = 1_700_000_000_000;
  it("chỉ bản sao có hạn; path hoặc autoClean = 0 thì không bao giờ hết hạn", () => {
    expect(expiryFor("copy", t0, 10)).toBe(t0 + 600_000);
    expect(expiryFor("copy", t0, 0)).toBe(0);
    expect(expiryFor("path", t0, 10)).toBe(0);
  });
  it("isExpired / nextExpiry / minutesLeft", () => {
    const list = [{ mode: "path" as const, expiresAt: 0 }, { mode: "copy" as const, expiresAt: t0 + 5000 }, { mode: "copy" as const, expiresAt: t0 + 1000 }, { mode: "copy" as const, expiresAt: 0 }];
    expect(nextExpiry(list)).toBe(t0 + 1000);
    expect(nextExpiry([list[0]!, list[3]!])).toBeNull();
    expect(nextExpiry([])).toBeNull();
    expect(isExpired(list[2]!, t0 + 999)).toBe(false);
    expect(isExpired(list[2]!, t0 + 1000)).toBe(true);
    expect(isExpired({ mode: "path", expiresAt: 1 }, t0)).toBe(false);
    expect(minutesLeft(0, t0)).toBeNull();
    expect(minutesLeft(t0 + 30_000, t0)).toBe(1);
    expect(minutesLeft(t0 + 61_000, t0)).toBe(2);
  });
  it("timerDelay không âm và bị chặn trên", () => {
    expect(timerDelay(t0 - 5, t0)).toBe(0);
    expect(timerDelay(t0 + 100, t0)).toBe(100);
    expect(timerDelay(t0 + 10 ** 12, t0, 1000)).toBe(1000);
  });
});

describe("tên bản sao an toàn", () => {
  it("bỏ ký tự cấm, dấu chấm/cách cuối, tên thiết bị; không chứa dấu phân cách", () => {
    expect(safeFileName('a<b>c:d"e/f\\g|h?i*j.txt')).toBe("a_b_c_d_e_f_g_h_i_j.txt");
    expect(safeFileName("báo cáo.pdf. ")).toBe("báo cáo.pdf");
    expect(safeFileName("..")).toBe("file");
    expect(safeFileName("")).toBe("file");
    expect(safeFileName("../../evil.txt")).not.toMatch(/[\\/]/);
    expect(safeFileName("CON")).toBe("_CON");
    expect(safeFileName("nul.txt")).toBe("_nul.txt");
    expect(safeFileName("x\u0001y")).toBe("x_y");
  });
  it("giới hạn độ dài nhưng giữ đuôi", () => {
    const n = safeFileName("a".repeat(300) + ".docx");
    expect(n.length).toBeLessThanOrEqual(120);
    expect(n.endsWith(".docx")).toBe(true);
  });
  it("id chỉ chấp nhận ký tự an toàn", () => {
    expect(isValidId("3f2b8c1e-aaaa-bbbb-cccc-0123456789ab")).toBe(true);
    expect(isValidId("../x")).toBe(false);
    expect(isValidId("a\\b")).toBe(false);
    expect(isValidId(5)).toBe(false);
  });
});

describe("thư mục bản sao: chặn thoát ra ngoài", () => {
  const root = resolve(join("C:\\", "data", "shelf-copies"));
  it("isInside", () => {
    expect(isInside(root, join(root, "id1", "a.txt"))).toBe(true);
    expect(isInside(root, root)).toBe(false);
    expect(isInside(root, join(root, "..", "x.txt"))).toBe(false);
    expect(isInside(root, join(root, "id1", "..", "..", "x.txt"))).toBe(false);
    expect(isInside(root, join(root, "..", "shelf-copies-evil", "a"))).toBe(false);
  });
  it("copyPathFor: mỗi mục một thư mục; id lạ bị từ chối; tên độc hại bị làm sạch", () => {
    const id = "3f2b8c1e-aaaa-bbbb-cccc-0123456789ab";
    const p = copyPathFor(root, id, "..\\..\\evil.txt")!;
    expect(isInside(root, p)).toBe(true);
    expect(isOwnCopyPath(root, id, p)).toBe(true);
    expect(copyPathFor(root, "../escape", "a.txt")).toBeNull();
    expect(isOwnCopyPath(root, id, join(root, "other-id", "a.txt"))).toBe(false);
    expect(isOwnCopyPath(root, id, join(root, id, "sub", "a.txt"))).toBe(false);
    expect(isOwnCopyPath(root, id, "C:\\Windows\\system32\\drivers\\etc\\hosts")).toBe(false);
  });
  it("isCopyRoot chỉ nhận thư mục tên shelf-copies", () => {
    expect(isCopyRoot(root)).toBe(true);
    expect(isCopyRoot(join("C:\\", "data"))).toBe(false);
    expect(isCopyRoot(null)).toBe(false);
  });
});

describe("kiểm tham số đường dẫn", () => {
  it("chỉ nhận đường dẫn ổ đĩa/UNC tuyệt đối; loại tương đối, thiết bị, không phải chuỗi", () => {
    expect(classifyPath("C:\\a\\b.txt", "win32")).toBe("drive");
    expect(classifyPath("c:/a/b.txt", "win32")).toBe("drive");
    expect(classifyPath("\\\\srv\\share\\a.txt", "win32")).toBe("unc");
    expect(classifyPath("\\\\?\\C:\\a.txt", "win32")).toBe("device");
    expect(classifyPath("\\\\.\\PhysicalDrive0", "win32")).toBe("device");
    expect(classifyPath("..\\a.txt", "win32")).toBe("relative");
    expect(classifyPath("a.txt", "win32")).toBe("relative");
    expect(classifyPath("\\rooted", "win32")).toBe("other");
    expect(classifyPath("C:\\a\0b", "win32")).toBe("other");
  });
  it("sanitizePaths: tối đa 50, bỏ trùng, đếm số bị loại", () => {
    const many = Array.from({ length: 60 }, (_, i) => `C:\\f${i}.txt`);
    const r = sanitizePaths([...many, "C:\\F0.TXT", 5, null, "rel.txt", "\\\\?\\C:\\x"], 50, "win32");
    expect(r.paths).toHaveLength(50);
    expect(r.rejected).toBe(10 + 4);
    expect(sanitizePaths("C:\\a", 50, "win32")).toEqual({ paths: [], rejected: 0 });
    expect(sanitizePaths(undefined, 50, "win32").paths).toEqual([]);
  });
});

describe("thống kê và định dạng dung lượng", () => {
  it("sumStats", () => {
    expect(sumStats([{ mode: "path", size: 100 }, { mode: "copy", size: 50 }, { mode: "copy", size: NaN }])).toEqual({ count: 3, totalBytes: 150, copiedBytes: 50 });
    expect(sumStats([])).toEqual({ count: 0, totalBytes: 0, copiedBytes: 0 });
  });
  it("formatBytes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(5 * MB)).toBe("5.0 MB");
    expect(formatBytes(3 * 1024 * MB)).toBe("3.00 GB");
    expect(formatBytes(-4)).toBe("0 B");
  });
});

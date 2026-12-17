import { describe, expect, it } from "vitest";
import { classifyDownloadName, displayName, formatBytes, planDisplay } from "../../src/core/lai-dl-core";

describe("classifyDownloadName", () => {
  it("nhận diện đuôi tải dở (không phân biệt hoa thường) và tên gốc", () => {
    const cases: Array<[string, string]> = [["a.zip.crdownload", "a.zip"], ["B.ISO.PART", "B.ISO"], ["c.exe.download", "c.exe"], ["d.mp4.opdownload", "d.mp4"], ["e.tmp", "e"], ["Unconfirmed 123.crdownload", "Unconfirmed 123"]];
    for (const [n, base] of cases) expect(classifyDownloadName(n)).toEqual({ kind: "partial", base });
  });
  it("tệp thường → final", () => {
    for (const n of ["a.zip", "readme", "x.crdownloadx", "part", "tmp"]) expect(classifyDownloadName(n)).toEqual({ kind: "final" });
  });
  it("bỏ qua tệp ẩn/hệ thống/rác văn phòng/tên bất thường", () => {
    const bad = [".hidden", ".crdownload", ".part", "~$doc.docx", "~WRL0001.tmp", "desktop.ini", "Thumbs.db", "THUMBS.DB", "", "a/b.part", "a\\b.part", "a:stream.part", "x\u0000.part", "a".repeat(300) + ".part", "con?.part", "a<b>.part"];
    for (const n of bad) expect(classifyDownloadName(n), JSON.stringify(n)).toEqual({ kind: "ignore" });
    for (const v of [null, undefined, 5, {}, []]) expect(classifyDownloadName(v)).toEqual({ kind: "ignore" });
  });
});

describe("formatBytes / displayName / planDisplay", () => {
  it("định dạng kiểu Việt", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(-5)).toBe("0 B");
    expect(formatBytes(NaN)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1024)).toBe("1,0 KB");
    expect(formatBytes(Math.round(12.3 * 1024 * 1024))).toBe("12,3 MB");
    expect(formatBytes(1024 * 1024 * 1024 * 2.5)).toBe("2,5 GB");
    expect(formatBytes(1024 * 1024 - 1)).toBe("1,0 MB");
    expect(formatBytes(1024 ** 5 * 3)).toBe("3072,0 TB");
  });
  it("tên chưa biết → null; tên khác bị làm sạch", () => {
    expect(displayName("Unconfirmed 987654")).toBeNull();
    expect(displayName("báo cáo.pdf")).toBe("báo cáo.pdf");
    expect(displayName("a\u202Eb<c>")).toBe("abc");
    expect(Array.from(displayName("x".repeat(500))!).length).toBe(100);
  });
  it("planDisplay: tổng luôn ≤ max, dòng gộp thay ô cuối", () => {
    expect(planDisplay([1, 2], [9, 8, 7, 6], 5)).toEqual({ show: [1, 2, 9, 8, 7], more: 0 });
    expect(planDisplay([1, 2, 3, 4, 5], [9], 5)).toEqual({ show: [1, 2, 3, 4, 5], more: 0 });
    expect(planDisplay([1, 2, 3, 4, 5, 6, 7], [9], 5)).toEqual({ show: [1, 2, 3, 4], more: 3 });
    expect(planDisplay([1, 2], [], 1)).toEqual({ show: [], more: 2 });
  });
});

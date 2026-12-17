import { describe, expect, it } from "vitest";
// @ts-expect-error — module .mjs không có file kiểu; vitest nạp trực tiếp.
import { budgetOnTimePct, frameStats, median, pct, refreshInterval } from "../../scripts/visual/frame-stats.mjs";
// @ts-expect-error — module .mjs không có file kiểu; vitest nạp trực tiếp.
import { imageId, storeFor } from "../../scripts/visual/rules.mjs";

/** Mốc khung hình đều nhau (ms), `n` khung, chu kỳ `T`. */
const steady = (n: number, T: number) => Array.from({ length: n }, (_, i) => i * T);

describe("thống kê khung hình", () => {
  it("median và percentile", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([])).toBe(0);
    expect(pct([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10);
    expect(pct([], 0.5)).toBe(0);
  });

  it("chu kỳ làm tươi = trung vị khoảng cách; thiếu dữ liệu thì 16,7", () => {
    expect(refreshInterval(steady(60, 8.33))).toBeCloseTo(8.33);
    expect(refreshInterval([0])).toBe(16.7);
    expect(refreshInterval([])).toBe(16.7);
  });

  it("chuỗi đều: 100% đúng hạn, không khung trễ hay rớt", () => {
    const s = frameStats(steady(101, 16.67), 16.67);
    expect(s.intervals).toBe(100);
    expect(s.onTimePct).toBe(100);
    expect(s.lateFrames).toBe(0);
    expect(s.droppedFrames).toBe(0);
    expect(s.longestFrameMs).toBeCloseTo(16.67);
  });

  it("một khung dài 50 ms ở 60 Hz tính là 1 khung trễ và rớt 2 khung", () => {
    const f = [...steady(50, 16.67)];
    const last = f[f.length - 1]!;
    f.push(last + 50, last + 50 + 16.67);
    const s = frameStats(f, 16.67);
    expect(s.lateFrames).toBe(1);
    expect(s.droppedFrames).toBe(2); // round(50/16.67) - 1
    expect(s.longestFrameMs).toBeCloseTo(50);
    expect(s.onTimePct).toBeCloseTo((100 * (s.intervals - 1)) / s.intervals);
  });

  it("khoảng cách đúng 1,5 chu kỳ còn được coi là đúng hạn (ngưỡng là > 1,5)", () => {
    const s = frameStats([0, 25, 50], 50 / 3); // dt = 25 = 1,5 x 16,667
    expect(s.lateFrames).toBe(0);
  });

  it("đoạn ghi rỗng hoặc một khung: không chia cho 0", () => {
    expect(frameStats([], 16.7).onTimePct).toBeNull();
    expect(frameStats([10], 16.7).longestFrameMs).toBe(0);
  });

  it("ngân sách: 99% ở 60 Hz, 95% từ 100 Hz trở lên", () => {
    expect(budgetOnTimePct(60)).toBe(99);
    expect(budgetOnTimePct(75)).toBe(99);
    expect(budgetOnTimePct(120)).toBe(95);
    expect(budgetOnTimePct(144)).toBe(95);
  });
});


describe("quy tắc chỗ giữ ảnh chuẩn (ngân sách repo < 5 MB)", () => {
  it("ảnh DPI 1 và island lõi ở DPI 2 nằm trong git", () => {
    for (const id of ["vi/pill-idle@1x", "vi/pill-busy@2x", "en/notice-perm@2x", "vi/expanded-home@2x", "vi/tab-01@1x", "en/settings-16@1x"]) expect(storeFor(id), id).toBe("git");
  });
  it("tab dock và trang Cài đặt ở DPI 2 chỉ giữ cục bộ", () => {
    for (const id of ["vi/tab-01@2x", "en/tab-12@2x", "vi/settings-01@2x", "en/settings-03-light@2x"]) expect(storeFor(id), id).toBe("local");
  });
  it("imageId ghép đúng khuôn", () => {
    expect(imageId("vi", "tab-03", 2)).toBe("vi/tab-03@2x");
  });
});

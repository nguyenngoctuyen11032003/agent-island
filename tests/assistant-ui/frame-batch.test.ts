import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFrameBatch } from "../../src/renderer/assistant/hooks";

/** Island ẩn khi trợ lý thao tác máy: Chromium không gọi requestAnimationFrame, câu trả lời vẫn phải tới để Live đọc và nghe tiếp. */
describe("gom sự kiện stream theo khung hình", () => {
  let frames: Array<() => void>;
  beforeEach(() => { vi.useFakeTimers(); frames = []; vi.stubGlobal("requestAnimationFrame", (f: () => void) => frames.push(f)); vi.stubGlobal("cancelAnimationFrame", () => { frames = []; }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it("cửa sổ ẩn (không có khung hình nào): vẫn giao đủ, đúng thứ tự, và lượt sau vẫn chạy", () => {
    const got: number[][] = [];
    const b = createFrameBatch<number>((a) => got.push(a), () => true);
    b.push(1); b.push(2); vi.advanceTimersByTime(20); b.push(3); vi.advanceTimersByTime(20);
    expect(got).toEqual([[1, 2], [3]]);
  });
  it("cửa sổ hiện: gom theo khung hình, hẹn giờ dự phòng không giao lần hai", () => {
    const got: number[][] = [];
    const b = createFrameBatch<number>((a) => got.push(a), () => false);
    b.push(1); b.push(2); frames[0]!(); vi.advanceTimersByTime(500);
    expect(got).toEqual([[1, 2]]);
  });
});

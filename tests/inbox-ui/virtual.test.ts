import { describe, expect, it } from "vitest";
import { fitHeight, scrollToReveal, visibleWindow } from "../../src/renderer/inbox/virtual";

describe("visibleWindow", () => {
  const base = { rowHeight: 50, viewportHeight: 300, overscan: 2 };
  it("đầu danh sách: dựng hàng đầu + overscan", () => {
    const w = visibleWindow({ ...base, scrollTop: 0, count: 10_000 });
    expect(w.start).toBe(0);
    expect(w.end).toBe(8);               // 6 hàng thấy + 2 overscan
    expect(w.offsetTop).toBe(0);
    expect(w.totalHeight).toBe(500_000);
  });
  it("giữa danh sách: số hàng dựng không phụ thuộc tổng số", () => {
    const w = visibleWindow({ ...base, scrollTop: 250_000, count: 10_000 });
    expect(w.start).toBe(4998);
    expect(w.end).toBe(5008);
    expect(w.offsetTop).toBe(4998 * 50);
    expect(w.end - w.start).toBeLessThanOrEqual(12);
  });
  it("cuối danh sách và scrollTop vượt quá: kẹp vào số hàng", () => {
    const w = visibleWindow({ ...base, scrollTop: 10_000_000, count: 20 });
    expect(w.end).toBe(20);
    expect(w.start).toBeGreaterThanOrEqual(0);
    expect(w.start).toBeLessThan(20);
  });
  it("danh sách rỗng / đầu vào hỏng không ném lỗi", () => {
    expect(visibleWindow({ ...base, scrollTop: 0, count: 0 })).toEqual({ start: 0, end: 0, offsetTop: 0, totalHeight: 0 });
    const w = visibleWindow({ rowHeight: 0, viewportHeight: Number.NaN, overscan: -1, scrollTop: -40, count: 5 });
    expect(w.start).toBe(0);
    expect(w.end).toBeGreaterThan(0);
    expect(w.end).toBeLessThanOrEqual(5);
  });
});

describe("scrollToReveal", () => {
  const p = { rowHeight: 50, viewportHeight: 200 };
  it("hàng đã thấy: không cuộn", () => expect(scrollToReveal({ ...p, scrollTop: 100, index: 3 })).toBe(100));
  it("hàng ở trên: cuộn lên vừa đủ", () => expect(scrollToReveal({ ...p, scrollTop: 300, index: 2 })).toBe(100));
  it("hàng ở dưới: cuộn xuống vừa đủ", () => expect(scrollToReveal({ ...p, scrollTop: 0, index: 10 })).toBe(350));
});

describe("fitHeight: danh sách vừa khít khung", () => {
  it("lấy đúng phần còn lại, để chân trang nằm trong khung", () => expect(fitHeight({ avail: 470, others: 190, rowHeight: 70 })).toBe(280));
  it("chật quá vẫn còn hai hàng; rộng quá thì dừng ở trần", () => {
    expect(fitHeight({ avail: 400, others: 380, rowHeight: 70 })).toBe(140);
    expect(fitHeight({ avail: 2000, others: 100, rowHeight: 70 })).toBe(460);
  });
  it("số đo hỏng (max-height: none) thì giữ chiều cao trong CSS", () => expect(fitHeight({ avail: NaN, others: 100, rowHeight: 70 })).toBeNull());
});

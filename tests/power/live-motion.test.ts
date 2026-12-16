import { describe, expect, it } from "vitest";
import { BURST_MS, hoverOpenDelay, livePlaying, MEDIA_HOVER_MS, nextFlip, PULSE_EVERY_MS, PULSE_MS, wheelTicks, wheelVolume, type MotionFacts } from "../../src/renderer/live-motion";

const f = (o: Partial<MotionFacts>): MotionFacts => ({ now: 0, triggeredAt: 0, hovered: false, saving: false, reduced: false, hidden: false, ...o });

describe("hoạt ảnh đang diễn ra chạy từng đợt", () => {
  it("chạy một đợt khi trạng thái vừa đổi rồi dừng", () => {
    expect(livePlaying(f({ now: 10 }))).toBe(true);
    expect(livePlaying(f({ now: BURST_MS - 1 }))).toBe(true);
    expect(livePlaying(f({ now: BURST_MS + 10 }))).toBe(false);
    expect(nextFlip(f({ now: 1000 }))).toBe(BURST_MS - 1000);
  });
  it("nhịp thở ngắn mỗi PULSE_EVERY_MS", () => {
    expect(livePlaying(f({ now: PULSE_EVERY_MS + 10 }))).toBe(true);
    expect(livePlaying(f({ now: PULSE_EVERY_MS + PULSE_MS + 10 }))).toBe(false);
    expect(nextFlip(f({ now: BURST_MS }))).toBe(PULSE_EVERY_MS - BURST_MS);
    expect(nextFlip(f({ now: PULSE_EVERY_MS + 100 }))).toBe(PULSE_MS - 100);
  });
  it("tỉ lệ thời gian có hoạt ảnh lúc ổn định dưới 10 %", () => {
    let on = 0;
    for (let t = BURST_MS; t < BURST_MS + PULSE_EVERY_MS * 10; t += 50) if (livePlaying(f({ now: t }))) on++;
    expect(on / (PULSE_EVERY_MS * 10 / 50)).toBeLessThan(0.1);
  });
  it("rê chuột: chạy liên tục", () => {
    expect(livePlaying(f({ now: 99_999, hovered: true }))).toBe(true);
    expect(nextFlip(f({ now: 99_999, hovered: true }))).toBe(Infinity);
  });
  it("tiết kiệm pin, giảm chuyển động, cửa sổ ẩn: không bao giờ chạy", () => {
    for (const k of ["saving", "reduced", "hidden"] as const) {
      expect(livePlaying(f({ now: 1, hovered: true, [k]: true }))).toBe(false);
      expect(nextFlip(f({ now: 1, [k]: true }))).toBe(Infinity);
    }
  });
});

describe("cuộn chuột chỉnh âm lượng", () => {
  it("mỗi nấc 4 %, kẹp 0–100", () => {
    expect(wheelVolume(50, 1)).toBe(54);
    expect(wheelVolume(50, -2)).toBe(42);
    expect(wheelVolume(98, 3)).toBe(100);
    expect(wheelVolume(2, -3)).toBe(0);
    expect(wheelVolume(Number.NaN, 1)).toBe(4);
    expect(wheelVolume(50, Number.POSITIVE_INFINITY)).toBe(50);
  });
  it("cuộn lên = to hơn; bàn di chuột cộng dồn delta nhỏ", () => {
    expect(wheelTicks(0, -100)).toEqual({ ticks: 1, rest: 0 });
    expect(wheelTicks(0, 200)).toEqual({ ticks: -2, rest: 0 });
    const a = wheelTicks(0, -40);
    expect(a.ticks).toBe(0);
    const b = wheelTicks(a.rest, -70);
    expect(b.ticks).toBe(1);
    expect(b.rest).toBeCloseTo(10);
    expect(wheelTicks(0, -3, 1).ticks).toBe(0);
    expect(wheelTicks(0, -4, 1).ticks).toBe(1);
  });
});

describe("rê chuột vào viên thuốc có nút nhạc", () => {
  it("không có nhạc: giữ độ trễ cũ", () => {
    expect(hoverOpenDelay(120, { mediaPill: false, holdUntil: 0, now: 1000 })).toBe(120);
    expect(hoverOpenDelay(400, { mediaPill: false, holdUntil: 0, now: 1000 })).toBe(400);
  });
  it("có nhạc: đợi lâu hơn; đang giữ thì không bung", () => {
    expect(hoverOpenDelay(120, { mediaPill: true, holdUntil: 0, now: 1000 })).toBe(MEDIA_HOVER_MS);
    expect(hoverOpenDelay(120, { mediaPill: true, holdUntil: 3000, now: 1000 })).toBe(2000);
    expect(hoverOpenDelay(120, { mediaPill: true, holdUntil: Infinity, now: 1000 })).toBe(Infinity);
  });
});

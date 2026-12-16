import { describe, expect, it } from "vitest";
import { FIRST_TURN_MAX_MS, PreRoll, prerollMs } from "../src/core/preroll";

const chunk = (n: number, v: number) => new Float32Array(n).fill(v);
const total = (cs: Float32Array[]) => cs.reduce((a, c) => a + c.length, 0);

describe("PreRoll: giữ vài giây âm thanh gần nhất", () => {
  it("lấy đúng phần đuôi theo ms, cắt giữa khối nếu cần", () => {
    const r = new PreRoll(1000, 2000); // 1 kHz cho dễ tính: 1 mẫu = 1 ms
    r.push(chunk(300, 1)); r.push(chunk(300, 2)); r.push(chunk(300, 3));
    const t = r.take(450);
    expect(total(t)).toBe(450);
    expect(t[0]![0]).toBe(2); // 150 mẫu cuối của khối 2 …
    expect(t.at(-1)![0]).toBe(3); // … rồi trọn khối 3
  });
  it("xin nhiều hơn đang có → trả hết; 0 → rỗng", () => {
    const r = new PreRoll(1000, 2000);
    r.push(chunk(100, 1));
    expect(total(r.take(5000))).toBe(100);
    expect(r.take(0)).toEqual([]);
  });
  it("bỏ phần cũ vượt quá sức chứa", () => {
    const r = new PreRoll(1000, 500);
    for (let i = 0; i < 10; i++) r.push(chunk(100, i));
    const t = r.take(10_000);
    expect(total(t)).toBeLessThanOrEqual(600); // ≤ sức chứa + 1 khối
    expect(t.at(-1)![0]).toBe(9);
  });
  it("trả bản sao: sửa kết quả không làm hỏng bộ đệm", () => {
    const r = new PreRoll(1000, 2000);
    r.push(chunk(10, 1));
    r.take(10)[0]![0] = 42;
    expect(r.take(10)[0]![0]).toBe(1);
  });
});

describe("prerollMs: lấy lại bao nhiêu âm thanh trước lúc bắt đầu nghe", () => {
  it("lượt thường: phần im kể từ khi trợ lý thôi nói (không lẫn tiếng trợ lý), tối đa 600 ms", () => {
    expect(prerollMs(10_000, 9_800, null)).toBe(200);
    expect(prerollMs(10_000, 5_000, null)).toBe(600);
    expect(prerollMs(10_000, 10_500, null)).toBe(0);
  });
  it("vừa nói chen: lùi về trước lúc phát hiện (bộ phát hiện cần ~320 ms tiếng nói), tối đa 2 s", () => {
    expect(prerollMs(10_000, 9_900, 9_600)).toBe(1400);
    expect(prerollMs(10_000, 9_900, 9_200)).toBe(1800);
    expect(prerollMs(10_000, 9_900, 8_000)).toBe(2000);
  });
  it("lần chen đã cũ (> 3 s) → coi như lượt thường", () => {
    expect(prerollMs(10_000, 9_800, 6_000)).toBe(200);
  });
  it("lượt đầu ngay khi vừa mở mic: lấy hết từ lúc mở (trợ lý chưa nói gì), không bị giới hạn 600 ms", () => {
    // Máy bận: từ lúc mic mở tới lúc bắt đầu nghe mất 1,5 s → vẫn lấy lại đủ 1,5 s, không mất đầu câu.
    expect(prerollMs(10_000, 0, null, 8_500)).toBe(1500);
    expect(prerollMs(10_000, 0, null, 9_900)).toBe(100);
  });
  it("lượt đầu: không lùi quá lúc trợ lý thôi nói (nếu trợ lý đã nói sau khi mở mic)", () => {
    expect(prerollMs(10_000, 9_000, null, 7_000)).toBe(1000);
  });
  it("lượt đầu: tối đa bằng bộ đệm của phiên mic", () => {
    expect(prerollMs(20_000, 0, null, 5_000)).toBe(FIRST_TURN_MAX_MS);
  });
  it("lượt đầu mà vừa nói chen thì theo luật nói chen", () => {
    expect(prerollMs(10_000, 9_900, 9_600, 5_000)).toBe(1400);
  });
});

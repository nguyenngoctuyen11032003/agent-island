import { describe, expect, it } from "vitest";
import { ClaudeTokenAggregator, claudeLineTokens, codexLineDelta, dayStartAt, DAY_MS, HOUR_MS, KEEP_MS, localDayStart, TokenBuckets } from "../../src/core/quota-local";
import { CANARY, claudeLine, claudeUserLine, codexChatLine, codexLine } from "./fixtures";

const T0 = Date.UTC(2026, 11, 18, 12, 0, 0); // 2026-12-18 12:00 UTC

describe("claudeLineTokens", () => {
  it("cộng input + output + tạo cache; đọc cache tách riêng; lấy thời gian và id thông điệp", () => {
    const h = claudeLineTokens(claudeLine({ at: T0, id: "msg_abc123", input: 100, output: 50, create: 1000, read: 20000 }))!;
    expect(h).toEqual({ at: T0, fresh: 1150, cacheRead: 20000, key: "msg_abc123" });
  });
  it("KHÔNG bị nội dung đánh lừa: chuỗi giống usage trong nội dung hội thoại không được tính, không có dấu vết nội dung trong kết quả", () => {
    const h = claudeLineTokens(claudeLine({ at: T0, input: 1, output: 2 }))!;
    expect(h.fresh).toBe(3);
    expect(JSON.stringify(h)).not.toContain(CANARY);
  });
  it("bỏ dòng người dùng (kể cả toolUseResult có usage), dòng không có usage, dòng rỗng/hỏng", () => {
    expect(claudeLineTokens(claudeUserLine(T0))).toBeNull();
    expect(claudeLineTokens('{"type":"assistant","timestamp":"2026-12-18T12:00:00Z"}')).toBeNull();
    expect(claudeLineTokens("")).toBeNull();
    expect(claudeLineTokens('{"type":"assistant","message":{"usage":{"input_tokens":5')).toBeNull(); // cắt dở
    expect(claudeLineTokens(claudeLine({ at: T0, input: 0, output: 0 }))).toBeNull();
  });
  it("dòng thiếu/sai thời gian bị bỏ (không đoán giờ)", () => {
    expect(claudeLineTokens(claudeLine({ at: "hôm qua" }))).toBeNull();
  });
  it("khóa input_tokens khớp nguyên tên (không nhầm cache_*_input_tokens)", () => {
    const l = '{"type":"assistant","message":{"id":"msg_x1x1","usage":{"cache_creation_input_tokens":7,"cache_read_input_tokens":9,"input_tokens":1,"output_tokens":2}},"timestamp":"2026-12-18T12:00:00.000Z"}';
    expect(claudeLineTokens(l)).toMatchObject({ fresh: 10, cacheRead: 9 });
  });
  it("dòng khổng lồ bị bỏ qua mà không tốn thời gian", () => {
    const big = claudeLine({ at: T0, content: "x".repeat(9 * 1024 * 1024) });
    expect(claudeLineTokens(big)).toBeNull();
  });
});

describe("ClaudeTokenAggregator (khử trùng lặp)", () => {
  it("cùng id thông điệp ghi nhiều dòng: chỉ cộng một lần", () => {
    const a = new ClaudeTokenAggregator();
    for (let i = 0; i < 3; i++) a.addLine(claudeLine({ at: T0, id: "msg_dup111", input: 10, output: 5 }), T0 + 1000);
    expect(a.buckets.summary(T0 + 1000, T0 - HOUR_MS).d7).toBe(15);
  });
  it("số token tăng dần giữa các dòng của cùng thông điệp: chỉ cộng phần tăng", () => {
    const a = new ClaudeTokenAggregator();
    a.addLine(claudeLine({ at: T0, id: "msg_grow11", input: 10, output: 1 }), T0);
    a.addLine(claudeLine({ at: T0, id: "msg_grow11", input: 10, output: 40 }), T0);
    expect(a.buckets.summary(T0, T0 - HOUR_MS).d7).toBe(50);
  });
  it("thông điệp khác nhau cộng dồn", () => {
    const a = new ClaudeTokenAggregator();
    a.addLine(claudeLine({ at: T0, id: "msg_aaaa11", input: 1, output: 1 }), T0);
    a.addLine(claudeLine({ at: T0, id: "msg_bbbb22", input: 2, output: 2 }), T0);
    expect(a.buckets.summary(T0, T0 - HOUR_MS).h5).toBe(6);
  });
  it("giới hạn bộ nhớ khóa", () => {
    const a = new ClaudeTokenAggregator(3);
    for (let i = 0; i < 10; i++) a.addLine(claudeLine({ at: T0, id: `msg_k${String(i).padStart(6, "0")}`, input: 1, output: 0 }), T0);
    expect(a.buckets.summary(T0, T0 - HOUR_MS).d7).toBe(10);
  });
});

describe("TokenBuckets: hôm nay / 5 giờ / 7 ngày", () => {
  it("cửa sổ 5 giờ và 7 ngày trượt theo giờ hiện tại", () => {
    const b = new TokenBuckets();
    const now = T0;
    b.add(now - 6 * HOUR_MS, 100, 0, now); // ngoài 5 giờ
    b.add(now - 4 * HOUR_MS, 10, 0, now);
    b.add(now - 6 * DAY_MS, 1000, 5, now);
    b.add(now - 7.5 * DAY_MS, 5000, 0, now); // ngoài 7 ngày
    const s = b.summary(now, dayStartAt(now, 0));
    expect(s.h5).toBe(10);
    expect(s.d7).toBe(10 + 100 + 1000);
    expect(s.cacheRead7d).toBe(5);
  });

  it("MÚI GIỜ: cùng một dữ liệu, ngày địa phương khác nhau cho 'hôm nay' khác nhau", () => {
    const b = new TokenBuckets();
    const now = Date.UTC(2026, 11, 18, 20, 0, 0); // 20:00 UTC
    const ev = Date.UTC(2026, 11, 18, 18, 0, 0); // 18:00 UTC
    b.add(ev, 100, 0, now);
    // UTC+7: bây giờ 03:00 ngày 19, sự kiện lúc 01:00 ngày 19 → HÔM NAY
    expect(b.summary(now, dayStartAt(now, 7 * 60)).today).toBe(100);
    // UTC-8: bây giờ 12:00 ngày 18, sự kiện lúc 10:00 ngày 18 → HÔM NAY
    expect(b.summary(now, dayStartAt(now, -8 * 60)).today).toBe(100);
    // UTC+7 nhưng sự kiện lúc 16:00 UTC (23:00 ngày 18 giờ địa phương) → hôm qua
    const b2 = new TokenBuckets();
    b2.add(Date.UTC(2026, 11, 18, 16, 0, 0), 100, 0, now);
    expect(b2.summary(now, dayStartAt(now, 7 * 60)).today).toBe(0);
    expect(b2.summary(now, dayStartAt(now, 7 * 60)).h5).toBe(100);
  });

  it("QUA NỬA ĐÊM: 'hôm nay' tự về 0 mà không cần quét lại; cửa sổ 5 giờ vẫn gồm cả hai phía nửa đêm", () => {
    const off = 7 * 60; // UTC+7
    const midnight = dayStartAt(Date.UTC(2026, 11, 18, 18, 0, 0), off); // 00:00 ngày 19 (giờ +7)
    const b = new TokenBuckets();
    const before = midnight - 2 * 60_000; // 23:58
    const after = midnight + 2 * 60_000; // 00:02
    const now1 = midnight - 60_000; // 23:59
    b.add(before, 10, 0, now1);
    expect(b.summary(now1, dayStartAt(now1, off)).today).toBe(10);
    const now2 = midnight + 10 * 60_000; // 00:10
    b.add(after, 5, 0, now2);
    const s = b.summary(now2, dayStartAt(now2, off));
    expect(s.today).toBe(5);
    expect(s.h5).toBe(15);
    expect(s.d7).toBe(15);
  });

  it("bản ghi ở tương lai (đồng hồ lệch) và quá cũ bị bỏ; ô quá 8 ngày được dọn", () => {
    const b = new TokenBuckets();
    expect(b.add(T0 + 2 * HOUR_MS, 1, 0, T0)).toBe(false);
    expect(b.add(T0 - KEEP_MS - HOUR_MS, 1, 0, T0)).toBe(false);
    b.add(T0 - KEEP_MS + HOUR_MS, 1, 0, T0);
    expect(b.size).toBe(1);
    b.prune(T0 + 2 * HOUR_MS);
    expect(b.size).toBe(0);
  });

  it("localDayStart cho đúng 0 giờ địa phương (không lệch quá 1 ngày, không âm)", () => {
    const s = localDayStart(T0);
    expect(T0 - s).toBeGreaterThanOrEqual(0);
    expect(T0 - s).toBeLessThan(DAY_MS + HOUR_MS);
    expect(new Date(s).getHours()).toBe(0);
  });
});

describe("codexLineDelta", () => {
  it("chỉ cộng phần tăng của total_token_usage; bản ghi phát lại cùng số không cộng", () => {
    const p = { total: 0 };
    expect(codexLineDelta(codexLine({ at: T0, total: 1000 }), p)).toEqual({ at: T0, tokens: 1000 });
    expect(codexLineDelta(codexLine({ at: T0 + 1000, total: 1000 }), p)).toBeNull();
    expect(codexLineDelta(codexLine({ at: T0 + 2000, total: 1800 }), p)).toEqual({ at: T0 + 2000, tokens: 800 });
  });
  it("tổng lùi (tệp được ghi lại) thì đặt mốc mới, không cộng số âm/trùng", () => {
    const p = { total: 5000 };
    expect(codexLineDelta(codexLine({ at: T0, total: 100 }), p)).toBeNull();
    expect(p.total).toBe(100);
    expect(codexLineDelta(codexLine({ at: T0 + 1, total: 160 }), p)).toEqual({ at: T0 + 1, tokens: 60 });
  });
  it("bỏ dòng hội thoại, dòng hỏng, bản ghi không có info", () => {
    const p = { total: 0 };
    expect(codexLineDelta(codexChatLine(T0), p)).toBeNull();
    expect(codexLineDelta('{"timestamp":"2026-12-18T12:00:00Z","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{}}}', p)).toBeNull();
    expect(codexLineDelta('{"type":"event_msg","payload":{"type":"token_count","info":{"total_token', p)).toBeNull();
  });
});

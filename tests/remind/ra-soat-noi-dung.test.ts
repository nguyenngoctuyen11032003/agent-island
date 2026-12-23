import { describe, expect, it } from "vitest";
import { parseReminder } from "../../src/core/rmd-parse";
import { parseEventDraft } from "../../src/core/lnc-parse";

// Rà soát 2026-12-23: chữ có dấu trùng từ đệm khi bỏ dấu bị cắt mất ("đóng tiền nhà" → "đóng tiền"); khoảng giờ "9h-10h30" lọt vào tiêu đề.
const now = new Date(2026, 11, 23, 14, 30).getTime();
const text = (s: string) => { const r = parseReminder(s, { now }); return r.ok ? r.text : r.code; };

describe("nội dung lời nhắc giữ đủ chữ", () => {
  it.each([
    ["ngày 5/1 đóng tiền nhà", "đóng tiền nhà"],
    ["ngày kia 10h khám răng", "khám răng"],
    ["12h trưa mai ăn", "ăn"],
    ["nhắc tôi gọi Hà lúc 17h", "gọi Hà"],
    ["17h về nhà", "về nhà"],
    ["17h dong tien nha", "dong tien nha"],
    ["17h mua tủ", "mua tủ"],
    ["nhắc tôi về cuộc họp lúc 17h nhé", "cuộc họp"],
    ["nhắc tôi là 17h họp nha, có bánh nhé", "họp nha, có bánh"],
    ["nhắc tôi lúc 17h để tưới cây nhé", "tưới cây"],
    ["remind me at 5pm to call an agent", "call an agent"],
  ])("%s", (s, want) => { expect(text(s)).toBe(want); });
});

describe("sự kiện có khoảng giờ", () => {
  const e = (s: string) => { const d = parseEventDraft(s, new Date(now)); return [d.title, d.date, d.time, d.durationMin]; };
  it("lấy giờ kết thúc làm thời lượng, không để lại trong tiêu đề", () => {
    expect(e("họp 9h-10h30 mai")).toEqual(["họp", "2026-12-24", "09:00", 90]);
    expect(e("họp nhóm từ 14h đến 15h thứ 6")).toEqual(["họp nhóm", "2026-12-25", "14:00", 60]);
    expect(e("review 3pm - 4:30pm tomorrow")).toEqual(["review", "2026-12-24", "15:00", 90]);
    expect(e("trực 22h-1h mai")).toEqual(["trực", "2026-12-24", "22:00", 180]);
    expect(e("họp 2h chiều - 4h mai")).toEqual(["họp", "2026-12-24", "14:00", 120]);
  });
  it("không có khoảng giờ thì như cũ", () => {
    expect(e("họp 9h - phòng 2 mai")).toEqual(["họp - phòng 2", "2026-12-24", "09:00", 30]);
  });
});

// Hồi quy cho các câu "c …" từng ra sai ngày, giờ hoặc tiêu đề một cách im lặng.
import { describe, expect, it } from "vitest";
import { parseEventDraft } from "../../src/core/lnc-event";

const NOW = new Date(2026, 11, 23, 10, 0); // thứ Tư 23/12/2026 10:00
const p = (q: string, lang: "vi" | "en" = "vi") => { const r = parseEventDraft(q, NOW, { lang }); return `${r.date} ${r.time} ${r.durationMin} | ${r.title}`; };

describe("'mai' thường sát giờ là ngày mai", () => {
  it.each([
    ["đón bà mai 15h", "2026-12-24 15:00 30 | đón bà"],
    ["hẹn em mai 15h", "2026-12-24 15:00 30 | hẹn em"],
    ["gặp bạn mai lúc 15h", "2026-12-24 15:00 30 | gặp bạn"],
    ["trả tiền cho em mai 15h", "2026-12-24 15:00 30 | trả tiền cho em"],
    ["họp với chị Mai 15h", "2026-12-23 15:00 30 | họp với chị Mai"],
  ])("%s", (q, want) => expect(p(q)).toBe(want));
});

describe("ngày dạng số", () => {
  it.each([
    ["họp ngày 25-2 lúc 9h", "2027-02-25 09:00 30 | họp"],
    ["họp ngày 25.2 lúc 9h", "2027-02-25 09:00 30 | họp"],
    ["họp ngày 25-12 lúc 9h", "2026-12-25 09:00 30 | họp"],
    ["họp 28-12 16:00", "2026-12-28 16:00 30 | họp"],
    ["họp 28.12 16:00", "2026-12-28 16:00 30 | họp"],
    ["họp 2026-12-28 16:00", "2026-12-28 16:00 30 | họp"],
    ["họp T6 14h", "2026-12-25 14:00 30 | họp"],
    ["họp 14h t2", "2026-12-28 14:00 30 | họp"],
  ])("%s", (q, want) => expect(p(q)).toBe(want));
  it.each([
    ["xem bản 2.1 9h mai", "2026-12-24 09:00 30 | xem bản 2.1"],
    ["đọc chương 1-2 9h mai", "2026-12-24 09:00 30 | đọc chương 1-2"],
    ["ra sân bay T2 9h mai", "2026-12-24 09:00 30 | ra sân bay T2"],
    ["đọc mục 3-4", "  30 | đọc mục 3-4"],
  ])("số không phải ngày: %s", (q, want) => expect(p(q)).toBe(want));
});

describe("thứ tuần này đã qua", () => {
  it("đẩy sang tuần kế", () => expect(p("họp thứ hai tuần này 9h")).toBe("2026-12-28 09:00 30 | họp"));
});

describe("mốc tương đối", () => {
  it.each([
    ["họp nửa tiếng nữa", "2026-12-23 10:30 30 | họp"],
    ["họp sau nửa tiếng", "2026-12-23 10:30 30 | họp"],
    ["họp 3 ngày nữa lúc 9h", "2026-12-26 09:00 30 | họp"],
    ["họp sau 2 tuần 9h", "2027-01-06 09:00 30 | họp"],
  ])("%s", (q, want) => expect(p(q)).toBe(want));
});

describe("khoảng giờ bằng chữ", () => {
  it("từ 2 đến 4 giờ chiều", () => expect(p("họp từ 2 đến 4 giờ chiều mai")).toBe("2026-12-24 14:00 120 | họp"));
});

describe("chữ chỉ buổi thuộc tên việc", () => {
  it.each(["nghỉ trưa", "ngủ trưa", "trà chiều", "phim đêm", "trực đêm"])("%s", (t) => expect(parseEventDraft(`${t} 12h mai`, NOW).title).toBe(t));
});

describe("buổi chỉ áp cho giờ sát nó", () => {
  it("giờ đầu không ăn theo buổi của giờ sau", () => expect(p("báo cáo 9h, 3h chiều mai").slice(0, 16)).toBe("2026-12-24 09:00"));
});

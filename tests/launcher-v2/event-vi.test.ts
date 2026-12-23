// Launcher "c ": cách nói giờ/ngày thường gặp trong tiếng Việt. Trước đây các câu này ra SAI giờ hoặc SAI ngày một cách im lặng.
import { describe, expect, it } from "vitest";
import { parseEventDraft } from "../../src/core/lnc-parse";

const NOW = new Date(2026, 11, 23, 10, 0); // thứ Tư 23/12/2026 10:00
const p = (q: string, now = NOW, lang: "vi" | "en" = "vi") => { const r = parseEventDraft(q, now, { lang }); return `${r.date} ${r.time} ${r.durationMin} | ${r.title}`; };

describe("thứ trong tuần", () => {
  it.each([
    ["họp 9h thứ tư", "2026-12-30 09:00 30 | họp"], // chữ "ư" cuối từng làm \b trượt: "thứ tư" không bao giờ được nhận
    ["thứ tư họp nhóm 14h", "2026-12-30 14:00 30 | họp nhóm"],
    ["họp 9h thứ sáu tuần sau", "2027-01-01 09:00 30 | họp"],
    ["họp 9h thứ hai tuần sau", "2026-12-28 09:00 30 | họp"],
    ["họp 9h thứ sáu tuần này", "2026-12-25 09:00 30 | họp"],
    ["họp 7h tối thứ 4 tuần này", "2026-12-23 19:00 30 | họp"],
    ["tuần sau thứ năm họp 9h", "2026-12-31 09:00 30 | họp"],
    ["họp 9h tuần sau", "2026-12-30 09:00 30 | họp"],
    ["call bob next monday 9am", "2026-12-28 09:00 30 | call bob"],
  ])("%s", (q, want) => expect(p(q)).toBe(want));
  it("chữ thường trùng viết tắt tiếng Anh không bị coi là thứ", () => {
    expect(p("dat mon an 9h")).toBe("2026-12-24 09:00 30 | dat mon an");
    expect(p("lunch fri 1pm", NOW, "en")).toBe("2026-12-25 13:00 30 | lunch");
  });
});

describe("buổi đứng trước giờ, trước ngày", () => {
  it.each([
    ["chiều mai 3h họp", "2026-12-24 15:00 30 | họp"],
    ["sáng mai 9h họp nhóm", "2026-12-24 09:00 30 | họp nhóm"],
    ["tối thứ 7 8h xem phim", "2026-12-26 20:00 30 | xem phim"],
    ["chiều nay 3h họp", "2026-12-23 15:00 30 | họp"],
    ["gọi mẹ 8 giờ tối nay", "2026-12-23 20:00 30 | gọi mẹ"],
    ["họp buổi chiều 3h ngày 25/12", "2026-12-25 15:00 30 | họp"],
    ["họp 3:30 chiều mai", "2026-12-24 15:30 30 | họp"],
    ["chieu mai 3h hop", "2026-12-24 15:00 30 | hop"],
    ["dinner tonight 7:30", "2026-12-23 19:30 30 | dinner"],
    ["call mom tomorrow morning 9am", "2026-12-24 09:00 30 | call mom"],
  ])("%s", (q, want) => expect(p(q)).toBe(want));
  it("bữa ăn giữ nguyên trong tiêu đề nhưng vẫn cho biết buổi", () => {
    expect(p("ăn tối 7h")).toBe("2026-12-23 19:00 30 | ăn tối");
    expect(p("ăn tối 7h tối")).toBe("2026-12-23 19:00 30 | ăn tối");
    expect(p("ăn trưa 1h mai")).toBe("2026-12-24 13:00 30 | ăn trưa");
    expect(p("ăn sáng 7h mai")).toBe("2026-12-24 07:00 30 | ăn sáng");
  });
  it("không có giờ: giữ chữ chỉ buổi (không được làm mất thông tin)", () => expect(p("đi chơi tối mai")).toBe("2026-12-24  30 | đi chơi tối"));
  it("'tôi', 'tới', 'sang' không phải buổi", () => {
    expect(p("gặp tôi 8h")).toBe("2026-12-24 08:00 30 | gặp tôi");
    expect(p("8h sang nhà Lan mai")).toBe("2026-12-24 08:00 30 | sang nhà Lan");
  });
  it("12 giờ tối/đêm là nửa đêm, tức đầu ngày hôm sau", () => {
    expect(p("gọi điện 12h đêm nay")).toBe("2026-12-24 00:00 30 | gọi điện");
    expect(p("gọi điện 12h tối nay")).toBe("2026-12-24 00:00 30 | gọi điện");
    expect(p("họp 12h chiều")).toBe("2026-12-23 12:00 30 | họp");
  });
});

describe("rưỡi, kém, giờ … phút", () => {
  it.each([
    ["họp 3h rưỡi chiều", "2026-12-23 15:30 30 | họp"],
    ["họp 3 rưỡi chiều mai", "2026-12-24 15:30 30 | họp"],
    ["đón con 5 giờ kém 15 chiều", "2026-12-23 16:45 30 | đón con"],
    ["họp 15 giờ 30 phút mai", "2026-12-24 15:30 30 | họp"],
    ["họp 3 giờ 30 phút chiều mai", "2026-12-24 15:30 30 | họp"],
  ])("%s", (q, want) => expect(p(q)).toBe(want));
});

describe("ngày viết bằng chữ", () => {
  it.each([
    ["họp ngày 25 tháng 12 9h", "2026-12-25 09:00 30 | họp"],
    ["họp 25 tháng 12 năm 2027 9h", "2027-12-25 09:00 30 | họp"],
    ["họp lúc 10h ngày 5", "2027-01-05 10:00 30 | họp"],
    ["họp 10h ngày 5 tháng sau", "2027-01-05 10:00 30 | họp"],
    ["họp 25/12/27 9h", "2027-12-25 09:00 30 | họp"],
    ["họp mốt 9h", "2026-12-25 09:00 30 | họp"],
    ["ngày mốt 9h họp", "2026-12-25 09:00 30 | họp"],
    ["ngày kia 9h họp", "2026-12-25 09:00 30 | họp"],
  ])("%s", (q, want) => expect(p(q)).toBe(want));
  it("tiếng Anh: tháng viết chữ", () => {
    expect(p("dentist Dec 25 9am", NOW, "en")).toBe("2026-12-25 09:00 30 | dentist");
    expect(p("dentist 5 January 9am", NOW, "en")).toBe("2027-01-05 09:00 30 | dentist");
  });
  it("ngày không có thật thì không gán bừa", () => expect(p("họp ngày 31 tháng 2")).toBe("  30 | họp ngày 31 tháng 2"));
});

describe("thời lượng", () => {
  it.each([
    ["họp trong 2 giờ 9h sáng mai", "2026-12-24 09:00 120 | họp"], // từng ra 02:00 sáng
    ["họp 1 tiếng 9h mai", "2026-12-24 09:00 60 | họp"],
    ["họp 9h mai 1 tiếng rưỡi", "2026-12-24 09:00 90 | họp"],
    ["họp 9h mai nửa tiếng", "2026-12-24 09:00 30 | họp"],
    ["họp 9h mai trong 1 giờ 30 phút", "2026-12-24 09:00 90 | họp"],
    ["meeting tomorrow at 3pm 2 hours", "2026-12-24 15:00 120 | meeting"],
  ])("%s", (q, want) => expect(p(q)).toBe(want));
  it.each([
    ["họp 2h-4h chiều", "2026-12-23 14:00 120 | họp"], // từng ra 02:00 dài 14 tiếng
    ["họp 9-10h mai", "2026-12-24 09:00 60 | họp"],
    ["chiều mai 2h-4h họp", "2026-12-24 14:00 120 | họp"],
    ["họp 10h sáng đến 2h chiều", "2026-12-23 10:00 240 | họp"],
    ["họp từ 9h đến 10h30 mai", "2026-12-24 09:00 90 | họp"],
    ["họp 22h-1h", "2026-12-23 22:00 180 | họp"],
    ["họp 9h30-11h sáng mai tại phòng 5", "2026-12-24 09:30 90 | họp tại phòng 5"],
  ])("khoảng giờ: %s", (q, want) => expect(p(q)).toBe(want));
});

describe("mốc tương đối và giờ đã qua", () => {
  it("'sau 30 phút', '2 tiếng nữa' tính từ bây giờ", () => {
    expect(p("họp sau 30 phút")).toBe("2026-12-23 10:30 30 | họp");
    expect(p("2 tiếng nữa họp")).toBe("2026-12-23 12:00 30 | họp");
    expect(p("họp trong 2 giờ nữa")).toBe("2026-12-23 12:00 30 | họp"); // "trong" từng ở lại trong tên việc
    expect(p("15p nữa gọi điện")).toBe("2026-12-23 10:15 30 | gọi điện");
    expect(p("call bob in 45 minutes", NOW, "en")).toBe("2026-12-23 10:45 30 | call bob");
  });
  it("không nêu ngày mà giờ đã qua thì là ngày mai; nêu rõ 'hôm nay' thì giữ hôm nay", () => {
    const evening = new Date(2026, 11, 23, 19, 0);
    expect(p("họp 9h", evening)).toBe("2026-12-24 09:00 30 | họp");
    expect(p("họp 20h", evening)).toBe("2026-12-23 20:00 30 | họp");
    expect(p("họp 9h hôm nay", evening)).toBe("2026-12-23 09:00 30 | họp");
  });
});

describe("dấu câu và chữ sát giờ", () => {
  it.each([
    ["họp nhóm lúc 9h30, mai", "2026-12-24 09:30 30 | họp nhóm"],
    ["mai họp lúc 9h30.", "2026-12-24 09:30 30 | họp"],
    ["9h30: họp nhóm mai", "2026-12-24 09:30 30 | họp nhóm"],
    ["họp 9h 25/12", "2026-12-25 09:00 30 | họp"], // "25" của ngày không phải số phút
    ["họp giao ban 8 giờ kém 10 sáng mai", "2026-12-24 07:50 30 | họp giao ban"],
    ["gọi bạn 9h mai", "2026-12-24 09:00 30 | gọi bạn"],
  ])("%s", (q, want) => expect(p(q)).toBe(want));
});

describe("tiêu đề giữ nguyên chữ của người dùng", () => {
  it.each([
    ["tập từ vựng 9h mai", "tập từ vựng"],
    ["kỷ niệm ngày cưới 20/10", "kỷ niệm ngày cưới"],
    ["họp nhóm, 9h mai", "họp nhóm"],
    ["review PR 12 lúc 9h mai", "review PR 12"],
    ["họp với chị Mai 9h", "họp với chị Mai"],
    ["work on slides 9am tomorrow", "work on slides"],
  ])("%s → %s", (q, title) => expect(parseEventDraft(q, NOW, { lang: "vi" }).title).toBe(title));
  it("chữ gõ dạng tổ hợp (NFD) cũng hiểu", () => expect(p("họp 9h thứ tư".normalize("NFD"))).toBe("2026-12-30 09:00 30 | họp"));
});

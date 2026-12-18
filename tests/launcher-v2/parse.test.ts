import { describe, expect, it } from "vitest";
import { parseEventDraft, parseMailDraft, parseQuery } from "../../src/core/lnc-parse";

describe("parseQuery: tiền tố", () => {
  it("> lệnh, = tính toán", () => {
    expect(parseQuery(">settings")).toMatchObject({ mode: "command", text: "settings", prefix: ">" });
    expect(parseQuery("  > mở cài đặt ")).toMatchObject({ mode: "command", text: "mở cài đặt" });
    expect(parseQuery("=2+2")).toMatchObject({ mode: "calc", text: "2+2", prefix: "=" });
    expect(parseQuery("= 10 km to mi")).toMatchObject({ mode: "calc", text: "10 km to mi" });
  });
  it.each([["t mua sữa", "task"], ["n ý tưởng mới", "note"], ["m an@x.com họp", "mail"], ["c họp nhóm 3pm", "event"]])("%s → %s", (q, mode) => {
    expect(parseQuery(q).mode).toBe(mode);
    expect(parseQuery(q).text).toBe(q.slice(2));
  });
  it("không nhầm với từ khóa tìm kiếm thường", () => {
    for (const q of ["tm", "note", "notes", "task", "mail", "calc", "calendar", "t", "c", "n", "m", "tmux", "cmd", "node", "chrome", "T shirt", "c:\\users", "t-shirt", "t\u00e9"]) {
      expect(parseQuery(q).mode, q).toBe("search");
    }
  });
  it("chữ cái + khoảng trắng nhưng chưa có thân → vẫn vào chế độ, thân rỗng", () => {
    expect(parseQuery("t ")).toMatchObject({ mode: "task", text: "" });
    expect(parseQuery("c   ")).toMatchObject({ mode: "event", text: "" });
  });
  it("tìm kiếm giữ nguyên câu (đã cắt hai đầu)", () => {
    expect(parseQuery("  chrome ")).toMatchObject({ mode: "search", text: "chrome", prefix: "" });
  });
});

describe("parseMailDraft", () => {
  it("dạng ngăn bằng |", () => expect(parseMailDraft("an@x.com | Họp thứ hai | Mai 9h nhé | ok")).toEqual({ to: "an@x.com", subject: "Họp thứ hai", body: "Mai 9h nhé | ok" }));
  it("email + nội dung", () => expect(parseMailDraft("an@x.com mai họp nhé")).toEqual({ to: "an@x.com", subject: "", body: "mai họp nhé" }));
  it("chỉ nội dung", () => expect(parseMailDraft("họp nhóm lúc 9h")).toEqual({ to: "", subject: "", body: "họp nhóm lúc 9h" }));
});

describe("parseEventDraft", () => {
  const now = new Date(2026, 4, 12, 10, 0); // Thứ Ba 12/05/2026 10:00
  it("giờ + ngày mai + thời lượng", () => {
    expect(parseEventDraft("họp nhóm 3pm ngày mai 45 phút", now)).toEqual({ title: "họp nhóm", date: "2026-05-13", time: "15:00", durationMin: 45 });
  });
  it("15h30 và thứ sáu", () => expect(parseEventDraft("khám răng 15h30 thứ sáu", now)).toMatchObject({ title: "khám răng", date: "2026-05-15", time: "15:30" }));
  it("không ngày: có giờ thì là hôm nay", () => expect(parseEventDraft("demo 14:00", now)).toMatchObject({ date: "2026-05-12", time: "14:00" }));
  it("dd/mm đã qua → năm sau", () => expect(parseEventDraft("sinh nhật 1/3", now).date).toBe("2027-03-01"));
  it("'1h' là giờ bắt đầu; thời lượng giờ cần 'for'", () => {
    expect(parseEventDraft("họp 1h", now)).toMatchObject({ time: "01:00", durationMin: 30 });
    expect(parseEventDraft("workshop 9am tomorrow for 2 hours", now)).toMatchObject({ title: "workshop", time: "09:00", durationMin: 120, date: "2026-05-13" });
  });
  it("12am/12pm", () => {
    expect(parseEventDraft("a 12am", now).time).toBe("00:00");
    expect(parseEventDraft("a 12pm", now).time).toBe("12:00");
  });
  it("giờ theo buổi trong ngày (sáng/trưa/chiều/tối/đêm) không rơi vào tiêu đề", () => {
    const r = parseEventDraft("họp nhóm 3 giờ chiều mai", now);
    expect(r.time).toBe("15:00"); expect(r.title).toBe("họp nhóm"); expect(r.date).toBe("2026-05-13");
    expect(parseEventDraft("ăn tối 7h tối", now).time).toBe("19:00");
    expect(parseEventDraft("họp 9 giờ sáng", now).time).toBe("09:00");
    expect(parseEventDraft("nghỉ 1 giờ trưa", now).time).toBe("13:00");
    expect(parseEventDraft("nghỉ 12 giờ trưa", now).time).toBe("12:00");
    expect(parseEventDraft("xem phim 11h đêm", now).time).toBe("23:00");
    expect(parseEventDraft("họp 9h30 sáng", now).time).toBe("09:30");
  });
  it("chỉ tiêu đề", () => expect(parseEventDraft("review hợp đồng", now)).toEqual({ title: "review hợp đồng", date: "", time: "", durationMin: 30 }));
});

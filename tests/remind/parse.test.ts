import { describe, expect, it } from "vitest";
import { fixedZone, parseReminder, type ParseOk, type ParseResult } from "../../src/core/rmd-parse";

// Múi giờ cố định UTC+7 và "bây giờ" cố định: Thứ năm 17/12/2026 10:00 giờ địa phương.
const Z = fixedZone(420);
const at = (y: number, mo: number, d: number, h: number, mi = 0) => Z.make(y, mo, d, h, mi);
const NOW = at(2026, 12, 17, 10, 0);
const p = (s: string, now = NOW): ParseResult => parseReminder(s, { now, zone: Z });
const ok = (s: string, now = NOW): ParseOk => {
  const r = p(s, now);
  if (!r.ok) throw new Error(`"${s}" → ${r.code}`);
  return r;
};
const when = (r: ParseOk): number => { if (r.trigger.kind !== "time") throw new Error("không phải time"); return r.trigger.at; };

describe("phân tích thời gian tuyệt đối (vi)", () => {
  it("nhắc tôi 3 giờ chiều + nội dung", () => {
    const r = ok("nhắc tôi 3 giờ chiều gọi khách");
    expect(when(r)).toBe(at(2026, 12, 17, 15));
    expect(r.text).toBe("gọi khách");
    expect(r.confidence).toBe("high");
    expect(r.notes).toEqual([]);
    expect(r.repeat).toBe("once");
  });
  it("15:30 (24 giờ, không mơ hồ)", () => {
    const r = ok("15:30 họp với team");
    expect(when(r)).toBe(at(2026, 12, 17, 15, 30));
    expect(r.text).toBe("họp với team");
    expect(r.confidence).toBe("high");
  });
  it("9h sáng mai", () => {
    const r = ok("9h sáng mai");
    expect(when(r)).toBe(at(2026, 12, 18, 9));
    expect(r.confidence).toBe("high");
  });
  it("ngày mai 8 giờ: đoán sáng, hạ độ tin cậy và có ghi chú", () => {
    const r = ok("ngày mai 8 giờ nộp báo cáo");
    expect(when(r)).toBe(at(2026, 12, 18, 8));
    expect(r.text).toBe("nộp báo cáo");
    expect(r.confidence).toBe("medium");
    expect(r.needsConfirm).toBe(true);
    expect(r.note?.code).toBe("ampm-guess");
  });
  it("ngày mai 3 giờ → chiều (1–6 là chiều)", () => {
    expect(when(ok("ngày mai 3 giờ"))).toBe(at(2026, 12, 18, 15));
  });
  it("tối nay 9 giờ và 8 giờ tối", () => {
    expect(when(ok("tối nay 9 giờ"))).toBe(at(2026, 12, 17, 21));
    expect(when(ok("8 giờ tối đi chạy"))).toBe(at(2026, 12, 17, 20));
  });
  it("12 giờ trưa, 3 giờ rưỡi chiều, 3 giờ kém 15 chiều, 8h30", () => {
    expect(when(ok("12 giờ trưa"))).toBe(at(2026, 12, 17, 12));
    expect(when(ok("3 giờ rưỡi chiều"))).toBe(at(2026, 12, 17, 15, 30));
    expect(when(ok("3 giờ kém 15 chiều"))).toBe(at(2026, 12, 17, 14, 45));
    expect(when(ok("8h30 tối"))).toBe(at(2026, 12, 17, 20, 30));
    expect(when(ok("3 giờ 15 phút chiều"))).toBe(at(2026, 12, 17, 15, 15));
  });
  it("không dấu vẫn hiểu và giữ nguyên chữ người dùng gõ", () => {
    const r = ok("nhac toi 3 gio chieu hop");
    expect(when(r)).toBe(at(2026, 12, 17, 15));
    expect(r.text).toBe("hop");
  });
  it("sáng mai / chiều nay không nói giờ: dùng giờ mặc định và nói rõ", () => {
    const r = ok("sáng mai uống thuốc");
    expect(when(r)).toBe(at(2026, 12, 18, 8));
    expect(r.note?.code).toBe("default-time");
    expect(r.confidence).toBe("medium");
    expect(r.text).toBe("uống thuốc");
  });
  it("ngày mai (không giờ) → 09:00 mặc định", () => {
    const r = ok("nhắc tôi ngày mai nộp thuế");
    expect(when(r)).toBe(at(2026, 12, 18, 9));
    expect(r.note?.code).toBe("default-time");
  });
  it("tên riêng 'Mai' viết hoa không bị hiểu là ngày mai", () => {
    const r = ok("nhắc tôi 4:30 chiều gọi Mai");
    expect(when(r)).toBe(at(2026, 12, 17, 16, 30));
    expect(r.text).toBe("gọi Mai");
  });
  it("'tôi' không bị hiểu là buổi tối", () => {
    const r = ok("nhắc 10:30 trả lời tôi");
    expect(when(r)).toBe(at(2026, 12, 17, 10, 30));
    expect(r.text).toBe("trả lời tôi");
  });
});

describe("giờ đã qua → hôm sau, mơ hồ → gần nhất", () => {
  it("9h sáng nay khi đã 10:00 → 9:00 ngày mai, có ghi chú past-rolled", () => {
    const r = ok("nhắc tôi 9h sáng");
    expect(when(r)).toBe(at(2026, 12, 18, 9));
    expect(r.notes.map((n) => n.code)).toContain("past-rolled");
    expect(r.confidence).toBe("medium");
  });
  it("7h không nói sáng/chiều lúc 10:00 → 19:00 hôm nay (gần nhất)", () => {
    const r = ok("nhắc tôi 7h họp");
    expect(when(r)).toBe(at(2026, 12, 17, 19));
    expect(r.note?.code).toBe("ampm-guess");
  });
  it("11h lúc 10:00 → 11:00 hôm nay", () => {
    expect(when(ok("11h gọi điện"))).toBe(at(2026, 12, 17, 11));
  });
  it("9h không nói sáng/chiều lúc 10:00 → 21:00 hôm nay", () => {
    expect(when(ok("9h gọi điện"))).toBe(at(2026, 12, 17, 21));
  });
  it("khuya: 7h lúc 23:30 → 7:00 sáng mai (kèm ghi chú nói rõ)", () => {
    const r = ok("7h dậy", at(2026, 12, 17, 23, 30));
    expect(when(r)).toBe(at(2026, 12, 18, 7));
    expect(r.notes.map((n) => n.code)).toEqual(expect.arrayContaining(["ampm-guess", "past-rolled"]));
  });
});

describe("khoảng thời gian tương đối", () => {
  it("sau 20 phút / sau 2 tiếng", () => {
    expect(when(ok("sau 20 phút"))).toBe(NOW + 20 * 60_000);
    const r = ok("nhắc tôi sau 2 tiếng uống thuốc");
    expect(when(r)).toBe(NOW + 2 * 3_600_000);
    expect(r.text).toBe("uống thuốc");
    expect(r.confidence).toBe("high");
  });
  it("sau nửa tiếng, 20 phút nữa, sau 1 tiếng rưỡi, sau 1 tiếng 30 phút", () => {
    expect(when(ok("sau nửa tiếng"))).toBe(NOW + 30 * 60_000);
    expect(when(ok("20 phút nữa tắt bếp"))).toBe(NOW + 20 * 60_000);
    expect(when(ok("sau 1 tiếng rưỡi"))).toBe(NOW + 90 * 60_000);
    expect(when(ok("sau 1 tiếng 30 phút"))).toBe(NOW + 90 * 60_000);
  });
  it("sau 3 ngày, sau 2 tuần", () => {
    expect(when(ok("sau 3 ngày"))).toBe(NOW + 3 * 86_400_000);
    expect(when(ok("sau 2 tuần"))).toBe(NOW + 14 * 86_400_000);
  });
  it("sau 2 giờ chiều là giờ tuyệt đối, không phải 2 tiếng nữa", () => {
    expect(when(ok("sau 2 giờ chiều"))).toBe(at(2026, 12, 17, 14));
  });
});

describe("thứ trong tuần, ngày cụ thể", () => {
  it("thứ hai tuần sau 10h", () => {
    const r = ok("thứ hai tuần sau 10h");
    expect(when(r)).toBe(at(2026, 12, 21, 10));
  });
  it("thứ sáu 14:00 / chủ nhật 9h sáng / thứ 4 8h sáng", () => {
    expect(when(ok("thứ sáu 14:00"))).toBe(at(2026, 12, 18, 14));
    expect(when(ok("chủ nhật 9h sáng"))).toBe(at(2026, 12, 20, 9));
    expect(when(ok("thứ 4 8h sáng"))).toBe(at(2026, 12, 23, 8));
  });
  it("thứ năm (hôm nay, giờ đã qua) → tuần sau", () => {
    const r = ok("thứ năm 9h sáng");
    expect(when(r)).toBe(at(2026, 12, 24, 9));
    expect(r.notes.map((n) => n.code)).toContain("past-rolled");
  });
  it("ngày 25/12 8h sáng; ngày 25 tháng 12 lúc 14:00", () => {
    expect(when(ok("ngày 25/12 8h sáng"))).toBe(at(2026, 12, 25, 8));
    expect(when(ok("ngày 25 tháng 12 lúc 14:00"))).toBe(at(2026, 12, 25, 14));
  });
  it("ngày đã qua trong năm → năm sau, độ tin cậy thấp", () => {
    const r = ok("ngày 10/12 9h sáng");
    expect(when(r)).toBe(at(2027, 12, 10, 9));
    expect(r.confidence).toBe("low");
    expect(r.note?.code).toBe("date-rolled");
  });
  it("ngày 31/2 không hợp lệ", () => {
    const r = p("ngày 31/2 9h sáng");
    expect(r.ok).toBe(false);
  });
});

describe("lặp", () => {
  it("mỗi ngày 7h → lặp hàng ngày, 7:00 sáng mai", () => {
    const r = ok("mỗi ngày 7h uống nước");
    expect(r.repeat).toBe("daily");
    expect(when(r)).toBe(at(2026, 12, 18, 7));
    expect(r.text).toBe("uống nước");
  });
  it("các ngày trong tuần 8h30", () => {
    const r = ok("các ngày trong tuần 8h30 họp nhanh");
    expect(r.repeat).toBe("weekdays");
    expect(when(r)).toBe(at(2026, 12, 18, 8, 30));
    expect(r.text).toBe("họp nhanh");
  });
  it("weekdays: tối thứ sáu → lần đầu rơi vào thứ hai", () => {
    const fri = at(2026, 12, 18, 20, 0);
    const r = ok("mỗi ngày làm việc 8h30", fri);
    expect(r.repeat).toBe("weekdays");
    expect(when(r)).toBe(at(2026, 12, 21, 8, 30));
  });
  it("mỗi sáng → lặp hàng ngày giờ mặc định", () => {
    const r = ok("mỗi sáng tập thể dục");
    expect(r.repeat).toBe("daily");
    expect(when(r)).toBe(at(2026, 12, 18, 8));
  });
  it("mỗi thứ hai (hàng tuần) chưa hỗ trợ lặp: nhắc một lần và nói rõ", () => {
    const r = ok("mỗi thứ hai 9h sáng họp tuần");
    expect(r.repeat).toBe("once");
    expect(when(r)).toBe(at(2026, 12, 21, 9));
    expect(r.notes.map((n) => n.code)).toContain("weekly-once");
  });
  it("mỗi 2 giờ → một lần sau 2 giờ, có ghi chú", () => {
    const r = ok("mỗi 2 giờ uống nước");
    expect(when(r)).toBe(NOW + 2 * 3_600_000);
    expect(r.notes.map((n) => n.code)).toContain("interval-once");
  });
});

describe("tiếng Anh", () => {
  it("remind me at 5pm", () => {
    const r = ok("remind me at 5pm");
    expect(when(r)).toBe(at(2026, 12, 17, 17));
    expect(r.confidence).toBe("high");
    expect(r.text).toBe("Reminder");
    expect(r.lang).toBe("en");
  });
  it("in 2 hours / in an hour / in half an hour / in 45 minutes", () => {
    expect(when(ok("in 2 hours"))).toBe(NOW + 2 * 3_600_000);
    expect(when(ok("remind me in an hour to stretch"))).toBe(NOW + 3_600_000);
    expect(when(ok("in half an hour"))).toBe(NOW + 30 * 60_000);
    expect(when(ok("remind me in 45 minutes"))).toBe(NOW + 45 * 60_000);
    expect(when(ok("in 1 hour 30 minutes"))).toBe(NOW + 90 * 60_000);
    expect(when(ok("20 minutes from now"))).toBe(NOW + 20 * 60_000);
  });
  it("tomorrow 9am + nội dung", () => {
    const r = ok("remind me tomorrow 9am to call mom");
    expect(when(r)).toBe(at(2026, 12, 18, 9));
    expect(r.text).toBe("call mom");
    expect(r.confidence).toBe("high");
  });
  it("every weekday 8:30 / every day at 7am", () => {
    const r = ok("every weekday 8:30 standup");
    expect(r.repeat).toBe("weekdays");
    expect(when(r)).toBe(at(2026, 12, 18, 8, 30));
    expect(r.text).toBe("standup");
    const d = ok("remind me every day at 7am");
    expect(d.repeat).toBe("daily");
    expect(when(d)).toBe(at(2026, 12, 18, 7));
    expect(d.confidence).toBe("high");
  });
  it("next monday 9am, on friday at 14:00, tonight at 9", () => {
    expect(when(ok("next monday 9am"))).toBe(at(2026, 12, 21, 9));
    expect(when(ok("on friday at 14:00 send invoice"))).toBe(at(2026, 12, 18, 14));
    expect(when(ok("tonight at 9"))).toBe(at(2026, 12, 17, 21));
  });
  it("dec 25 8am, 25 december 8am, noon, midnight", () => {
    expect(when(ok("dec 25 8am"))).toBe(at(2026, 12, 25, 8));
    expect(when(ok("remind me on 25 december 8am"))).toBe(at(2026, 12, 25, 8));
    expect(when(ok("at noon"))).toBe(at(2026, 12, 17, 12));
    expect(when(ok("at midnight"))).toBe(at(2026, 12, 18, 0));
  });
  it("12am và 12pm", () => {
    expect(when(ok("tomorrow 12am"))).toBe(at(2026, 12, 18, 0));
    expect(when(ok("12pm"))).toBe(at(2026, 12, 17, 12));
  });
  it("5 without am/pm at 10:00 → 17:00, có ghi chú", () => {
    const r = ok("remind me at 5 to leave");
    expect(when(r)).toBe(at(2026, 12, 17, 17));
    expect(r.note?.code).toBe("ampm-guess");
    expect(r.text).toBe("leave");
  });
});

describe("nhắc khi mở ứng dụng", () => {
  const app = (s: string) => { const r = ok(s); if (r.trigger.kind !== "app") throw new Error("không phải app"); return r; };
  it("nhắc khi tôi mở VS Code", () => {
    const r = app("nhắc khi tôi mở VS Code");
    expect(r.trigger).toEqual({ kind: "app", app: "code.exe" });
    expect(r.confidence).toBe("high");
    expect(r.repeat).toBe("once");
  });
  it("remind me when I open Chrome", () => {
    expect(app("remind me when I open Chrome").trigger).toEqual({ kind: "app", app: "chrome.exe" });
  });
  it("giữ nội dung nhắc dù đứng trước hay sau", () => {
    const a = app("nhắc tôi gửi báo cáo khi tôi mở Excel");
    expect(a.trigger).toEqual({ kind: "app", app: "excel.exe" });
    expect(a.text).toBe("gửi báo cáo");
    const b = app("remind me to send the report when I open Outlook");
    expect(b.trigger).toEqual({ kind: "app", app: "outlook.exe" });
    expect(b.text).toBe("send the report");
    const c = app("khi tôi mở Zoom thì nhắc tắt mic");
    expect(c.trigger).toEqual({ kind: "app", app: "zoom.exe" });
  });
  it("bảng bí danh", () => {
    const table: Array<[string, string]> = [
      ["nhắc khi tôi mở Edge", "msedge.exe"], ["nhắc khi tôi mở Word", "winword.exe"], ["nhắc khi tôi mở PowerPoint", "powerpnt.exe"],
      ["nhắc khi tôi mở Teams", "ms-teams.exe"], ["nhắc khi tôi mở Slack", "slack.exe"], ["nhắc khi tôi mở Discord", "discord.exe"],
      ["nhắc khi tôi mở Photoshop", "photoshop.exe"], ["nhắc khi tôi mở Premiere Pro", "adobe premiere pro.exe"], ["nhắc khi tôi mở Notion", "notion.exe"],
      ["nhắc khi tôi mở Spotify", "spotify.exe"], ["nhắc khi tôi mở Terminal", "windowsterminal.exe"], ["remind me when I launch Visual Studio Code", "code.exe"],
      ["nhắc khi tôi mở ứng dụng Chrome", "chrome.exe"], ["whenever I start Zoom", "zoom.exe"],
    ];
    for (const [s, exe] of table) expect(app(s).trigger, s).toEqual({ kind: "app", app: exe });
  });
  it("tên tiến trình gõ tay *.exe", () => {
    expect(app("nhắc khi tôi mở notepad.exe").trigger).toEqual({ kind: "app", app: "notepad.exe" });
    expect(app("remind me when I open MyTool.exe").trigger).toEqual({ kind: "app", app: "mytool.exe" });
  });
  it("tên lạ một từ → đoán, độ tin cậy thấp, cần xác nhận", () => {
    const r = app("nhắc khi tôi mở foobar");
    expect(r.trigger).toEqual({ kind: "app", app: "foobar.exe" });
    expect(r.confidence).toBe("low");
    expect(r.needsConfirm).toBe(true);
    expect(r.note?.code).toBe("app-guess");
  });
  it("cụm lạ nhiều từ → lỗi rõ ràng", () => {
    const r = p("nhắc khi tôi mở thi nhắc nhở");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("unknown-app");
  });
  it("có cả giờ và ứng dụng: giữ ứng dụng, nói rõ đã bỏ giờ", () => {
    const r = app("nhắc tôi 9h khi tôi mở Outlook");
    expect(r.notes.map((n) => n.code)).toContain("time-ignored");
    expect(r.confidence).toBe("low");
  });
});

describe("từ chối vị trí", () => {
  const loc = [
    "nhắc tôi khi tôi đến công ty",
    "nhắc khi tôi về nhà mua sữa",
    "nhắc tôi khi tôi tới văn phòng",
    "nhắc tôi khi tôi ra khỏi nhà",
    "nhắc tôi khi tôi ở siêu thị",
    "nhắc theo vị trí của tôi",
    "remind me when I get home",
    "remind me when I arrive at the office",
    "remind me when I leave work",
    "remind me when I'm at the gym",
    "remind me when I reach the airport",
    "remind me near the supermarket",
    "remind me by location",
    "nhắc tôi 8h khi tôi đến công ty",
  ];
  for (const s of loc) {
    it(`từ chối: ${s}`, () => {
      const r = p(s);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.code).toBe("location");
        expect(r.message.vi).toMatch(/không nhắc theo vị trí/);
        expect(r.message.en).toMatch(/does not use location/);
      }
    });
  }
  it("không từ chối nhầm câu bình thường nhắc tới nơi chốn trong nội dung", () => {
    const r = ok("nhắc tôi 5 giờ chiều ra siêu thị mua sữa");
    expect(r.text).toBe("ra siêu thị mua sữa");
  });
});

describe("đầu vào xấu", () => {
  it("rỗng, toàn khoảng trắng, không phải chuỗi", () => {
    for (const x of ["", "   ", "\n\t", null, undefined, 42, {}]) {
      const r = parseReminder(x, { now: NOW, zone: Z });
      expect(r.ok).toBe(false);
    }
  });
  it("không có giờ/ứng dụng → no-trigger kèm ví dụ", () => {
    const r = p("nhắc tôi mua sữa");
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.code).toBe("no-trigger"); expect(r.message.vi).toMatch(/Ví dụ/); }
  });
  it("giờ không hợp lệ", () => {
    for (const s of ["25:00", "13pm", "0am", "12:75", "99h"]) {
      const r = p(s);
      expect(r.ok, s).toBe(false);
    }
  });
  it("quá dài", () => {
    const r = p("a".repeat(501));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("too-long");
  });
  it("khoảng quá xa bị từ chối", () => {
    expect(p("sau 99999 ngày").ok).toBe(false);
  });
  it("nội dung nhắc bị cắt tối đa 200 ký tự", () => {
    const r = ok(`3 giờ chiều ${"abc ".repeat(100)}`);
    expect(r.text.length).toBeLessThanOrEqual(200);
  });
});

describe("kiểm chứng thuộc tính (fuzz)", () => {
  // Bộ sinh giả ngẫu nhiên có hạt giống để lỗi tái lập được.
  let seed = 123456789;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)] as T;
  const VOCAB = [
    "nhắc", "tôi", "remind", "me", "at", "in", "sau", "trong", "nữa", "phút", "giờ", "tiếng", "h", "ngày", "mai", "hôm", "nay", "thứ", "hai", "ba", "tư", "sáu", "bảy", "chủ", "nhật", "tuần",
    "sáng", "chiều", "tối", "trưa", "đêm", "am", "pm", "mỗi", "every", "day", "weekday", "khi", "mở", "open", "when", "I", "VS", "Code", "Chrome", "chrome.exe", "đến", "công", "ty", "home",
    "0", "1", "7", "12", "13", "24", "25", "31", "99", "00", "3.5", "15:30", "9:00", "8h30", "12/12", "31/2", "1/1/2020", "ngày", "tháng", "rưỡi", "kém", "half", "hour", "minutes", "days", "next", "week",
    ":", "/", "-", ",", ".", "'", "\"", "(", ")", "$", "%", "😀", "\u0301", "ǅ", "İ", "ß", "Đ", "ơ", "\u0000", "\\", "[", "*", "+", "?",
  ];
  const junk = () => { const n = 1 + Math.floor(rnd() * 14); const parts: string[] = []; for (let i = 0; i < n; i++) parts.push(rnd() < 0.08 ? String.fromCharCode(Math.floor(rnd() * 0xffff)) : pick(VOCAB)); return parts.join(rnd() < 0.3 ? "" : " "); };
  const NOWS = [NOW, at(2026, 12, 31, 23, 59), at(2027, 1, 1, 0, 0), at(2028, 2, 28, 12, 0), at(2026, 3, 8, 3, 0), 0, 1_700_000_000_000];

  it("không bao giờ ném lỗi, không 'internal', trigger time luôn ở tương lai và hữu hạn", () => {
    for (let i = 0; i < 6000; i++) {
      const s = junk();
      const now = pick(NOWS);
      let r: ParseResult;
      expect(() => { r = parseReminder(s, { now, zone: Z }); }, s).not.toThrow();
      r = parseReminder(s, { now, zone: Z });
      if (!r.ok) { expect(r.code, JSON.stringify(s)).not.toBe("internal"); continue; }
      expect(r.text.length).toBeLessThanOrEqual(200);
      expect(["once", "daily", "weekdays"]).toContain(r.repeat);
      if (r.trigger.kind === "time") {
        expect(Number.isFinite(r.trigger.at), s).toBe(true);
        expect(r.trigger.at, JSON.stringify(s)).toBeGreaterThan(now);
      } else {
        expect(r.trigger.app).toMatch(/\.exe$/);
      }
      expect(r.needsConfirm).toBe(r.confidence !== "high");
    }
  });

  it("câu hợp lệ ghép ngẫu nhiên: giờ luôn trong tương lai ở mọi 'bây giờ' (kể cả qua nửa đêm)", () => {
    const hours = ["1", "2", "3", "7", "8", "9", "11", "12"];
    const dps = ["", "sáng", "chiều", "tối", "am", "pm"];
    const days = ["", "hôm nay", "ngày mai", "thứ hai", "chủ nhật", "tuần sau", "mai", "today", "tomorrow", "next friday"];
    for (let i = 0; i < 1500; i++) {
      const now = at(2026, 12, 17, 0, 0) + Math.floor(rnd() * 400 * 86_400_000);
      const h = pick(hours); const dp = pick(dps); const dy = pick(days);
      const s = /^(am|pm)$/.test(dp) ? `${dy} ${h}${dp}` : `${dy} ${h} giờ ${dp}`;
      const r = parseReminder(s, { now, zone: Z });
      if (r.ok && r.trigger.kind === "time") expect(r.trigger.at, s).toBeGreaterThan(now);
    }
  });

  it("chuỗi dài bất thường vẫn xử lý nhanh (không bùng nổ backtracking)", () => {
    const evil = ["sau ".repeat(120), "1 ".repeat(240), "khi tôi mở " + "a ".repeat(200), "thứ ".repeat(120), "1h".repeat(240), "nhắc ".repeat(95) + "9h"];
    const t0 = Date.now();
    for (const s of evil) parseReminder(s.slice(0, 500), { now: NOW, zone: Z });
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

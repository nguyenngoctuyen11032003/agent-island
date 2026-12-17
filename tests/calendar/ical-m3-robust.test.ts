import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expand, parseIcs, unfoldLines } from "../../src/core/ical";
import { toItems } from "../../src/core/calendar-model";
import { ics, iso, occ, Z } from "./fixtures/m3/util";

const fx = (n: string) => readFileSync(join(__dirname, "fixtures", "m3", n), "utf8");
const W = ["2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z"] as const;

describe("M3 — độ bền khi đọc", () => {
  it("BOM ở đầu tệp không làm mất VCALENDAR/sự kiện đầu tiên", () => {
    const text = "\uFEFF" + ics([["UID:b", "DTSTART:20261216T090000Z", "SUMMARY:Có BOM"]], ["X-WR-CALNAME:Tên lịch"]);
    const cal = parseIcs(text);
    expect(cal.name).toBe("Tên lịch");
    expect(occ(text, ...W).map((o) => o.title)).toEqual(["Có BOM"]);
  });

  it("CRLF, LF và CR đơn lẫn lộn trong một tệp", () => {
    const text = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\nUID:a\rDTSTART:20261216T090000Z\r\nSUMMARY:Một\nEND:VEVENT\r\nBEGIN:VEVENT\nUID:b\nDTSTART:20261217T090000Z\nSUMMARY:Hai\r\nEND:VEVENT\nEND:VCALENDAR\r\n";
    expect(occ(text, ...W).map((o) => o.title)).toEqual(["Một", "Hai"]);
  });

  it("dòng gập: nhiều lần gập, gập bằng tab, gập giữa từ, dòng trống xen kẽ", () => {
    const text = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:fold", "DTSTART:20261216T090000Z", "SUMMARY:Rất", " ", "\tdài ", "  mà vẫn", " nguyên", "", "DESCRIPTION:a\\nb\\", " nc", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const o = occ(text, ...W)[0]!;
    expect(o.title).toBe("Rấtdài  mà vẫnnguyên");
    expect(o.description).toBe("a\nb\nc");
  });

  it("escape TEXT: \\n \\N \\, \; \\\\ trong SUMMARY và LOCATION", () => {
    const o = occ(ics([["UID:e", "DTSTART:20261216T090000Z", "SUMMARY:Họp\\, ăn\; uống \\\\ xong\\Nhết", "LOCATION:Sảnh A\\nTầng 2"]]), ...W)[0]!;
    expect(o.title).toBe("Họp, ăn; uống \\ xong\nhết");
    expect(o.location).toBe("Sảnh A\nTầng 2");
  });

  it("tên thuộc tính và giá trị viết thường vẫn nhận (producer lỏng lẻo)", () => {
    const text = ["begin:vcalendar", "begin:vevent", "uid:lc", "dtstart:20261216t090000z", "summary:Thường", "status:tentative", "end:vevent", "end:vcalendar"].join("\r\n");
    const o = occ(text, ...W)[0]!;
    expect(o.title).toBe("Thường");
    expect(o.tentative).toBe(true);
    expect(iso(o.start)).toBe("2026-12-16T09:00:00Z");
  });

  it("LỖI THẬT: sự kiện không UID có cùng tiêu đề nhưng khác giờ/RRULE không đè nhau", () => {
    const text = ics([
      ["DTSTART:20261201T090000Z", "SUMMARY:Họp", "RRULE:FREQ=DAILY;COUNT=2"],
      ["DTSTART:20261210T090000Z", "SUMMARY:Họp", "RRULE:FREQ=DAILY;COUNT=2"],
    ]);
    const list = occ(text, ...W);
    expect(list.map((o) => iso(o.start))).toEqual(["2026-12-01T09:00:00Z", "2026-12-02T09:00:00Z", "2026-12-10T09:00:00Z", "2026-12-11T09:00:00Z"]);
    expect(new Set(list.map((o) => o.uid)).size).toBeGreaterThanOrEqual(2);
    expect(list.every((o) => o.uid !== "")).toBe(true);
  });

  it("UID trùng giữa hai lịch khác nhau: mỗi lịch độc lập, khóa CalItem phân biệt theo calId", () => {
    const a = occ(ics([["UID:same@x", "DTSTART:20261216T090000Z", "SUMMARY:Lịch A"]]), ...W);
    const b = occ(ics([["UID:same@x", "DTSTART:20261216T090000Z", "SUMMARY:Lịch B"]]), ...W);
    expect(a[0]!.uid).toBe(b[0]!.uid);
    const items = [...toItems(a, "calA", "#1"), ...toItems(b, "calB", "#2")];
    expect(new Set(items.map((i) => i.key)).size).toBe(2);
    expect(items.map((i) => i.title)).toEqual(["Lịch A", "Lịch B"]);
  });

  it("UID trùng trong một tệp, cùng giờ: chỉ giữ một; khác giờ: giữ cả hai", () => {
    const same = occ(ics([["UID:d", "DTSTART:20261216T090000Z", "SUMMARY:1"], ["UID:d", "DTSTART:20261216T090000Z", "SUMMARY:2"]]), ...W);
    expect(same).toHaveLength(1);
    const diff = occ(ics([["UID:d", "DTSTART:20261216T090000Z", "SUMMARY:1"], ["UID:d", "DTSTART:20261217T090000Z", "SUMMARY:2"]]), ...W);
    expect(diff).toHaveLength(2);
  });

  it("sự kiện hỏng chỉ bị bỏ chính nó: DTSTART rác, ngày không có thật, giờ 25:00, RRULE rác", () => {
    const text = ics([
      ["UID:ok1", "DTSTART:20261216T090000Z", "SUMMARY:Tốt 1"],
      ["UID:bad1", "DTSTART:not-a-date", "SUMMARY:Hỏng 1"],
      ["UID:bad2", "DTSTART:20261331T090000Z", "SUMMARY:Hỏng 2"],
      ["UID:bad3", "DTSTART:20261216T250000Z", "SUMMARY:Hỏng 3"],
      ["UID:bad4", "SUMMARY:Không DTSTART"],
      ["UID:ok2", "DTSTART:20261217T090000Z", "RRULE:%%%;;;=", "SUMMARY:Tốt 2"],
      ["UID:ok3", "DTSTART:20261218T090000Z", "DTEND:rác", "DURATION:rác", "SUMMARY:Tốt 3"],
    ]);
    expect(occ(text, ...W).map((o) => o.title)).toEqual(["Tốt 1", "Tốt 2", "Tốt 3"]);
  });

  it("VEVENT thiếu END, VALARM thiếu END, END thừa: các sự kiện còn lại không bị ảnh hưởng", () => {
    const text = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:u1", "DTSTART:20261216T090000Z", "SUMMARY:Thiếu END",
      "BEGIN:VEVENT", "UID:u2", "DTSTART:20261217T090000Z", "SUMMARY:Có VALARM hở", "BEGIN:VALARM", "TRIGGER:-PT5M", "END:VEVENT",
      "END:VALARM", "END:STANDARD",
      "BEGIN:VEVENT", "UID:u3", "DTSTART:20261218T090000Z", "SUMMARY:Cuối", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const list = occ(text, ...W);
    expect(list.map((o) => o.title)).toEqual(["Có VALARM hở", "Cuối"]);
    expect(list[0]!.alarms).toEqual([5]);
  });

  it("VTODO/VJOURNAL/VFREEBUSY và thuộc tính X- lạ không lẫn vào sự kiện", () => {
    const text = ["BEGIN:VCALENDAR", "BEGIN:VTODO", "UID:t", "DTSTART:20261216T090000Z", "SUMMARY:Việc", "END:VTODO",
      "BEGIN:VEVENT", "UID:e", "DTSTART:20261217T090000Z", "SUMMARY:Sự kiện", "X-LẠ;FOO=bar:baz", "X-APPLE-STRUCTURED-LOCATION;VALUE=URI;X-TITLE=\"A:B\":geo:1,2", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    expect(occ(text, ...W).map((o) => o.title)).toEqual(["Sự kiện"]);
  });

  it("fixture lộn xộn (BOM + CRLF/LF + gập + hỏng) đọc đúng các sự kiện tốt", () => {
    const list = expand(parseIcs(fx("messy.ics")), Z("2026-12-01T00:00:00Z"), Z("2027-01-01T00:00:00Z"), { localZone: "UTC" });
    expect(list.map((o) => o.title)).toEqual(["Họp gập dòng, có dấu phẩy", "Sau sự kiện hỏng"]);
    expect(list[0]!.alarms).toEqual([30]);
  });

  it("ParsedCalendar không giữ lại chuỗi quá dài (cắt SUMMARY/LOCATION/DESCRIPTION)", () => {
    const big = "x".repeat(100_000);
    const cal = parseIcs(ics([["UID:big", "DTSTART:20261216T090000Z", `SUMMARY:${big}`, `LOCATION:${big}`, `DESCRIPTION:${big}`, `UID:${big}`]]));
    const e = cal.events[0]!;
    expect(e.summary.length).toBeLessThanOrEqual(500);
    expect(e.location.length).toBeLessThanOrEqual(2000);
    expect(e.description.length).toBeLessThanOrEqual(20_000);
    expect(e.uid.length).toBeLessThanOrEqual(500);
  });

  it("unfoldLines giữ nguyên nội dung khi không có gập", () => {
    expect(unfoldLines("A:1\r\nB:2\r\n")).toEqual(["A:1", "B:2"]);
  });
});

describe("M3 — hiệu năng tệp lớn", () => {
  function bigCalendar(targetBytes: number): { text: string; events: number } {
    const parts: string[] = ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Lịch lớn (giả)"];
    let bytes = 0, n = 0;
    while (bytes < targetBytes) {
      const day = 1 + (n % 28), month = 1 + (n % 12), year = 2024 + (n % 4);
      const d = `${year}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}`;
      const lines = ["BEGIN:VEVENT", `UID:perf-${n}@example.test`, `DTSTART;TZID=Europe/Paris:${d}T${String(8 + (n % 9)).padStart(2, "0")}0000`,
        `DTEND;TZID=Europe/Paris:${d}T${String(9 + (n % 9)).padStart(2, "0")}0000`, `SUMMARY:Cuộc họp số ${n} về kế hoạch quý`,
        `DESCRIPTION:${"Nội dung mô tả rất dài, có dấu phẩy\\, chấm phẩy\; và xuống dòng\\n ".repeat(4)}`,
        `LOCATION:Phòng ${n % 50}`, "ATTENDEE;CN=A:mailto:a@example.test", "ATTENDEE;CN=B:mailto:b@example.test"];
      if (n % 5 === 0) lines.push("RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=200");
      if (n % 7 === 0) lines.push("BEGIN:VALARM", "TRIGGER:-PT15M", "ACTION:DISPLAY", "END:VALARM");
      lines.push("END:VEVENT");
      // gập dòng ở 75 ký tự như producer thật
      for (const l of lines) {
        let rest = l;
        parts.push(rest.slice(0, 75)); bytes += Math.min(75, rest.length) + 2; rest = rest.slice(75);
        while (rest.length) { parts.push(" " + rest.slice(0, 74)); bytes += Math.min(74, rest.length) + 3; rest = rest.slice(74); }
      }
      n++;
    }
    parts.push("END:VCALENDAR");
    return { text: parts.join("\r\n"), events: n };
  }

  it("tệp ~5 MB: đọc + mở rộng 90 ngày dưới 2 giây", () => {
    const { text, events } = bigCalendar(5 * 1024 * 1024);
    expect(text.length).toBeGreaterThan(5 * 1024 * 1024);
    const t0 = performance.now();
    const cal = parseIcs(text);
    const t1 = performance.now();
    const list = expand(cal, Z("2026-01-01T00:00:00Z"), Z("2026-04-01T00:00:00Z"), { localZone: "Asia/Ho_Chi_Minh" });
    const t2 = performance.now();
    // eslint-disable-next-line no-console
    console.log(`[perf] ${(text.length / 1048576).toFixed(2)} MB, ${events} sự kiện: parse ${(t1 - t0).toFixed(0)} ms, expand ${(t2 - t1).toFixed(0)} ms, ${list.length} lần xuất hiện`);
    expect(cal.events.length).toBe(events);
    expect(list.length).toBeGreaterThan(100);
    expect(t2 - t0).toBeLessThan(2000);
  });

  it("một dòng DESCRIPTION gập thành hàng chục nghìn đoạn (~3 MB) không làm chậm", () => {
    const pieces = Array.from({ length: 40_000 }, () => " " + "y".repeat(74));
    const text = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:long", "DTSTART:20261216T090000Z", "SUMMARY:Dài", "DESCRIPTION:x", ...pieces, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const t0 = performance.now();
    const o = occ(text, ...W);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(o).toHaveLength(1);
    expect(o[0]!.description.length).toBeLessThanOrEqual(20_000);
  });

  it("20.000 sự kiện tối thiểu vẫn được giữ (không cắt âm thầm quá sớm)", () => {
    const evs = Array.from({ length: 25_000 }, (_, i) => [`UID:n${i}`, "DTSTART:20261216T090000Z", "SUMMARY:x"]);
    expect(parseIcs(ics(evs)).events.length).toBeGreaterThanOrEqual(25_000);
  });
});

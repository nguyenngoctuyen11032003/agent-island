import { describe, expect, it } from "vitest";
import { fixedZone, parseReminder, type ParseOk } from "../../src/core/rmd-parse";

// Thứ năm 17/12/2026 10:00 giờ địa phương (UTC+7).
const Z = fixedZone(420);
const at = (y: number, mo: number, d: number, h: number, mi = 0) => Z.make(y, mo, d, h, mi);
const NOW = at(2026, 12, 17, 10, 0);
const ok = (s: string): ParseOk => {
  const r = parseReminder(s, { now: NOW, zone: Z });
  if (!r.ok) throw new Error(`"${s}" → ${r.code}`);
  return r;
};
const when = (r: ParseOk): number => { if (r.trigger.kind !== "time") throw new Error("không phải time"); return r.trigger.at; };

describe("rv9c: nhắc việc", () => {
  it("'trước 5h chiều' không để sót 'trước' trong nội dung", () => {
    const r = ok("nhắc tôi nộp báo cáo trước 5h chiều");
    expect(when(r)).toBe(at(2026, 12, 17, 17, 0));
    expect(r.text).toBe("nộp báo cáo");
  });
  it("'half past 3 pm' bỏ cả 'half past' khỏi nội dung", () => {
    const r = ok("remind me to call mom at half past 3 pm");
    expect(when(r)).toBe(at(2026, 12, 17, 15, 30));
    expect(r.text).toBe("call mom");
  });
  it("'half past 3 pm' (đúng 15:00 cũ) không còn", () => {
    const r = ok("remind me half past 3 pm to call mom");
    expect(when(r)).toBe(at(2026, 12, 17, 15, 30));
    expect(r.text).toBe("call mom");
  });
  it("'thứ ba 9h30 tuần này' bỏ 'tuần này' khỏi nội dung", () => {
    const r = ok("nhắc tôi họp nhóm thứ ba 9h30 tuần này");
    expect(when(r)).toBe(at(2026, 12, 22, 9, 30));
    expect(r.text).toBe("họp nhóm");
  });
});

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

describe("rv3: khoảng ngày + giờ cụ thể", () => {
  it("in 2 days at 9am → 19/12 09:00 (trước đây bỏ mất giờ, ra 10:00 và nội dung là '9am')", () => {
    const r = ok("remind me in 2 days at 9am to call mom");
    expect(when(r)).toBe(at(2026, 12, 19, 9, 0));
    expect(r.text).toBe("call mom");
  });
  it("sau 3 ngày lúc 15:30 họp → 20/12 15:30", () => {
    const r = ok("nhắc tôi sau 3 ngày lúc 15:30 họp");
    expect(when(r)).toBe(at(2026, 12, 20, 15, 30));
    expect(r.text).toBe("họp");
  });
  it("sau 1 tuần 8 giờ tối → 24/12 20:00", () => {
    // "8 giờ" liền sau "1 tuần" từng bị đọc thành 1 tuần + 8 giờ; nay có "tối" nên là giờ trong ngày.
    expect(when(ok("sau 1 tuần lúc 8 giờ tối"))).toBe(at(2026, 12, 24, 20, 0));
  });
  it("không đổi: sau 3 ngày (không giờ) vẫn là now + 3 ngày", () => {
    expect(when(ok("sau 3 ngày"))).toBe(NOW + 3 * 86_400_000);
  });
});

describe("rv3: 'tôi' (đại từ) khác 'tối' (buổi)", () => {
  it("nhắc tôi tối mai 8h → 20:00 ngày mai, không đoán sáng/chiều", () => {
    // "tôi" và "tối" cùng thành "toi" khi bỏ dấu: lời dẫn không được nuốt chữ "tối" đứng sau đại từ.
    const r = ok("nhắc tôi tối mai 8h");
    expect(when(r)).toBe(at(2026, 12, 18, 20, 0));
    expect(r.confidence).toBe("high");
  });
  it("nhắc tối nay 9h đi chạy → 21:00 hôm nay, nội dung 'đi chạy'", () => {
    const r = ok("nhắc tối nay 9h đi chạy");
    expect(when(r)).toBe(at(2026, 12, 17, 21, 0));
    expect(r.text).toBe("đi chạy");
  });
  it("nhắc tôi giúp tôi 3 giờ chiều vẫn bỏ cả hai đại từ", () => {
    const r = ok("nhắc tôi giúp tôi 3 giờ chiều gọi khách");
    expect(when(r)).toBe(at(2026, 12, 17, 15, 0));
    expect(r.text).toBe("gọi khách");
  });
});

describe("rv3: this morning/afternoon/evening đứng một mình", () => {
  it("remind me this evening → hôm nay 20:00 (giờ mặc định của buổi tối)", () => {
    const r = ok("remind me this evening to call mom");
    expect(when(r)).toBe(at(2026, 12, 17, 20, 0));
    expect(r.text).toBe("call mom");
  });
  it("this afternoon → hôm nay 15:00", () => {
    expect(when(ok("remind me this afternoon to send the file"))).toBe(at(2026, 12, 17, 15, 0));
  });
  it("this morning khi đã quá giờ mặc định → sang hôm sau, có ghi chú", () => {
    const r = ok("this morning stand-up");
    expect(when(r)).toBe(at(2026, 12, 18, 8, 0));
    expect(r.needsConfirm).toBe(true);
  });
});

describe("rv3: ứng dụng Notepad++ khác Notepad", () => {
  it("nhắc khi tôi mở notepad++ → chờ notepad++.exe (không phải notepad.exe)", () => {
    const r = ok("nhắc khi tôi mở notepad++ nộp báo cáo");
    expect(r.trigger).toEqual({ kind: "app", app: "notepad++.exe" });
  });
  it("nhắc khi tôi mở notepad vẫn là notepad.exe", () => {
    expect(ok("nhắc khi tôi mở notepad ghi lại").trigger).toEqual({ kind: "app", app: "notepad.exe" });
  });
});

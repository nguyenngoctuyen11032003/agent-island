import { describe, expect, it } from "vitest";
import { buildIcs, buildMailto } from "../../src/core/tools-compose";

describe("buildMailto", () => {
  it("tạo mailto có tiêu đề và nội dung đã mã hóa", () => {
    expect(buildMailto({ to: "a@b.vn", subject: "Chào bạn", body: "dòng 1\ndòng 2" })).toBe(`mailto:a@b.vn?subject=${encodeURIComponent("Chào bạn")}&body=${encodeURIComponent("dòng 1\ndòng 2")}`);
  });
  it("từ chối địa chỉ lạ (danh sách, tiêm tham số)", () => {
    expect(buildMailto({ to: "a@b.vn,c@d.vn" })).toBeNull();
    expect(buildMailto({ to: "a@b.vn?bcc=x@y.z" })).toBeNull();
    expect(buildMailto({ to: "javascript:alert(1)" })).toBeNull();
  });
  it("không có người nhận vẫn mở được cửa sổ soạn", () => {
    expect(buildMailto({ subject: "x" })).toBe("mailto:?subject=x");
  });
  it("bỏ ký tự điều khiển trong tiêu đề", () => {
    expect(buildMailto({ to: "a@b.vn", subject: "a\r\nBcc: x@y.z" })).not.toMatch(/%0D|%0A/i);
  });
});

describe("buildIcs", () => {
  const now = Date.UTC(2026, 0, 2, 3, 4, 5);
  it("tạo sự kiện giờ địa phương thả nổi, mặc định 60 phút khi thiếu", () => {
    const s = buildIcs({ title: "Họp, nhóm; A", date: "2026-03-04", time: "15:30", durationMin: "45" }, now)!;
    expect(s).toContain("DTSTART:20260304T153000");
    expect(s).toContain("DTEND:20260304T161500");
    expect(s).toContain("SUMMARY:Họp\\, nhóm\\; A");
    expect(s).toContain("DTSTAMP:20260102T030405Z");
    expect(s.endsWith("\r\n")).toBe(true);
  });
  it("nhận trường start dạng YYYY-MM-DDTHH:mm", () => {
    expect(buildIcs({ title: "x", start: "2026-05-06T07:08" }, now)).toContain("DTSTART:20260506T070800");
  });
  it("từ chối thiếu tiêu đề hoặc giờ sai", () => {
    expect(buildIcs({ title: "", date: "2026-03-04", time: "15:30" }, now)).toBeNull();
    expect(buildIcs({ title: "x", date: "2026-13-40", time: "99:99" }, now)).toBeNull();
    expect(buildIcs({ title: "x" }, now)).toBeNull();
  });
  it("có ngày mà không có giờ là sự kiện cả ngày (\"sinh nhật mẹ 1/1\"), không phải lỗi", () => {
    const s = buildIcs({ title: "Sinh nhật mẹ", date: "2026-12-31", time: "", durationMin: "30" }, now)!;
    expect(s).toContain("DTSTART;VALUE=DATE:20261231"); expect(s).toContain("DTEND;VALUE=DATE:20270101");
    expect(buildIcs({ title: "x", date: "2026-02-31" }, now)).toBeNull();
    expect(buildIcs({ title: "x", date: "2026-03-04", time: "99:99" }, now)).toBeNull();
  });
  it("kẹp thời lượng 5 phút đến 24 giờ", () => {
    expect(buildIcs({ title: "x", start: "2026-05-06T07:00", durationMin: "1" }, now)).toContain("DTEND:20260506T070500");
    expect(buildIcs({ title: "x", start: "2026-05-06T07:00", durationMin: "99999" }, now)).toContain("DTEND:20260507T070000");
  });
});

import { describe, expect, it } from "vitest";
import { formatDuration, parseTimer } from "../../src/core/launcher";
import { parseEventDraft } from "../../src/core/lnc-parse";
import { buildIcs } from "../../src/core/tools-compose";

const NOW = new Date(2026, 11, 22, 10, 0); // 22/12/2026

describe("rv7: ngày không có thật trong lịch ('c họp 31/2')", () => {
  it("31/2, 31/4, 30/2/2027 không được nhận làm ngày (không tràn sang tháng sau)", () => {
    for (const q of ["họp 31/2", "họp 31/4", "họp 30/2/2027"]) expect(parseEventDraft(q, NOW).date, q).toBe("");
    // Có giờ mà ngày sai → như khi không nêu ngày: hôm nay.
    expect(parseEventDraft("họp 31/2 3pm", NOW)).toMatchObject({ date: "2026-12-22", time: "15:00" });
  });
  it("29/2 khi năm nay không nhuận → năm nhuận kế tiếp (2028)", () => {
    expect(parseEventDraft("họp 29/2", NOW).date).toBe("2028-02-29");
  });
  it("ngày hợp lệ vẫn đúng", () => {
    expect(parseEventDraft("họp 28/2", NOW).date).toBe("2027-02-28");
    expect(parseEventDraft("họp 15/12/2027", NOW).date).toBe("2027-12-15");
  });
});

describe("rv7: buildIcs không tạo sự kiện lệch ngày", () => {
  it("2027-02-31 bị từ chối thay vì thành 3/3", () => {
    expect(buildIcs({ title: "Họp", date: "2027-02-31", time: "10:00" })).toBeNull();
    expect(buildIcs({ title: "Họp", start: "2027-04-31T09:00" })).toBeNull();
  });
  it("ngày hợp lệ vẫn tạo được", () => {
    expect(buildIcs({ title: "Họp", date: "2028-02-29", time: "10:00" })).toContain("DTSTART:20280229T100000");
  });
});

describe("rv7: nhãn hẹn giờ", () => {
  it("không in '1h60' khi làm tròn phút chạm 60", () => {
    expect(formatDuration(119.7)).toBe("2h");
    expect(formatDuration(59.7)).toBe("59′42″");
  });
  it("90 giây hiện đúng 1′30″, không làm tròn thành 2′", () => {
    expect(parseTimer("90s")!.label).toBe("1′30″");
    expect(formatDuration(1.5)).toBe("1′30″");
  });
  it("giá trị nguyên giữ như cũ", () => {
    expect(formatDuration(5)).toBe("5′");
    expect(formatDuration(90)).toBe("1h30");
    expect(formatDuration(0.5)).toBe("30s");
  });
});

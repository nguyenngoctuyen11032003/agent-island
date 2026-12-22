import { describe, expect, it } from "vitest";
import { parseEventDraft } from "../../src/core/lnc-parse";

const NOW = new Date(2026, 11, 22, 10, 0); // thứ ba 22/12/2026

describe("rv9c: 'thu' trần không phải thứ Năm", () => {
  it("'c thu tiền khách mai' → ngày mai, không phải thứ Năm; tiêu đề còn nguyên 'thu tiền khách'", () => {
    const r = parseEventDraft("thu tiền khách mai", NOW);
    expect(r.date).toBe("2026-12-23");
    expect(r.title).toBe("thu tiền khách");
  });
  it("'thu tiền khách' (không ngày) không bị gán ngày", () => {
    expect(parseEventDraft("thu tiền khách", NOW).date).toBe("");
  });
  it("các biểu thức thứ Năm cũ vẫn đạt", () => {
    for (const q of ["họp thứ năm", "họp thu nam", "họp thứ 5", "họp thursday", "họp on thu", "họp thu 3pm"]) {
      expect(parseEventDraft(q, NOW).date, q).toBe("2026-12-24");
    }
  });
});

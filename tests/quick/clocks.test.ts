import { describe, expect, it } from "vitest";
import { addZone, CLOCKS_MAX, canonicalZone, clockInfo, clocksFor, isValidZone, offsetMinutes, removeZone, splitDiff } from "../../src/core/quick-clocks";

// 2026-07-01 12:00:00 UTC (mùa hè Bắc bán cầu: New York UTC-4, London UTC+1)
const T = Date.UTC(2026, 6, 1, 12, 0, 0);
// 2026-01-15 12:00:00 UTC (mùa đông)
const W = Date.UTC(2026, 0, 15, 12, 0, 0);

describe("tên múi giờ IANA", () => {
  it("hợp lệ được chuẩn hóa chữ hoa/thường; sai bị từ chối", () => {
    expect(canonicalZone("asia/tokyo")).toBe("Asia/Tokyo");
    expect(canonicalZone(" Asia/Ho_Chi_Minh ")).toBe("Asia/Ho_Chi_Minh");
    expect(canonicalZone("UTC")).toBe("UTC");
    expect(canonicalZone("utc")).toBe("UTC");
    expect(canonicalZone("asia/ho_chi_minh")).toBe("Asia/Ho_Chi_Minh"); // giữ tên người dùng quen, không đổi thành Asia/Saigon
    for (const bad of ["", "Mars/Base", "../etc", "Asia/", "a".repeat(80), 5, null, "Asia/Tokyo; rm", "<script>"]) expect(isValidZone(bad), String(bad)).toBe(false);
  });
});

describe("độ lệch và giờ", () => {
  it("offsetMinutes đúng theo mùa", () => {
    expect(offsetMinutes("Asia/Ho_Chi_Minh", T)).toBe(420);
    expect(offsetMinutes("America/New_York", T)).toBe(-240);
    expect(offsetMinutes("America/New_York", W)).toBe(-300);
    expect(offsetMinutes("Asia/Kolkata", T)).toBe(330);
    expect(offsetMinutes("UTC", T)).toBe(0);
  });
  it("clockInfo: giờ, chênh so với máy, ban ngày/đêm", () => {
    const tokyo = clockInfo("Asia/Tokyo", T, "Asia/Ho_Chi_Minh");
    expect(tokyo).toMatchObject({ zone: "Asia/Tokyo", city: "Tokyo", time: "21:00", date: "2026-07-01", offsetMin: 540, diffMin: 120, dayDelta: 0, isDay: false });
    const ny = clockInfo("America/New_York", T, "Asia/Ho_Chi_Minh");
    expect(ny).toMatchObject({ time: "08:00", diffMin: -660, dayDelta: 0, isDay: true });
    const la = clockInfo("America/Los_Angeles", T, "Asia/Ho_Chi_Minh");
    expect(la).toMatchObject({ time: "05:00", isDay: false });
    expect(clockInfo("America/Los_Angeles", Date.UTC(2026, 6, 1, 3, 0), "Asia/Ho_Chi_Minh")).toMatchObject({ time: "20:00", date: "2026-06-30", dayDelta: -1 });
  });
  it("lệch ngày so với giờ máy", () => {
    // 20:00 UTC ngày 1/7: HCM đã sang 03:00 ngày 2/7; Los Angeles còn 13:00 ngày 1/7
    const t = Date.UTC(2026, 6, 1, 20, 0);
    expect(clockInfo("America/Los_Angeles", t, "Asia/Ho_Chi_Minh").dayDelta).toBe(-1);
    expect(clockInfo("Asia/Ho_Chi_Minh", t, "America/Los_Angeles").dayDelta).toBe(1);
    expect(clockInfo("Asia/Tokyo", t, "Asia/Ho_Chi_Minh").dayDelta).toBe(0);
  });
  it("ranh giới ban ngày: 06:00 là ngày, 18:00 là đêm", () => {
    expect(clockInfo("UTC", Date.UTC(2026, 0, 1, 6, 0), "UTC").isDay).toBe(true);
    expect(clockInfo("UTC", Date.UTC(2026, 0, 1, 5, 59), "UTC").isDay).toBe(false);
    expect(clockInfo("UTC", Date.UTC(2026, 0, 1, 17, 59), "UTC").isDay).toBe(true);
    expect(clockInfo("UTC", Date.UTC(2026, 0, 1, 18, 0), "UTC").isDay).toBe(false);
  });
  it("nửa đêm hiện 00:xx, không phải 24:xx", () => {
    expect(clockInfo("UTC", Date.UTC(2026, 0, 1, 0, 5), "UTC").time).toBe("00:05");
  });
});

describe("clocksFor / thêm / xóa", () => {
  it("bỏ tên sai (báo trong invalid), gộp trùng, giới hạn", () => {
    const r = clocksFor(["Asia/Tokyo", "asia/tokyo", "Nowhere/Land", 7, "UTC"], T, "Asia/Ho_Chi_Minh");
    expect(r.clocks.map((c) => c.zone)).toEqual(["Asia/Tokyo", "UTC"]);
    expect(r.invalid).toEqual(["Nowhere/Land"]);
    const many = Array.from({ length: 30 }, (_, i) => `Etc/GMT+${(i % 12) + 1}`);
    expect(clocksFor(many, T, "UTC").clocks.length).toBeLessThanOrEqual(CLOCKS_MAX);
  });
  it("múi giờ máy sai → dùng UTC, không ném", () => {
    expect(() => clocksFor(["UTC"], T, "rác")).not.toThrow();
  });
  it("addZone: hợp lệ, trùng, sai, đầy", () => {
    expect(addZone(["UTC"], "europe/london")).toEqual({ ok: true, zones: ["UTC", "Europe/London"] });
    expect(addZone(["UTC"], "utc")).toEqual({ ok: false, error: "duplicate" });
    expect(addZone(["UTC"], "xx/yy")).toEqual({ ok: false, error: "invalid" });
    const full = Array.from({ length: CLOCKS_MAX }, (_, i) => `Etc/GMT+${i + 1}`);
    expect(addZone(full, "Asia/Tokyo")).toEqual({ ok: false, error: "full" });
  });
  it("removeZone bỏ đúng múi (kể cả gõ khác hoa/thường)", () => {
    expect(removeZone(["UTC", "Asia/Tokyo"], "asia/tokyo")).toEqual(["UTC"]);
    expect(removeZone(["UTC"], "Asia/Tokyo")).toEqual(["UTC"]);
  });
  it("splitDiff", () => {
    expect(splitDiff(120)).toEqual({ sign: 1, h: 2, m: 0 });
    expect(splitDiff(-330)).toEqual({ sign: -1, h: 5, m: 30 });
    expect(splitDiff(0)).toEqual({ sign: 0, h: 0, m: 0 });
  });
});

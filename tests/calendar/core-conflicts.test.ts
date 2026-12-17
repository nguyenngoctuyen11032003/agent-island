import { describe, expect, it } from "vitest";
import type { CalItem } from "../../src/core/calendar-model";
import { DEFAULT_WORK_HOURS, type WorkHours } from "../../src/core/calendar-types";
import { conflictsWithin, detectTzChange, findConflicts, isWorkingTime, nextWorkStart, normalizeZone } from "../../src/core/calendar-conflicts";

const MIN = 60_000;
const T0 = Date.parse("2026-12-16T02:00:00Z"); // thứ Tư 09:00 giờ VN
function mk(uid: string, startMin: number, durMin: number, o: Partial<CalItem> = {}): CalItem {
  const start = T0 + startMin * MIN;
  return { key: `c1|${uid}|${start}`, calId: "c1", uid, start, end: start + durMin * MIN, allDay: false, title: uid, location: "", color: "#000", busy: true, ...o };
}

describe("findConflicts", () => {
  it("hai sự kiện giao nhau: trả khoảng giao thật", () => {
    const a = mk("a", 0, 60), b = mk("b", 30, 60);
    expect(findConflicts([b, a])).toEqual([{ a: a.key, b: b.key, overlapStart: T0 + 30 * MIN, overlapEnd: T0 + 60 * MIN }]);
  });
  it("chạm đầu mút không phải xung đột", () => {
    expect(findConflicts([mk("a", 0, 30), mk("b", 30, 30)])).toEqual([]);
  });
  it("lệch 1 ms đã là xung đột", () => {
    const a = mk("a", 0, 30), b = { ...mk("b", 30, 30), start: T0 + 30 * MIN - 1 };
    expect(findConflicts([a, b]).length).toBe(1);
  });
  it("bao trọn: khoảng giao là sự kiện nhỏ", () => {
    const big = mk("big", 0, 120), small = mk("small", 30, 15);
    expect(findConflicts([big, small])).toEqual([{ a: big.key, b: small.key, overlapStart: small.start, overlapEnd: small.end }]);
  });
  it("sự kiện rảnh, đã từ chối, cả ngày, độ dài 0 không tính", () => {
    const a = mk("a", 0, 60);
    expect(findConflicts([a, mk("free", 10, 30, { busy: false })])).toEqual([]);
    expect(findConflicts([a, mk("dec", 10, 30, { response: "declined" })])).toEqual([]);
    expect(findConflicts([a, mk("day", -600, 1440, { allDay: true })])).toEqual([]);
    expect(findConflicts([a, mk("zero", 10, 0)])).toEqual([]);
  });
  it("tentative vẫn tính (bận)", () => {
    expect(findConflicts([mk("a", 0, 60), mk("t", 10, 30, { tentative: true })]).length).toBe(1);
  });
  it("ba sự kiện chồng nhau → đủ 3 cặp; chuỗi A-B, B-C không thêm cặp A-C", () => {
    expect(findConflicts([mk("a", 0, 60), mk("b", 10, 60), mk("c", 20, 60)]).length).toBe(3);
    expect(findConflicts([mk("a", 0, 40), mk("b", 30, 40), mk("c", 60, 40)]).map((c) => `${c.a.split("|")[1]}${c.b.split("|")[1]}`)).toEqual(["ab", "bc"]);
  });
  it("kết quả xác định: không phụ thuộc thứ tự đầu vào, sắp theo thời gian", () => {
    const items = [mk("c", 100, 30), mk("a", 0, 60), mk("d", 110, 30), mk("b", 30, 60)];
    const r1 = findConflicts(items), r2 = findConflicts([...items].reverse());
    expect(r1).toEqual(r2);
    expect(r1.map((c) => c.overlapStart)).toEqual([...r1.map((c) => c.overlapStart)].sort((x, y) => x - y));
  });
  it("khớp với cách tính vét cạn O(n²) trên 400 sự kiện ngẫu nhiên", () => {
    let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const items = Array.from({ length: 400 }, (_, i) => mk(`r${i}`, Math.floor(rnd() * 3000), Math.floor(rnd() * 90), { busy: rnd() > 0.2, response: rnd() > 0.9 ? "declined" : undefined, allDay: rnd() > 0.97 }));
    const brute = new Set<string>();
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const x = items[i], y = items[j];
      const ok = (z: CalItem) => !z.allDay && z.busy && z.response !== "declined" && z.end > z.start;
      if (ok(x) && ok(y) && Math.max(x.start, y.start) < Math.min(x.end, y.end)) brute.add([x.key, y.key].sort().join("&"));
    }
    const got = new Set(findConflicts(items).map((c) => [c.a, c.b].sort().join("&")));
    expect(got).toEqual(brute);
    expect(brute.size).toBeGreaterThan(50);
  });
  it("hiệu quả: 60 000 sự kiện không chồng nhau xong dưới 1 giây (O(n log n))", () => {
    const items = Array.from({ length: 60_000 }, (_, i) => mk(`s${i}`, (60_000 - i) * 31, 30));
    const t0 = performance.now();
    expect(findConflicts(items)).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe("conflictsWithin", () => {
  const a = mk("a", 0, 60), b = mk("b", 30, 60), c = mk("c", 200, 60), d = mk("d", 230, 30);
  it("xung đột đang diễn ra hoặc bắt đầu trong N phút tới", () => {
    expect(conflictsWithin([a, b, c, d], T0 + 40 * MIN, 10).length).toBe(1); // a-b đang diễn ra
    expect(conflictsWithin([a, b, c, d], T0 + 100 * MIN, 10)).toEqual([]);
    expect(conflictsWithin([a, b, c, d], T0 + 220 * MIN, 10).map((x) => x.overlapStart)).toEqual([T0 + 230 * MIN]);
    expect(conflictsWithin([a, b, c, d], T0 + 219 * MIN, 10).length).toBe(0);
    expect(conflictsWithin([a, b, c, d], T0 + 220 * MIN - 1, 10).length).toBe(0);
  });
  it("xung đột đã kết thúc không báo; nhiều xung đột được trả đủ", () => {
    expect(conflictsWithin([a, b], T0 + 90 * MIN, 30)).toEqual([]);
    expect(conflictsWithin([a, b, c, d], T0 + 10 * MIN, 300).length).toBe(2);
  });
});

describe("isWorkingTime / nextWorkStart", () => {
  const VN = "Asia/Ho_Chi_Minh";
  const at = (iso: string) => Date.parse(iso);
  it("trong giờ làm việc theo múi giờ chỉ định, đầu mút: bắt đầu bao gồm, kết thúc loại trừ", () => {
    expect(isWorkingTime(at("2026-12-16T03:00:00Z"), DEFAULT_WORK_HOURS, VN)).toBe(true); // thứ Tư 10:00
    expect(isWorkingTime(at("2026-12-16T02:00:00Z"), DEFAULT_WORK_HOURS, VN)).toBe(true); // 09:00 đúng
    expect(isWorkingTime(at("2026-12-16T01:59:59Z"), DEFAULT_WORK_HOURS, VN)).toBe(false);
    expect(isWorkingTime(at("2026-12-16T10:59:59Z"), DEFAULT_WORK_HOURS, VN)).toBe(true); // 17:59:59
    expect(isWorkingTime(at("2026-12-16T11:00:00Z"), DEFAULT_WORK_HOURS, VN)).toBe(false); // 18:00
  });
  it("cuối tuần nghỉ; cùng khoảnh khắc khác ngày theo múi giờ", () => {
    expect(isWorkingTime(at("2026-12-19T03:00:00Z"), DEFAULT_WORK_HOURS, VN)).toBe(false); // thứ Bảy
    // Thứ Hai 00:30 UTC = thứ Hai 07:30 VN (chưa làm) nhưng Chủ nhật 19:30 ở New York
    expect(isWorkingTime(at("2026-12-21T00:30:00Z"), DEFAULT_WORK_HOURS, VN)).toBe(false);
    expect(isWorkingTime(at("2026-12-21T15:00:00Z"), DEFAULT_WORK_HOURS, "America/New_York")).toBe(true); // 10:00 thứ Hai
    expect(isWorkingTime(at("2026-12-21T15:00:00Z"), DEFAULT_WORK_HOURS, VN)).toBe(false); // cùng khoảnh khắc là 22:00 ở VN
  });
  it("ca đêm (kết thúc <= bắt đầu) nối sang ngày kế", () => {
    const night: WorkHours = { days: [1], startMin: 22 * 60, endMin: 6 * 60 };
    expect(isWorkingTime(at("2026-12-21T16:00:00Z"), night, VN)).toBe(true); // thứ Hai 23:00
    expect(isWorkingTime(at("2026-12-21T21:00:00Z"), night, VN)).toBe(true); // thứ Ba 04:00 vẫn thuộc ca thứ Hai
    expect(isWorkingTime(at("2026-12-22T00:00:00Z"), night, VN)).toBe(false); // thứ Ba 07:00
    expect(isWorkingTime(at("2026-12-22T16:00:00Z"), night, VN)).toBe(false); // thứ Ba 23:00 không phải ngày làm
  });
  it("múi giờ lạ không làm hỏng: dùng múi giờ máy", () => {
    expect(typeof isWorkingTime(at("2026-12-16T03:00:00Z"), DEFAULT_WORK_HOURS, "Khong/Co")).toBe("boolean");
  });
  it("nextWorkStart: sau giờ làm thứ Sáu → sáng thứ Hai; trước giờ làm → cùng ngày; đang làm → ngày làm kế", () => {
    expect(nextWorkStart(at("2026-12-18T12:00:00Z"), DEFAULT_WORK_HOURS, VN)).toBe(at("2026-12-21T02:00:00Z")); // thứ Sáu 19:00 → thứ Hai 09:00
    expect(nextWorkStart(at("2026-12-16T00:00:00Z"), DEFAULT_WORK_HOURS, VN)).toBe(at("2026-12-16T02:00:00Z"));
    expect(nextWorkStart(at("2026-12-16T03:00:00Z"), DEFAULT_WORK_HOURS, VN)).toBe(at("2026-12-17T02:00:00Z"));
    expect(nextWorkStart(at("2026-12-16T02:00:00Z"), DEFAULT_WORK_HOURS, VN)).toBe(at("2026-12-17T02:00:00Z")); // đúng 09:00 là "đã bắt đầu"
  });
  it("nextWorkStart qua ngày đổi giờ mùa hè (New York, 8/3/2026) vẫn đúng 09:00 địa phương", () => {
    expect(nextWorkStart(at("2026-03-07T12:00:00Z"), DEFAULT_WORK_HOURS, "America/New_York")).toBe(at("2026-03-09T13:00:00Z")); // EDT
    expect(nextWorkStart(at("2026-11-01T12:00:00Z"), DEFAULT_WORK_HOURS, "America/New_York")).toBe(at("2026-11-02T14:00:00Z")); // EST
  });
  it("không có ngày làm việc → undefined", () => {
    expect(nextWorkStart(T0, { days: [], startMin: 540, endMin: 1080 }, VN)).toBeUndefined();
  });
});

describe("detectTzChange", () => {
  it("cùng múi giờ hoặc tên tương đương (Saigon = Ho_Chi_Minh) → null", () => {
    expect(detectTzChange("Asia/Saigon", "Asia/Ho_Chi_Minh", T0)).toBeNull();
    expect(detectTzChange("Asia/Calcutta", "Asia/Kolkata", T0)).toBeNull();
    expect(detectTzChange("Europe/Kiev", "Europe/Kyiv", T0)).toBeNull();
    expect(detectTzChange("Etc/UTC", "UTC", T0)).toBeNull();
    expect(detectTzChange("asia/ho_chi_minh ", "Asia/Ho_Chi_Minh", T0)).toBeNull();
  });
  it("khác múi giờ → {from, to, at} với tên đã chuẩn hóa", () => {
    expect(detectTzChange("Asia/Saigon", "Europe/Paris", T0)).toEqual({ from: "Asia/Ho_Chi_Minh", to: "Europe/Paris", at: T0 });
  });
  it("thiếu hoặc không hợp lệ → null, không báo bừa", () => {
    expect(detectTzChange("", "Europe/Paris", T0)).toBeNull();
    expect(detectTzChange("Asia/Saigon", "Khong/Co", T0)).toBeNull();
    expect(detectTzChange(undefined as never, "Europe/Paris", T0)).toBeNull();
  });
  it("mọi bí danh trong bảng đều có cùng độ lệch với tên chuẩn (Intl)", () => {
    for (const alias of ["Asia/Saigon", "Asia/Calcutta", "Asia/Katmandu", "Asia/Rangoon", "Asia/Dacca", "Europe/Kiev", "America/Buenos_Aires", "US/Pacific", "Australia/ACT", "Asia/Chongqing", "America/Godthab", "Pacific/Truk"]) {
      const canon = normalizeZone(alias);
      expect(canon, alias).not.toBe(alias);
      const off = (z: string) => new Intl.DateTimeFormat("en-US", { timeZone: z, timeZoneName: "longOffset" }).format(Date.parse("2026-07-01T00:00:00Z"));
      expect(off(alias), alias).toBe(off(canon!));
    }
  });
});

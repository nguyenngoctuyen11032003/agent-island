import { describe, expect, it } from "vitest";
import { convertUnits } from "../../src/core/lnc-units";

const r = (q: string) => convertUnits(q)?.result;

describe("convertUnits", () => {
  it.each([
    ["10 km to mi", 6.2137119],
    ["5kg in lb", 11.0231131],
    ["100 cm to m", 1],
    ["3 ft to cm", 91.44],
    ["1 mi to km", 1.609344],
    ["500 g to oz", 17.636981],
    ["2 l to ml", 2000],
    ["1 gal to l", 3.785411784],
    ["1 gb to mb", 1024],
    ["8 bit to b", 1],
    ["2 h to min", 120],
    ["90 min to h", 1.5],
    ["1 week to day", 7],
    ["36 km/h to m/s", 10],
    ["60 mph to km/h", 96.56064],
  ])("%s", (q, v) => expect(r(q)).toBeCloseTo(v, 4));

  it("nhiệt độ (có độ lệch)", () => {
    expect(r("100f sang c")).toBeCloseTo(37.7778, 3);
    expect(r("0 c to f")).toBeCloseTo(32, 6);
    expect(r("100 c to k")).toBeCloseTo(373.15, 6);
    expect(r("-40 f to c")).toBeCloseTo(-40, 6);
    expect(r("300 k to °f")).toBeCloseTo(80.33, 2);
  });
  it("tiếng Việt", () => {
    expect(r("10 km sang dặm")).toBeCloseTo(6.2137, 3);
    expect(r("5 ký sang lb")).toBeCloseTo(11.0231, 3);
    expect(r("đổi 3 giờ ra phút")).toBeCloseTo(180, 6);
    expect(r("2 lít sang ml")).toBeCloseTo(2000, 6);
    expect(r("1 lạng sang gam")).toBeCloseTo(100, 6);
    expect(r("30 độ c sang độ f")).toBeCloseTo(86, 6);
    expect(r("1 tấn sang kg")).toBeCloseTo(1000, 6);
  });
  it("tách đúng dù 'in' là inch", () => {
    expect(r("5 in to cm")).toBeCloseTo(12.7, 6);
    expect(r("5 in in cm")).toBeCloseTo(12.7, 6);
    expect(r("12 in sang ft")).toBeCloseTo(1, 6);
  });
  it("dấu thập phân/nghìn", () => {
    expect(r("1,5 km to m")).toBeCloseTo(1500, 6);
    expect(r("1,500 m to km")).toBeCloseTo(1.5, 6);
    expect(r("1.500 m sang km")).toBeCloseTo(1.5, 6);
  });
  it("kết quả có chữ để hiển thị", () => {
    const c = convertUnits("10 km to mi")!;
    expect(c.category).toBe("length");
    expect(c.text).toBe("6.21371 mi");
    expect(c.line).toBe("10 km = 6.21371 mi");
  });
  it("không bắt nhầm", () => {
    for (const q of ["", "10 km", "km to mi", "chrome to edge", "10 km to kg", "5 apples to pears", "10 to 20", "claude fix 2 bugs in 3 files", "1 f to"]) expect(convertUnits(q), q).toBeNull();
  });
});

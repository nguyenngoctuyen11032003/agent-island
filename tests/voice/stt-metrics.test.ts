import { describe, expect, it } from "vitest";
import { cerCount, editDistance, normalizeVi, numberToVi, percentile, rate, stripDiacritics, sumCounts, termHit, termRecall, werCount, werCountNoTone } from "../../src/core/stt-metrics";

describe("stt-metrics: số → chữ", () => {
  // Dạng chuẩn (không có "lăm"/"mốt": chúng được gộp ở normalizeVi).
  it.each([[0, "không"], [5, "năm"], [10, "mười"], [11, "mười một"], [15, "mười năm"], [21, "hai mươi một"], [25, "hai mươi năm"], [100, "một trăm"], [105, "một trăm linh năm"], [250, "hai trăm năm mươi"], [1000, "một nghìn"], [2003, "hai nghìn không trăm linh ba"], [1_250_000, "một triệu hai trăm năm mươi nghìn"]])("%i", (n, w) => {
    expect(numberToVi(n)).toBe(w);
  });
});

describe("stt-metrics: chuẩn hoá", () => {
  it("bỏ dấu câu, chữ thường, gộp khoảng trắng", () => { expect(normalizeVi("  Xin   chào,  Bạn!  ")).toBe("xin chào bạn"); });
  it("chữ số và số bằng chữ là một", () => {
    expect(normalizeVi("Họp lúc 3 giờ chiều")).toBe(normalizeVi("họp lúc ba giờ chiều"));
    expect(normalizeVi("còn 45%")).toBe(normalizeVi("còn bốn mươi lăm phần trăm"));
    expect(normalizeVi("9h30")).toBe(normalizeVi("chín giờ ba mươi"));
    expect(normalizeVi("15:30")).toBe(normalizeVi("mười lăm giờ ba mươi"));
    expect(normalizeVi("ngày 20/12")).toBe(normalizeVi("ngày hai mươi tháng mười hai"));
    expect(normalizeVi("lên 1,5 lần")).toBe(normalizeVi("lên một phẩy năm lần"));
  });
  it("số điện thoại đọc từng chữ số", () => {
    expect(normalizeVi("gọi 0912 345 678")).toBe("gọi không chín một hai ba bốn năm sáu bảy tám");
  });
  it("biến thể vùng miền được gộp", () => {
    expect(normalizeVi("hai mươi mốt ngàn lẻ năm")).toBe(normalizeVi("hai mươi một nghìn linh năm"));
  });
  it("dấu thanh kiểu cũ/mới là một (hoà/hòa, thuỷ/thủy, khoẻ/khỏe, xoá/xóa)", () => {
    for (const [a, b] of [["hoá đơn", "hóa đơn"], ["thuỷ tiên", "thủy tiên"], ["khoẻ", "khỏe"], ["toà nhà", "tòa nhà"], ["xoá", "xóa"]]) expect(normalizeVi(a)).toBe(normalizeVi(b));
    expect(normalizeVi("hoá")).not.toBe(normalizeVi("hỏa")); // khác dấu thật thì vẫn khác
  });
  it("hàng nghìn kiểu Việt = đọc bằng chữ", () => {
    expect(normalizeVi("1. 250. 000 đồng")).toBe(normalizeVi("một triệu hai trăm năm mươi nghìn đồng"));
    expect(normalizeVi("giá 12.500 đồng")).toBe(normalizeVi("giá mười hai nghìn năm trăm đồng"));
  });
  it("bỏ dấu tiếng Việt", () => { expect(stripDiacritics("Đường Nguyễn Huệ")).toBe("Duong Nguyen Hue"); });
});

describe("stt-metrics: WER / CER", () => {
  it("editDistance cơ bản", () => {
    expect(editDistance(["a", "b", "c"], ["a", "c"])).toBe(1);
    expect(editDistance([], ["a"])).toBe(1);
    expect(editDistance("kitten".split(""), "sitting".split(""))).toBe(3);
  });
  it("giống hệt → 0; sai một từ trên bốn → 25%", () => {
    expect(rate(werCount("mở trình duyệt lên", "Mở trình duyệt lên."))).toBe(0);
    expect(rate(werCount("mở trình duyệt lên", "mở trình duyệt xuống"))).toBe(0.25);
  });
  it("sai dấu: WER có dấu tính lỗi, WER không dấu thì không", () => {
    expect(rate(werCount("nhắc tôi họp", "nhắc tôi hợp"))).toBeCloseTo(1 / 3);
    expect(rate(werCountNoTone("nhắc tôi họp", "nhắc tôi hợp"))).toBe(0);
  });
  it("số khác dạng viết vẫn khớp", () => { expect(rate(werCount("Hẹn lúc 3 giờ", "hẹn lúc ba giờ"))).toBe(0); });
  it("CER nhỏ hơn WER khi chỉ sai một ký tự", () => {
    const c = cerCount("nhắc tôi họp", "nhắc tôi hợp");
    expect(c.edits).toBe(1);
    expect(rate(c)).toBeLessThan(1 / 3);
  });
  it("gộp nhiều câu theo tổng, không theo trung bình tỉ lệ", () => {
    const t = sumCounts([werCount("một hai", "một hai"), werCount("a b c d e f g h", "a b c d e f g x")]);
    expect(t).toEqual({ edits: 1, refLen: 10 });
  });
});

describe("stt-metrics: từ khoá + phân vị", () => {
  it("từ khoá không phân biệt hoa thường và dấu", () => {
    expect(termHit("Claude", "nhờ claude xem")).toBe(true);
    expect(termHit("Thuỷ Tiên", "chị thuy tien")).toBe(true);
    expect(termHit("commit", "make call")).toBe(false);
    expect(termHit("git", "github")).toBe(false); // theo ranh giới từ
  });
  it("termRecall liệt kê từ mất", () => {
    expect(termRecall(["commit", "branch"], "hãy commit lên")).toEqual({ hit: 1, total: 2, missed: ["branch"] });
  });
  it("percentile nội suy", () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([10, 20], 0.5)).toBe(15);
    expect(percentile([], 0.95)).toBe(0);
  });
});

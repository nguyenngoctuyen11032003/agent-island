import { describe, expect, it } from "vitest";
import { normalizeViSpeech as n } from "../src/core/vi-speech";

describe("normalizeViSpeech: chữ → cách đọc tiếng Việt cho Piper (espeak-ng vi)", () => {
  it("bỏ emoji (espeak đọc 😊 thành 'mặt cười mắt cười')", () => {
    expect(n("Xong rồi 😊👍🏻!")).toBe("Xong rồi !");
    expect(n("Chúc mừng 🎉 nhé ❤️")).toBe("Chúc mừng nhé");
  });

  it("viết tắt: không đọc dấu chấm thành 'chấm'", () => {
    expect(n("Thời tiết TP.HCM hôm nay")).toBe("Thời tiết Thành phố Hồ Chí Minh hôm nay");
    expect(n("ở TP. Hà Nội")).toBe("ở thành phố Hà Nội");
    // Bộ tách câu có thể cắt ngay sau "TP." (dấu chấm + khoảng trắng).
    expect(n("Mình đang ở TP.")).toBe("Mình đang ở thành phố");
    expect(n("táo, cam, v.v.")).toBe("táo, cam, vân vân.");
    expect(n("VD: mở lịch")).toBe("ví dụ: mở lịch");
  });

  it("giờ: 14:30, 8h30, 08:00, 9h", () => {
    expect(n("Họp lúc 14:30.")).toBe("Họp lúc 14 giờ 30.");
    expect(n("lúc 8h30 sáng")).toBe("lúc 8 giờ 30 sáng");
    expect(n("từ 08:00 đến 09:05")).toBe("từ 8 giờ đến 9 giờ 5");
    expect(n("khoảng 9h nhé")).toBe("khoảng 9 giờ nhé");
  });

  it("ngày tháng: 16/12/2026, ngày 5/1", () => {
    expect(n("Hôm nay 16/12/2026.")).toBe("Hôm nay 16 tháng 12 năm 2026.");
    expect(n("hạn chót ngày 5/1")).toBe("hạn chót ngày 5 tháng 1");
    expect(n("Ngày 16-12-2026")).toBe("Ngày 16 tháng 12 năm 2026");
  });

  it("số thập phân kiểu Anh 2.5 → 2,5 (đọc 'phẩy'), không đụng hàng nghìn 1.250.000", () => {
    expect(n("tăng 2.5%")).toBe("tăng 2,5%");
    expect(n("1.250.000 đồng")).toBe("1.250.000 đồng");
    expect(n("bản 1.2.3")).toBe("bản 1.2.3");
  });

  it("khoảng số 3-4 ngày → 3 đến 4 ngày; số điện thoại không thành khoảng", () => {
    expect(n("mất 3-4 ngày")).toBe("mất 3 đến 4 ngày");
    expect(n("gọi 090-123-4567")).toBe("gọi 0 9 0 1, 2 3 4, 5 6 7");
  });

  it("ký hiệu: °C, ~, &, mũi tên", () => {
    expect(n("25°C")).toBe("25 độ C");
    expect(n("~5 phút")).toBe("khoảng 5 phút");
    expect(n("Q&A")).toBe("Q và A");
    expect(n("A → B, C -> D")).toBe("A sang B, C sang D");
  });

  it("đơn vị sau số đọc thành chữ", () => {
    expect(n("còn 120 GB, tệp 5MB")).toBe("còn 120 ghi ga bai, tệp 5 mê ga bai");
    expect(n("đi 3 km, nặng 2kg")).toBe("đi 3 ki lô mét, nặng 2 ki lô gam");
  });

  it("tên riêng tiếng Anh espeak đọc sai → phiên âm", () => {
    expect(n("Mở GitHub và Google Chrome")).toBe("Mở Gít hấp và Gu gồ Cờ rôm");
    expect(n("Hỏi ChatGPT hoặc dùng Claude Code")).toBe("Hỏi Chát Gi Pi Ti hoặc dùng Claude Cốt");
    expect(n("trên iPhone, nhắn Zalo")).toBe("trên Ai phôn, nhắn Da lô");
    // Không thay giữa từ: "Codex" vẫn là Codex.
    expect(n("Codex")).toBe("Codex");
  });

  it("số điện thoại đọc từng chữ số theo nhóm (không đọc thành 'chín trăm triệu…')", () => {
    expect(n("Gọi 0901234567 nhé")).toBe("Gọi 0 9 0 1, 2 3 4, 5 6 7 nhé");
    expect(n("số 0901 234 567.")).toBe("số 0 9 0 1, 2 3 4, 5 6 7.");
    expect(n("số 0901.234.567")).toBe("số 0 9 0 1, 2 3 4, 5 6 7");
    expect(n("+84 901 234 567")).toBe("cộng 8 4, 9 0 1, 2 3 4, 5 6 7");
    // Số tiền / số thường không bị coi là điện thoại.
    expect(n("1.250.000 đồng")).toBe("1.250.000 đồng");
  });

  it("tiền: đ, ₫, VND, k, tr, USD, $", () => {
    expect(n("Giá 50.000đ")).toBe("Giá 50.000 đồng");
    expect(n("10₫ và 30.000 VND")).toBe("10 đồng và 30.000 đồng");
    expect(n("50k, 5tr")).toBe("50 nghìn, 5 triệu");
    expect(n("100 USD hoặc $20")).toBe("100 đô la hoặc 20 đô la");
    // "đ" đứng riêng không phải sau số thì giữ nguyên.
    expect(n("đi đâu đ")).toBe("đi đâu đ");
  });

  it("viết tắt hành chính, học vị", () => {
    expect(n("Q.1, Q. 3")).toBe("quận 1, quận 3");
    expect(n("SĐT của tôi, ĐT bàn")).toBe("số điện thoại của tôi, điện thoại bàn");
    expect(n("PGS.TS Nguyễn An, ThS. Lê Bình, TS. Trần Chi")).toBe("phó giáo sư tiến sĩ Nguyễn An, thạc sĩ Lê Bình, tiến sĩ Trần Chi");
  });

  it("dấu âm/dương và 'x lần'", () => {
    expect(n("Nhiệt độ -5 độ, -3°C")).toBe("Nhiệt độ âm 5 độ, âm 3 độ C");
    expect(n("+3 điểm")).toBe("cộng 3 điểm");
    expect(n("nhanh hơn 10x")).toBe("nhanh hơn 10 lần");
  });

  it("số phiên bản giữ dấu chấm (đọc 'ba chấm không', không đổi thành phẩy)", () => {
    expect(n("phiên bản 3.0")).toBe("phiên bản 3.0");
    expect(n("bản 2.1 và v1.5")).toBe("bản 2.1 và v1.5");
    expect(n("tăng 2.5%")).toBe("tăng 2,5%");
  });

  it("chuẩn hoá Unicode về dạng dựng sẵn (NFC)", () => {
    const nfd = "Tiếng Việt".normalize("NFD");
    expect(n(nfd)).toBe("Tiếng Việt");
  });

  it("câu bình thường giữ nguyên", () => {
    const s = "Bạn có 3 cuộc họp trong chiều nay, cuộc đầu tiên bắt đầu sau 15 phút.";
    expect(n(s)).toBe(s);
  });
});

import { describe, expect, it } from "vitest";
import { polishTranscript } from "../../src/core/stt-post";

describe("polishTranscript: thương hiệu và viết tắt", () => {
  it("chuẩn hoa/thường", () => {
    expect(polishTranscript("nhờ claude và codex xem github")).toBe("Nhờ Claude và Codex xem GitHub");
    expect(polishTranscript("Mở vs code lên")).toBe("Mở VS Code lên");
    expect(polishTranscript("gọi api rồi mở visual studio code")).toBe("Gọi API rồi mở Visual Studio Code");
    expect(polishTranscript("cpu và ram đang cao")).toBe("CPU và RAM đang cao");
  });
  it("không đụng chữ chứa trong từ khác (ranh giới từ có dấu)", () => {
    expect(polishTranscript("ramen apiary cpuxyz")).toBe("Ramen apiary cpuxyz");
    expect(polishTranscript("ơi tram ngắm")).toBe("Ơi tram ngắm");
  });
});

describe("polishTranscript: phiên âm quen thuộc", () => {
  it.each([
    ["nhờ cờ lốt xem lại", "Nhờ Claude xem lại"],
    ["hỏi cô đếch xem", "Hỏi Codex xem"],
    ["đẩy lên gít hấp", "Đẩy lên GitHub"],
    ["hãy com mít code", "Hãy commit code"],
    ["tạo pun rờ két", "Tạo pull request"],
    ["mở cloud code", "Mở Claude Code"],
  ])("%s", (a, b) => { expect(polishTranscript(a)).toBe(b); });
  it("câu tiếng Việt thường KHÔNG bị đổi (trừ viết hoa đầu câu)", () => {
    const ok = [
      "Hôm nay trời nắng đẹp", "Cho tôi một cốc cà phê", "Chúng ta đi ăn cơm nhé", "Mở cờ lê giúp tôi", "Anh ấy mua hộp sữa tươi",
      "Cái cốt truyện này hay quá", "Cô đã đến chưa", "Giá hôm nay là mười nghìn", "Lốt xe bị hỏng", "Pin điện thoại còn bao nhiêu",
      "Nhắc tôi họp lúc ba giờ chiều", "Tóm tắt email chưa đọc", "Chạy kiểm thử cho tôi", "Ghi chú hạn chót thứ sáu",
    ];
    for (const s of ok) expect(polishTranscript(s)).toBe(s);
  });
  it("tiếng Anh (vi:false) không chạy bảng phiên âm", () => {
    expect(polishTranscript("clod is fine", { vi: false })).toBe("Clod is fine");
  });
});

describe("polishTranscript: lỗi nghe nhầm chỉ sửa khi ngữ cảnh là mã nguồn", () => {
  it.each([
    ["mật vào main", "Merge vào main"],
    ["mớt sang master giúp tôi", "Merge sang master giúp tôi"],
    ["mẹc vào nhánh này", "Merge vào nhánh này"],
    ["comment code rồi mật vào main", "Commit code rồi merge vào main"],
    ["comment rồi push lên", "Commit rồi push lên"],
    ["comment vào main", "Commit vào main"],
    ["đưa comment xong, push lên", "Đưa commit xong, push lên"],
    ["dọn worksheet của nhánh cũ", "Dọn worktree của nhánh cũ"],
    ["merge xong thì xoá worksheet", "Merge xong thì xoá worktree"],
    ["tạo worktreet mới", "Tạo worktree mới"],
  ])("%s", (a, b) => { expect(polishTranscript(a)).toBe(b); });
  it("từ thật trong câu thường giữ nguyên", () => {
    const ok = [
      "Thêm bảo mật vào nhánh main", "Đưa bí mật vào main là sai", "Rót mật vào nhánh cây", "Mật khẩu vào máy là gì",
      "Mở worksheet doanh thu", "Gửi worksheet cho chi nhánh Hà Nội", "Merge các worksheet trong Excel",
      "Comment dòng này giúp tôi", "Comment code này đi", "Thêm comment vào main", "Đọc comment rồi push", "Trả lời comment rồi push",
      "Sửa theo comment rồi push", "Viết comment vào nhánh này", "Comment vào main.py", "Comment vào main function", "Có ai comment bài của tôi không",
    ];
    for (const s of ok) expect(polishTranscript(s), s).toBe(s);
  });
  it("tiếng Anh (vi:false) không chạy", () => { expect(polishTranscript("Comment then push", { vi: false })).toBe("Comment then push"); });
});

describe("polishTranscript: số, lặp, hoa đầu câu", () => {
  it("dấu ngăn nghìn bị chèn khoảng trắng", () => {
    expect(polishTranscript("Hoá đơn này là 1. 250. 000 đồng.")).toBe("Hoá đơn này là 1.250.000 đồng.");
    expect(polishTranscript("Câu 1. Mười hai")).toBe("Câu 1. Mười hai"); // không phải số nghìn
  });
  it("cụm từ lặp liền ≥ 3 lần gộp lại; lặp 2 lần là lời nói thật", () => {
    expect(polishTranscript("cảm ơn bạn cảm ơn bạn cảm ơn bạn cảm ơn bạn")).toBe("Cảm ơn bạn");
    expect(polishTranscript("Nhắc tôi nhắc tôi đi")).toBe("Nhắc tôi nhắc tôi đi");
  });
  it("rỗng giữ rỗng; viết hoa chữ đầu", () => {
    expect(polishTranscript("")).toBe("");
    expect(polishTranscript("đẩy code lên")).toBe("Đẩy code lên");
  });
});

import { describe, expect, it } from "vitest";
import { fold, parseLauncherTask, parseQuickTask, stripTaskPrefix } from "../../src/core/task-quick";

// Thứ năm 17/12/2026 10:00 giờ địa phương.
const NOW = new Date(2026, 11, 17, 10, 0, 0).getTime();
const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const p = (s: string, now = NOW) => parseQuickTask(s, now)!;

describe("tiền tố t", () => {
  it("nhận 't <nội dung>' không phân biệt hoa thường, từ chối khi thiếu nội dung hoặc dính liền", () => {
    expect(stripTaskPrefix("t mua sữa")).toBe("mua sữa");
    expect(stripTaskPrefix("T  mua sữa")).toBe("mua sữa");
    expect(stripTaskPrefix("t")).toBeNull();
    expect(stripTaskPrefix("t ")).toBeNull();
    expect(stripTaskPrefix("tmua")).toBeNull();
    expect(stripTaskPrefix("note mua")).toBeNull();
    expect(parseLauncherTask("n mua sữa", NOW)).toBeNull();
    expect(parseLauncherTask("t mua sữa ngày mai", NOW)).toEqual({ title: "mua sữa", due: at(2026, 12, 18), hasTime: false });
  });
});

describe("fold giữ nguyên độ dài", () => {
  it("bỏ dấu tiếng Việt, đ → d, chữ thường", () => {
    const s = "Đặt vé ngày mai, 5 giờ chiều 😀 ÀẾ";
    expect(fold(s)).toHaveLength(s.length);
    expect(fold(s)).toBe("dat ve ngay mai, 5 gio chieu 😀 ae");
  });
});

describe("tiếng Việt", () => {
  it("t mua sữa ngày mai → hạn nửa đêm ngày mai", () => {
    expect(p("mua sữa ngày mai")).toEqual({ title: "mua sữa", due: at(2026, 12, 18), hasTime: false });
  });
  it("t gửi báo cáo 17h → hôm nay 17:00 (còn ở tương lai)", () => {
    expect(p("gửi báo cáo 17h")).toEqual({ title: "gửi báo cáo", due: at(2026, 12, 17, 17), hasTime: true });
  });
  it("giờ đã qua trong ngày → ngày mai", () => {
    expect(p("gửi báo cáo 9h").due).toBe(at(2026, 12, 18, 9));
    expect(p("gửi báo cáo 10h").due).toBe(at(2026, 12, 18, 10)); // đúng 10:00 coi như đã qua
  });
  it("từ nối đứng trước ngày/giờ bị bỏ", () => {
    expect(p("nộp bài vào lúc 17h30")).toEqual({ title: "nộp bài", due: at(2026, 12, 17, 17, 30), hasTime: true });
    expect(p("nộp bài trước 17:30 ngày mai")).toMatchObject({ title: "nộp bài", due: at(2026, 12, 18, 17, 30) });
  });
  it("giờ kèm buổi: 5 giờ chiều, 3 giờ chiều mai, 11 giờ đêm, 12 giờ trưa", () => {
    expect(p("họp nhóm 5 giờ chiều").due).toBe(at(2026, 12, 17, 17));
    expect(p("họp nhóm 3 giờ chiều mai")).toMatchObject({ title: "họp nhóm", due: at(2026, 12, 18, 15) });
    expect(p("5 giờ chiều mai gọi khách")).toMatchObject({ title: "gọi khách", due: at(2026, 12, 18, 17) });
    expect(p("ngủ 11 giờ đêm").due).toBe(at(2026, 12, 17, 23));
    expect(p("ăn 12 giờ trưa").due).toBe(at(2026, 12, 17, 12));
    expect(p("ăn 5 giờ rưỡi chiều").due).toBe(at(2026, 12, 17, 17, 30));
  });
  it("buổi + nay/mai không giờ → giờ mặc định", () => {
    expect(p("gọi mẹ tối nay")).toEqual({ title: "gọi mẹ", due: at(2026, 12, 17, 20), hasTime: true });
    expect(p("tập gym sáng mai")).toMatchObject({ title: "tập gym", due: at(2026, 12, 18, 9) });
    expect(p("tập gym sáng mai 6h")).toMatchObject({ title: "tập gym", due: at(2026, 12, 18, 6) });
  });
  it("'mai' đứng sát giờ, nhưng KHÔNG nhận 'mai' đơn lẻ (tên người)", () => {
    expect(p("gọi 17h mai")).toMatchObject({ title: "gọi", due: at(2026, 12, 18, 17) });
    expect(p("mai 17h gọi")).toMatchObject({ title: "gọi", due: at(2026, 12, 18, 17) });
    expect(p("gọi cô Mai")).toEqual({ title: "gọi cô Mai" });
    expect(p("nhắn mai")).toEqual({ title: "nhắn mai" });
  });
  it("hôm nay, ngày kia, ngày mốt", () => {
    expect(p("nộp thuế hôm nay").due).toBe(at(2026, 12, 17));
    expect(p("nộp thuế ngày kia").due).toBe(at(2026, 12, 19));
    expect(p("nộp thuế ngày mốt").due).toBe(at(2026, 12, 19));
  });
  it("thứ trong tuần: lần kế tiếp (không tính hôm nay), 'tuần sau' = tuần kế", () => {
    expect(p("đi khám thứ hai").due).toBe(at(2026, 12, 21));
    expect(p("đi khám thứ 6").due).toBe(at(2026, 12, 18));
    expect(p("đi khám thứ năm").due).toBe(at(2026, 12, 24)); // hôm nay là thứ năm → tuần sau
    expect(p("đi khám chủ nhật").due).toBe(at(2026, 12, 20));
    expect(p("đi khám thứ tư tuần sau").due).toBe(at(2026, 12, 23));
    expect(p("đi khám thứ hai tuần sau").due).toBe(at(2026, 12, 21));
    expect(p("đi khám thứ bảy tuần này").due).toBe(at(2026, 12, 19));
  });
  it("tuần sau, cuối tuần", () => {
    expect(p("lên kế hoạch tuần sau")).toMatchObject({ title: "lên kế hoạch", due: at(2026, 12, 21) });
    expect(p("dọn nhà cuối tuần").due).toBe(at(2026, 12, 19));
  });
  it("ngày cụ thể: ngày 25, ngày 5 (đã qua → tháng sau), 25/12, 5/1 (qua năm), 25/12/2027, ISO", () => {
    expect(p("nộp bài ngày 25").due).toBe(at(2026, 12, 25));
    expect(p("nộp bài ngày 5").due).toBe(at(2027, 1, 5));
    expect(p("mua quà 25/12")).toMatchObject({ title: "mua quà", due: at(2026, 12, 25) });
    expect(p("mua quà 5/1").due).toBe(at(2027, 1, 5));
    expect(p("mua quà 25/12/2027").due).toBe(at(2027, 12, 25));
    expect(p("mua quà 2027-01-31").due).toBe(at(2027, 1, 31));
    expect(p("mua quà 25 tháng 12 lúc 9h").due).toBe(at(2026, 12, 25, 9));
    expect(p("mua quà ngày 25 tháng 12").due).toBe(at(2026, 12, 25));
  });
  it("ngày không tồn tại → không hạn, cả câu là tiêu đề", () => {
    expect(p("tính 31/2")).toEqual({ title: "tính 31/2" });
    expect(p("việc ngày 31/04")).toEqual({ title: "việc ngày 31/04" });
  });
  it("tương đối: sau 3 ngày, 2 ngày nữa, sau 2 giờ, sau 1 tuần", () => {
    expect(p("tưới cây sau 3 ngày")).toMatchObject({ title: "tưới cây", due: at(2026, 12, 20), hasTime: false });
    expect(p("tưới cây 2 ngày nữa").due).toBe(at(2026, 12, 19));
    expect(p("tưới cây sau 2 giờ")).toMatchObject({ title: "tưới cây", due: at(2026, 12, 17, 12), hasTime: true });
    expect(p("tưới cây sau 30 phút").due).toBe(at(2026, 12, 17, 10, 30));
    expect(p("tưới cây sau 1 tuần").due).toBe(at(2026, 12, 24));
  });
  it("không dấu vẫn hiểu", () => {
    expect(p("mua sua ngay mai 5 gio chieu")).toMatchObject({ title: "mua sua", due: at(2026, 12, 18, 17) });
    expect(p("hop thu hai tuan sau")).toMatchObject({ title: "hop", due: at(2026, 12, 21) });
  });
  it("5g đơn lẻ là 5 gam, không phải giờ; 5g30 là giờ", () => {
    expect(p("mua 5g nghệ")).toEqual({ title: "mua 5g nghệ" });
    expect(p("họp 5g30 chiều").due).toBe(at(2026, 12, 17, 17, 30));
  });
});

describe("tiếng Anh", () => {
  it("tomorrow / tomorrow 5pm / today 3:30 pm", () => {
    expect(p("buy milk tomorrow")).toEqual({ title: "buy milk", due: at(2026, 12, 18), hasTime: false });
    expect(p("call mom tomorrow 5pm")).toMatchObject({ title: "call mom", due: at(2026, 12, 18, 17), hasTime: true });
    expect(p("call mom at 5:30 pm")).toMatchObject({ title: "call mom", due: at(2026, 12, 17, 17, 30) });
    expect(p("standup 9am").due).toBe(at(2026, 12, 18, 9));
    expect(p("lunch 12pm").due).toBe(at(2026, 12, 17, 12));
    expect(p("midnight snack 12am").due).toBe(at(2026, 12, 18, 0));
  });
  it("tonight, this evening, tomorrow morning", () => {
    expect(p("pay rent tonight")).toMatchObject({ title: "pay rent", due: at(2026, 12, 17, 20) });
    expect(p("pay rent tomorrow morning")).toMatchObject({ title: "pay rent", due: at(2026, 12, 18, 9) });
    expect(p("run this evening").due).toBe(at(2026, 12, 17, 20));
  });
  it("weekday, next week, month names, in N days/hours", () => {
    expect(p("report on friday").due).toBe(at(2026, 12, 18));
    expect(p("report Monday 9am")).toMatchObject({ title: "report", due: at(2026, 12, 21, 9) });
    expect(p("plan next week").due).toBe(at(2026, 12, 21));
    expect(p("send card dec 24").due).toBe(at(2026, 12, 24));
    expect(p("send card 24 December").due).toBe(at(2026, 12, 24));
    expect(p("send card jan 3rd").due).toBe(at(2027, 1, 3));
    expect(p("water plants in 3 days").due).toBe(at(2026, 12, 20));
    expect(p("water plants in 2 hours").due).toBe(at(2026, 12, 17, 12));
    expect(p("water plants in 45 min").due).toBe(at(2026, 12, 17, 10, 45));
  });
});

describe("cạnh", () => {
  it("không có hạn: cả câu là tiêu đề", () => {
    expect(p("mua 2 cái bút")).toEqual({ title: "mua 2 cái bút" });
    expect(p("buy milk")).toEqual({ title: "buy milk" });
  });
  it("chỉ có hạn, không tiêu đề → cả câu là tiêu đề, không hạn", () => {
    expect(p("ngày mai")).toEqual({ title: "ngày mai" });
    expect(p("17h")).toEqual({ title: "17h" });
  });
  it("rỗng/khoảng trắng → null", () => {
    expect(parseQuickTask("", NOW)).toBeNull();
    expect(parseQuickTask("   ", NOW)).toBeNull();
  });
  it("giờ không hợp lệ không thành hạn", () => {
    expect(p("việc 25h")).toEqual({ title: "việc 25h" });
    expect(p("việc 17:75")).toEqual({ title: "việc 17:75" });
  });
  it("tiêu đề được cắt ở 200 ký tự và ký tự điều khiển bị bỏ", () => {
    expect(p("a".repeat(500) + " ngày mai").title.length).toBeLessThanOrEqual(200);
    expect(p("mua\u0000 sữa\tngày mai").title).toBe("mua sữa");
  });
  it("dấu câu thừa ở hai đầu bị bỏ", () => {
    expect(p("mua sữa, ngày mai.").title).toBe("mua sữa");
    expect(p("ngày mai: mua sữa").title).toBe("mua sữa");
  });
  it("chuyển giờ mùa hè không làm lệch ngày (so theo ngày lịch địa phương)", () => {
    const d = p("việc 25/12", new Date(2026, 2, 28, 10).getTime()).due!;
    expect(new Date(d).getDate()).toBe(25);
    expect(new Date(d).getHours()).toBe(0);
  });
});

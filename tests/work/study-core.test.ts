import { describe, expect, it } from "vitest";
import {
  addFocus, countDue, dayKey, deadlinesFrom, extractCards, focusBySubject, gradeCard, hashText, isNew, newCard, pickNext, pruneFocus,
  isDeadlineTitle, matchSubject, RELEARN_MS, MAX_Q_CHARS,
} from "../../src/core/ent-study";
import type { DeadlineItem, Flashcard, StudySubject } from "../../src/core/ent-types";

const DAY = 86_400_000;
const NOW = new Date(2026, 5, 10, 12, 0, 0).getTime();

describe("SM-2 rút gọn: gradeCard", () => {
  const fresh = () => newCard("Q", "A");
  it("thẻ mới: isNew, due 0, ease 2.5", () => {
    const c = fresh();
    expect(isNew(c)).toBe(true);
    expect(c).toMatchObject({ due: 0, interval: 0, reps: 0, ease: 2.5 });
  });
  it("được liên tiếp: 1 ngày → 3 ngày → × ease", () => {
    let c = gradeCard(fresh(), 2, NOW);
    expect(c).toMatchObject({ interval: 1, reps: 1, due: NOW + DAY });
    c = gradeCard(c, 2, NOW + DAY);
    expect(c).toMatchObject({ interval: 3, reps: 2 });
    c = gradeCard(c, 2, NOW + 4 * DAY);
    expect(c.interval).toBe(7.5);
    expect(c.reps).toBe(3);
    expect(isNew(c)).toBe(false);
  });
  it("dễ tăng ease và đi nhanh hơn; khó giảm ease", () => {
    let c = gradeCard(fresh(), 3, NOW);
    expect(c).toMatchObject({ interval: 3, ease: 2.65 });
    c = gradeCard(c, 3, NOW);
    expect(c.interval).toBe(6);
    const h = gradeCard(fresh(), 1, NOW);
    expect(h).toMatchObject({ interval: 1, ease: 2.35 });
    expect(gradeCard(gradeCard(h, 2, NOW), 1, NOW).interval).toBeGreaterThanOrEqual(1);
  });
  it("quên: về đầu, ease giảm (sàn 1.3), hỏi lại sau 10 phút, không còn là thẻ mới", () => {
    let c = gradeCard(gradeCard(gradeCard(fresh(), 3, NOW), 3, NOW), 3, NOW);
    const f = gradeCard(c, 0, NOW);
    expect(f).toMatchObject({ reps: 0, interval: 0, due: NOW + RELEARN_MS });
    expect(f.ease).toBeLessThan(c.ease);
    expect(isNew(f)).toBe(false);
    c = { ...c, ease: 1.35 };
    expect(gradeCard(c, 0, NOW).ease).toBe(1.3);
  });
  it("ease nằm trong 1.3..3 và khoảng ≤ 365 ngày", () => {
    let c: Flashcard = { ...fresh(), reps: 5, interval: 300, ease: 3, due: 1 };
    c = gradeCard(c, 3, NOW);
    expect(c.ease).toBe(3);
    expect(c.interval).toBe(365);
  });
  it("không sửa thẻ cũ; grade sai thì ném lỗi", () => {
    const c = fresh();
    gradeCard(c, 2, NOW);
    expect(c.reps).toBe(0);
    expect(() => gradeCard(c, 4, NOW)).toThrow(RangeError);
    expect(() => gradeCard(c, 1.5, NOW)).toThrow(RangeError);
    expect(() => gradeCard(c, -1, NOW)).toThrow(RangeError);
  });
  it("dữ liệu bẩn (ease NaN) vẫn chấm được", () => {
    const c = gradeCard({ ...fresh(), ease: NaN, interval: NaN, reps: 2, due: 1 }, 2, NOW);
    expect(Number.isFinite(c.interval) && Number.isFinite(c.ease)).toBe(true);
  });
});

describe("pickNext / countDue", () => {
  const mk = (id: string, over: Partial<Flashcard> = {}): Flashcard => ({ ...newCard(id, id, { id }), ...over });
  const reviewed = (id: string, due: number, subject?: string) => mk(id, { reps: 2, interval: 3, due, subject });

  it("thẻ đến hạn trước (quá hạn lâu nhất trước), rồi thẻ mới theo thứ tự", () => {
    const cards = [mk("n1"), reviewed("d2", NOW - 1000), reviewed("d1", NOW - 5000), reviewed("future", NOW + 1000), mk("n2")];
    expect(pickNext(cards, NOW)?.id).toBe("d1");
    expect(pickNext(cards.filter((c) => c.id !== "d1"), NOW)?.id).toBe("d2");
    expect(pickNext(cards.filter((c) => !c.id.startsWith("d")), NOW)?.id).toBe("n1");
  });
  it("giới hạn thẻ mới mỗi ngày", () => {
    const cards = [mk("n1")];
    expect(pickNext(cards, NOW, { maxNew: 2, newToday: 1 })?.id).toBe("n1");
    expect(pickNext(cards, NOW, { maxNew: 2, newToday: 2 })).toBeNull();
    expect(pickNext([], NOW)).toBeNull();
  });
  it("thẻ đến hạn vẫn ra dù hết hạn mức thẻ mới", () => {
    expect(pickNext([mk("n"), reviewed("d", NOW)], NOW, { maxNew: 0 })?.id).toBe("d");
  });
  it("lọc theo môn", () => {
    const cards = [reviewed("a", NOW - 1, "toan"), reviewed("b", NOW - 2, "ly")];
    expect(pickNext(cards, NOW, { subject: "toan" })?.id).toBe("a");
    expect(pickNext(cards, NOW, { subject: "hoa" })).toBeNull();
  });
  it("countDue tính thẻ mới trong hạn mức", () => {
    const cards = [mk("n1"), mk("n2"), mk("n3"), reviewed("d", NOW - 1), reviewed("f", NOW + 5)];
    expect(countDue(cards, NOW, { maxNew: 2 })).toBe(3);
    expect(countDue(cards, NOW, { maxNew: 2, newToday: 1 })).toBe(2);
    expect(countDue(cards, NOW, { maxNew: 2, newToday: 5 })).toBe(1);
  });
});

describe("extractCards", () => {
  it("nhận hỏi :: đáp, bỏ ký hiệu danh sách/trích dẫn/đánh số", () => {
    const r = extractCards("Thủ đô Việt Nam :: Hà Nội\n- 2+2 bằng :: 4\n> * Mặt trời mọc hướng :: Đông\n1. Có :: dấu cách  nhiều", "a.md");
    expect(r.map((c) => [c.q, c.a])).toEqual([["Thủ đô Việt Nam", "Hà Nội"], ["2+2 bằng", "4"], ["Mặt trời mọc hướng", "Đông"], ["Có", "dấu cách nhiều"]]);
    expect(r[0].src).toBe("a.md");
  });
  it("Q:: A: tách ở :: đầu tiên có khoảng trắng phía sau", () => {
    const r = extractCards("Q:: A\nHPV là gì:: virus u nhú\nstd::string là kiểu chuỗi", "n.md");
    expect(r.map((c) => [c.q, c.a])).toEqual([["Q", "A"], ["HPV là gì", "virus u nhú"]]);
  });
  it("Q: ... A: ... trên hai dòng liền (kể cả Hỏi/Đáp, in đậm, gạch đầu dòng)", () => {
    const md = ["Q: Thủ đô Pháp?", "A: Paris", "", "- **Hỏi:** 1+1", "- **Đáp:** 2", "Q: Câu bị bỏ lửng", "", "A: không liền kề", "Hỏi: x", "Đáp: y"].join("\n");
    const r = extractCards(md, "n.md");
    expect(r.map((c) => [c.q, c.a])).toEqual([["Thủ đô Pháp?", "Paris"], ["1+1", "2"], ["x", "y"]]);
  });
  it("{{cloze}} và {{c1::cloze}} thành hỏi có chỗ trống", () => {
    const r = extractCards("Thủ đô nước Pháp là {{Paris}}.\nNước {{c1::Nhật}} có núi {{c2::Phú Sĩ}}", "n.md");
    expect(r[0]).toMatchObject({ q: "Thủ đô nước Pháp là […].", a: "Paris" });
    expect(r[1]).toMatchObject({ q: "Nước […] có núi […]", a: "Nhật, Phú Sĩ" });
  });
  it("bỏ khối code (``` và ~~~) và front matter", () => {
    const md = ["---", "title: x :: y", "---", "```js", "a :: b", "```", "~~~", "c :: d", "~~~", "ngoài :: trong"].join("\n");
    expect(extractCards(md, "n.md").map((c) => c.q)).toEqual(["ngoài"]);
  });
  it("bỏ trùng theo nội dung (không phân biệt hoa/thường và dấu) và có id ổn định", () => {
    const r = extractCards("Hà Nội :: thủ đô\nha noi :: THU DO\nHà Nội :: thủ đô", "n.md");
    expect(r).toHaveLength(1);
    expect(extractCards("Hà Nội :: thủ đô", "khác.md")[0].id).toBe(r[0].id);
  });
  it("giới hạn độ dài và số thẻ", () => {
    const long = "x".repeat(MAX_Q_CHARS + 1);
    expect(extractCards(`${long} :: a\nok :: b`, "n.md").map((c) => c.q)).toEqual(["ok"]);
    expect(extractCards(`q :: ${"y".repeat(601)}`, "n.md")).toEqual([]);
    const many = Array.from({ length: 50 }, (_, i) => `q${i} :: a${i}`).join("\n");
    expect(extractCards(many, "n.md", 7)).toHaveLength(7);
  });
  it("bỏ dòng thường, dòng thiếu một vế, CRLF và BOM vẫn đọc được", () => {
    const md = "\uFEFFchỉ là văn bản\r\nthiếu đáp ::\r\n:: thiếu hỏi\r\nlà gì :: cái này\r\n";
    expect(extractCards(md, "n.md").map((c) => c.q)).toEqual(["là gì"]);
  });
  it("hashText ổn định và khác nhau", () => {
    expect(hashText("a")).toBe(hashText("a"));
    expect(hashText("a")).not.toBe(hashText("b"));
  });
});

describe("deadlinesFrom", () => {
  const subjects: StudySubject[] = [{ id: "toan", name: "Toán rời rạc", color: "#fff" }, { id: "ly", name: "Vật lý", color: "#000" }, { id: "ly2", name: "Vật lý đại cương", color: "#111" }];
  const cal = (key: string, title: string, start: number, extra: object = {}) => ({ key, title, start, ...extra });

  it("chọn mục có từ khóa (không phân biệt hoa/thường, dấu), bỏ mục khác", () => {
    const items = [
      cal("1", "Hạn nộp bài Toán rời rạc", NOW + 2 * DAY),
      cal("2", "Họp nhóm", NOW + DAY),
      cal("3", "Assignment 3 due", NOW + 3 * DAY),
      cal("4", "DEADLINE báo cáo", NOW + 4 * DAY),
      cal("5", "Nop bai tap lon", NOW + 5 * DAY),
      cal("6", "Overdue invoice", NOW + 6 * DAY),
    ];
    expect(deadlinesFrom(items, [], NOW, subjects).map((d) => d.key)).toEqual(["1", "3", "4", "5"]);
    expect(isDeadlineTitle("Residue")).toBe(false);
    expect(isDeadlineTitle("Bài tập tuần 3")).toBe(true);
  });
  it("gắn môn theo tên trong tiêu đề (tên dài nhất thắng), mục thủ công giữ môn của người dùng", () => {
    const manual: DeadlineItem[] = [{ key: "m1", title: "Nộp báo cáo", at: NOW + DAY, subject: "toan", fromCalendar: false }];
    const r = deadlinesFrom([cal("1", "Deadline Vật lý đại cương", NOW + 2 * DAY), cal("2", "due lab Vat ly", NOW + 3 * DAY)], manual, NOW, subjects);
    expect(r.find((d) => d.key === "m1")).toMatchObject({ subject: "toan", fromCalendar: false });
    expect(r.find((d) => d.key === "1")?.subject).toBe("ly2");
    expect(r.find((d) => d.key === "2")?.subject).toBe("ly");
    expect(matchSubject("không liên quan", subjects)).toBeUndefined();
  });
  it("sắp tăng dần theo thời điểm, loại trùng khóa, bỏ quá hạn và quá xa", () => {
    const manual: DeadlineItem[] = [
      { key: "m1", title: "Nộp A", at: NOW + 5 * DAY, fromCalendar: false },
      { key: "m2", title: "Nộp cũ", at: NOW - 1, fromCalendar: false },
      { key: "m3", title: "Xa", at: NOW + 500 * DAY, fromCalendar: false },
    ];
    const r = deadlinesFrom([cal("c", "Due B", NOW + DAY), cal("m1", "Due trùng khóa", NOW + 9 * DAY), cal("old", "due cũ", NOW - DAY)], manual, NOW, []);
    expect(r.map((d) => d.key)).toEqual(["c", "m1"]);
    expect(r[1].title).toBe("Nộp A");
    expect(r[0].fromCalendar).toBe(true);
    expect("subject" in r[0]).toBe(false);
    expect(deadlinesFrom([cal("old", "due cũ", NOW - DAY)], [], NOW, [], { overdueGraceMs: 2 * DAY })).toHaveLength(1);
  });
  it("mục cả ngày tính hết ngày (end − 1); giới hạn số mục", () => {
    const day0 = new Date(2026, 5, 10).getTime();
    const r = deadlinesFrom([cal("a", "Hạn nộp hôm nay", day0, { allDay: true, end: day0 + DAY })], [], NOW);
    expect(r).toHaveLength(1);
    expect(r[0].at).toBe(day0 + DAY - 1);
    const many = Array.from({ length: 50 }, (_, i) => cal(`k${i}`, "due", NOW + (i + 1) * 1000));
    expect(deadlinesFrom(many, [], NOW, [], { max: 5 })).toHaveLength(5);
  });
});

describe("thời gian tập trung theo môn", () => {
  it("cộng dồn theo ngày và môn; bỏ qua không môn / ms sai; bất biến", () => {
    const l0 = {};
    const l1 = addFocus(l0, NOW, "toan", 25 * 60_000);
    const l2 = addFocus(l1, NOW + 1000, "toan", 5 * 60_000);
    const l3 = addFocus(l2, NOW, "ly", 1000);
    expect(l0).toEqual({});
    expect(focusBySubject(l3, NOW)).toEqual({ toan: 30 * 60_000, ly: 1000 });
    expect(addFocus(l3, NOW, undefined, 99)).toBe(l3);
    expect(addFocus(l3, NOW, "toan", NaN)).toBe(l3);
    expect(addFocus(l3, NOW, "toan", -5)).toBe(l3);
  });
  it("tách theo ngày, kẹp phiên 24 giờ, dọn ngày cũ", () => {
    let l = addFocus({}, NOW, "toan", 1000);
    l = addFocus(l, NOW - 100 * DAY, "toan", 2000);
    l = addFocus(l, NOW + DAY, "toan", 99 * DAY);
    expect(focusBySubject(l, NOW)).toEqual({ toan: 1000 });
    expect(focusBySubject(l, NOW + DAY)).toEqual({ toan: DAY });
    const p = pruneFocus(l, NOW, 90);
    expect(Object.keys(p)).toContain(dayKey(NOW));
    expect(Object.keys(p)).not.toContain(dayKey(NOW - 100 * DAY));
    expect(focusBySubject({}, NOW)).toEqual({});
  });
});

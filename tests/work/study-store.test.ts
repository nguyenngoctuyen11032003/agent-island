import * as nodeFs from "node:fs";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  IMPORT_MAX_FILES, IMPORT_MAX_FILE_BYTES, MAX_CARDS, MAX_STORE_BYTES, STUDY_FILE, createStudyService, openStudyStore, sanitizeData, type StudyFs,
} from "../../src/main/study/store";

const DAY = 86_400_000;
const T0 = new Date(2026, 5, 10, 12, 0, 0).getTime();
let root: string, dir: string, notes: string, clock: number;
const now = () => clock;
const subj = (id: string, name = id) => ({ id, name, color: "#4af" });
const mk = (extra: object = {}) => createStudyService({ dir, now, ...extra });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ai-study-"));
  dir = join(root, "data");
  notes = join(root, "notes");
  mkdirSync(notes);
  clock = T0;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("lưu bền", () => {
  it("thư mục chưa có: bắt đầu rỗng, tự tạo thư mục khi ghi", () => {
    const s = mk();
    expect(s.state()).toMatchObject({ subjects: [], dueCards: 0, totalCards: 0, deadlines: [], todayFocusMsBySubject: {} });
    s.addCard("a", "b");
    expect(statSync(join(dir, STUDY_FILE)).size).toBeGreaterThan(0);
  });
  it("dữ liệu còn nguyên sau khi mở lại", () => {
    const s = mk();
    s.setSubjects([subj("toan", "Toán")]);
    s.setActive("toan");
    const c = s.addCard("2+2", "4", "toan")!;
    s.grade(c.id, 2);
    s.addDeadline("Nộp bài", T0 + DAY, "toan");
    s.recordFocus("toan", 600_000);
    const s2 = mk();
    const st = s2.state();
    expect(st.subjects).toEqual([subj("toan", "Toán")]);
    expect(st.activeSubject).toBe("toan");
    expect(st.totalCards).toBe(1);
    expect(st.deadlines.map((d) => d.title)).toEqual(["Nộp bài"]);
    expect(st.todayFocusMsBySubject).toEqual({ toan: 600_000 });
    expect(s2.nextCard()).toBeNull(); // chấm "được" → đến hạn ngày mai
  });
  it("JSON hỏng: đổi tên file hỏng và bắt đầu rỗng", () => {
    mkdirSync(dir);
    writeFileSync(join(dir, STUDY_FILE), "{ không phải json");
    const s = mk();
    expect(s.state().totalCards).toBe(0);
    expect(s.corruptBackup).toContain("study.json.corrupt-");
    expect(readdirSync(dir).some((f) => f.startsWith("study.json.corrupt-"))).toBe(true);
    expect(nodeFs.existsSync(join(dir, STUDY_FILE))).toBe(false);
    s.addCard("a", "b"); // vẫn ghi được
    expect(mk().state().totalCards).toBe(1);
  });
  it("file rỗng 0 byte coi như hỏng, không ném lỗi", () => {
    mkdirSync(dir);
    writeFileSync(join(dir, STUDY_FILE), "");
    expect(mk().state().totalCards).toBe(0);
  });
  it("file quá lớn bị đổi tên, không nạp", () => {
    mkdirSync(dir);
    const fake: StudyFs = { ...(nodeFs as unknown as StudyFs), statSync: (p) => (p.endsWith(STUDY_FILE) ? { size: MAX_STORE_BYTES + 1, mtimeMs: 0 } : statSync(p)) };
    const st = openStudyStore(dir, fake, now);
    writeFileSync(join(dir, STUDY_FILE), JSON.stringify({ v: 1, cards: [{ id: "x", q: "q", a: "a" }] }));
    const st2 = openStudyStore(dir, fake, now);
    expect(st.data.cards).toHaveLength(0);
    expect(st2.data.cards).toHaveLength(0);
    expect(st2.corruptBackup).toBeTruthy();
  });
  it("JSON hợp lệ nhưng sai hình dạng: bỏ phần tử sai, giữ phần đúng", () => {
    const d = sanitizeData({
      cards: [{ id: "ok", q: "q", a: "a", due: "x", ease: 99, reps: -4 }, { id: 5 }, null, { id: "ok", q: "trùng", a: "x" }, { id: "no", q: "", a: "a" }],
      subjects: [{ id: "bad id!", name: "x", color: "#fff" }, { id: "ok", name: "Môn", color: "red" }],
      activeSubject: "không có", manual: [{ key: "k", title: "t", at: 5 }, { key: "k2" }],
      focus: { "2026-01-01": { ok: 5, "bad key": 1, x: -2 }, hom: { ok: 1 } }, removed: ["a", 3],
    });
    expect(d.cards).toHaveLength(1);
    expect(d.cards[0]).toMatchObject({ id: "ok", due: 0, ease: 3, reps: 0 });
    expect(d.subjects).toEqual([{ id: "ok", name: "Môn", color: "red" }]);
    expect(d.activeSubject).toBeUndefined();
    expect(d.manual).toHaveLength(1);
    expect(d.focus).toEqual({ "2026-01-01": { ok: 5 } });
    expect(d.removed).toEqual(["a"]);
    expect(sanitizeData(null).cards).toEqual([]);
    expect(sanitizeData([1, 2]).cards).toEqual([]);
  });
  it("ghi nguyên tử: ghi tạm rồi đổi tên; không để lại file tạm", () => {
    const s = mk();
    s.addCard("a", "b");
    s.addCard("c", "d");
    expect(readdirSync(dir).filter((f) => !f.endsWith(".bak"))).toEqual([STUDY_FILE]); // `.bak` là bản sao lưu cố ý (safe-fs)
    expect(JSON.parse(readFileSync(join(dir, STUDY_FILE), "utf8")).cards).toHaveLength(2);
  });
  it("đổi tên thất bại giữa chừng: file cũ nguyên vẹn, file tạm bị dọn, bộ nhớ vẫn giữ", () => {
    const real = nodeFs as unknown as StudyFs;
    let fail = false;
    const fs: StudyFs = { ...real, renameSync: (a, b) => { if (fail) throw new Error("đĩa lỗi"); real.renameSync(a, b); } };
    const s = createStudyService({ dir, now, fs });
    s.addCard("giữ", "lại");
    const before = readFileSync(join(dir, STUDY_FILE), "utf8");
    fail = true;
    expect(() => s.addCard("mới", "hơn")).not.toThrow();
    expect(readFileSync(join(dir, STUDY_FILE), "utf8")).toBe(before);
    expect(readdirSync(dir)).toEqual([STUDY_FILE]);
    expect(s.state().totalCards).toBe(2);
  });
  it("ghi lỗi toàn phần (không có quyền) không ném", () => {
    const real = nodeFs as unknown as StudyFs;
    const fs: StudyFs = { ...real, writeFileSync: () => { throw new Error("EACCES"); } };
    const s = createStudyService({ dir, now, fs });
    expect(s.addCard("a", "b")).not.toBeNull();
  });
});

describe("kiểm tham số", () => {
  it("môn: kiểu, độ dài, trùng, quá nhiều", () => {
    const s = mk();
    expect(s.setSubjects("x")).toBe(false);
    expect(s.setSubjects([subj("a"), subj("a")])).toBe(false);
    expect(s.setSubjects([{ id: "a", name: "", color: "#fff" }])).toBe(false);
    expect(s.setSubjects([{ id: "a", name: "x".repeat(41), color: "#fff" }])).toBe(true); // tên dài bị cắt 40, không bị từ chối
    expect(s.state().subjects[0].name).toHaveLength(40);
    expect(s.setSubjects([{ id: "a", name: "A", color: "javascript:alert(1)" }])).toBe(false);
    expect(s.setSubjects([{ id: "a/../b", name: "A", color: "#fff" }])).toBe(false);
    expect(s.setSubjects(Array.from({ length: 25 }, (_, i) => subj("m" + i)))).toBe(false);
    expect(s.setSubjects([null])).toBe(false);
  });
  it("setActive: phải là môn có thật hoặc null; xóa môn thì bỏ môn đang chọn", () => {
    const s = mk();
    s.setSubjects([subj("a"), subj("b")]);
    expect(s.setActive("zzz")).toBe(false);
    expect(s.setActive(5)).toBe(false);
    expect(s.setActive("a")).toBe(true);
    expect(s.activeSubject()).toBe("a");
    s.setSubjects([subj("b")]);
    expect(s.state().activeSubject).toBeUndefined();
    s.setSubjects([subj("a")]);
    s.setActive("a");
    expect(s.setActive(null)).toBe(true);
    expect(s.activeSubject()).toBeUndefined();
  });
  it("addCard: chuỗi rỗng, quá dài, sai kiểu, môn không có → null; trùng nội dung trả thẻ cũ", () => {
    const s = mk();
    s.setSubjects([subj("a")]);
    expect(s.addCard("", "b")).toBeNull();
    expect(s.addCard("a", "  ")).toBeNull();
    expect(s.addCard(1, "b")).toBeNull();
    expect(s.addCard("q".repeat(301), "b")).toBeNull();
    expect(s.addCard("q", "a".repeat(601))).toBeNull();
    expect(s.addCard("q", "a", "nope")).toBeNull();
    expect(s.addCard("q", "a", 7)).toBeNull();
    const c = s.addCard("  q  ", "a", "a")!;
    expect(c).toMatchObject({ q: "q", subject: "a", reps: 0 });
    expect(s.addCard("Q", "A")!.id).toBe(c.id);
    expect(s.state().totalCards).toBe(1);
  });
  it("giới hạn số thẻ", () => {
    mkdirSync(dir);
    const cards = Array.from({ length: MAX_CARDS + 10 }, (_, i) => ({ id: `c${i}`, q: `q${i}`, a: "a", due: 0, interval: 0, ease: 2.5, reps: 0 }));
    writeFileSync(join(dir, STUDY_FILE), JSON.stringify({ v: 1, cards }));
    const s = mk();
    expect(s.state().totalCards).toBe(MAX_CARDS); // phần dư khi nạp bị cắt
    expect(s.addCard("thêm", "a")).toBeNull();
  });
  it("grade: id lạ, điểm sai", () => {
    const s = mk();
    const c = s.addCard("q", "a")!;
    expect(s.grade("zzz", 2)).toBe(false);
    expect(s.grade(c.id, 4)).toBe(false);
    expect(s.grade(c.id, 1.5)).toBe(false);
    expect(s.grade(c.id, "2")).toBe(false);
    expect(s.grade(5, 2)).toBe(false);
    expect(s.grade(c.id, 3)).toBe(true);
  });
  it("addDeadline / removeDeadline", () => {
    const s = mk();
    s.setSubjects([subj("a")]);
    expect(s.addDeadline("", T0 + DAY)).toBe(false);
    expect(s.addDeadline("x".repeat(121), T0 + DAY)).toBe(false);
    expect(s.addDeadline("t", NaN)).toBe(false);
    expect(s.addDeadline("t", "1")).toBe(false);
    expect(s.addDeadline("t", T0 - 400 * DAY)).toBe(false);
    expect(s.addDeadline("t", T0 + 6 * 365 * DAY)).toBe(false);
    expect(s.addDeadline("t", T0 + DAY, "nope")).toBe(false);
    expect(s.addDeadline("Nộp A", T0 + DAY, "a")).toBe(true);
    expect(s.addDeadline("Nộp A", T0 + DAY, "a")).toBe(true); // trùng: không nhân đôi
    const ds = s.state().deadlines;
    expect(ds).toHaveLength(1);
    expect(ds[0]).toMatchObject({ subject: "a", fromCalendar: false });
    expect(s.removeDeadline(5)).toBe(false);
    expect(s.removeDeadline("không có")).toBe(false);
    expect(s.removeDeadline(ds[0].key)).toBe(true);
    expect(s.state().deadlines).toEqual([]);
  });
  it("removeCard", () => {
    const s = mk();
    const c = s.addCard("q", "a")!;
    expect(s.removeCard(3)).toBe(false);
    expect(s.removeCard("zzz")).toBe(false);
    expect(s.removeCard(c.id)).toBe(true);
    expect(s.state().totalCards).toBe(0);
  });
});

describe("state và ôn tập", () => {
  it("hạn nộp từ lịch (bật/tắt theo cài đặt) cộng thủ công, gắn môn", () => {
    let on = true;
    const items = [{ key: "c1", title: "Deadline Toán", start: T0 + 2 * DAY }, { key: "c2", title: "Họp", start: T0 + DAY }];
    const s = mk({ getCalendarItems: () => items, deadlinesFromCalendar: () => on });
    s.setSubjects([subj("toan", "Toán")]);
    s.addDeadline("Nộp lab", T0 + DAY);
    expect(s.state().deadlines.map((d) => [d.title, d.subject, d.fromCalendar])).toEqual([["Nộp lab", undefined, false], ["Deadline Toán", "toan", true]]);
    on = false;
    expect(s.state().deadlines.map((d) => d.fromCalendar)).toEqual([false]);
  });
  it("hạn mức thẻ mới/ngày, reset khi sang ngày", () => {
    const s = mk({ maxNewPerDay: () => 2 });
    for (const q of ["a", "b", "c"]) s.addCard(q, q);
    expect(s.state().dueCards).toBe(2);
    for (let i = 0; i < 2; i++) { const c = s.nextCard()!; expect(s.grade(c.id, 2)).toBe(true); }
    expect(s.nextCard()).toBeNull();
    expect(s.state().dueCards).toBe(0);
    clock += DAY; // ngày mai: 2 thẻ đến hạn + 1 thẻ mới
    expect(s.state().dueCards).toBe(3);
    expect(s.nextCard()).not.toBeNull();
  });
  it("quên thẻ: hỏi lại sau 10 phút", () => {
    const s = mk();
    const c = s.addCard("q", "a")!;
    s.grade(c.id, 0);
    expect(s.nextCard()).toBeNull();
    clock += 11 * 60_000;
    expect(s.nextCard()?.id).toBe(c.id);
  });
  it("nextCard trả bản sao: sửa kết quả không làm hỏng kho", () => {
    const s = mk();
    s.addCard("q", "a");
    const c = s.nextCard()!;
    c.q = "bị sửa";
    expect(s.nextCard()!.q).toBe("q");
  });
  it("recordFocus: chỉ môn có thật, cộng dồn, chỉ hiện ngày hôm nay", () => {
    const s = mk();
    s.setSubjects([subj("a")]);
    s.recordFocus("a", 1000); s.recordFocus("a", 500); s.recordFocus("nope", 9); s.recordFocus(undefined, 9); s.recordFocus("a", NaN);
    expect(s.state().todayFocusMsBySubject).toEqual({ a: 1500 });
    clock += DAY;
    expect(s.state().todayFocusMsBySubject).toEqual({});
  });
  it("onChange được gọi khi đổi; onSubjectsChanged nhận danh sách môn", () => {
    let n = 0; let got: unknown;
    const s = mk({ onChange: () => n++, onSubjectsChanged: (x: unknown) => { got = x; } });
    s.setSubjects([subj("a")]);
    s.addCard("q", "a");
    expect(n).toBe(2);
    expect(got).toEqual([subj("a")]);
  });
  it("seedSubjects chỉ dùng khi kho đang rỗng", () => {
    const s = mk();
    s.seedSubjects([subj("a"), { id: "!!", name: "x", color: "#fff" }]);
    expect(s.state().subjects).toEqual([subj("a")]);
    s.seedSubjects([subj("b")]);
    expect(s.state().subjects).toEqual([subj("a")]);
  });
});

describe("importNotes (chỉ đọc)", () => {
  const snapshot = (d: string) => readdirSync(d).sort().filter((f) => statSync(join(d, f)).isFile()).map((f) => `${f}:${readFileSync(join(d, f), "utf8")}:${statSync(join(d, f)).mtimeMs}`);

  it("rút thẻ từ .md/.txt, bỏ file khác và thư mục con; lần hai không thêm; không sửa thư mục ghi chú", () => {
    writeFileSync(join(notes, "a.md"), "Thủ đô :: Hà Nội\nQ: 1+1\nA: 2\n");
    writeFileSync(join(notes, "b.txt"), "Cloze {{ok}}\n");
    writeFileSync(join(notes, "c.png"), "x :: y");
    mkdirSync(join(notes, "sub"));
    writeFileSync(join(notes, "sub", "d.md"), "con :: bị bỏ");
    const before = snapshot(notes);
    const s = mk();
    expect(s.importNotes(notes)).toEqual({ added: 3 });
    expect(s.importNotes(notes)).toEqual({ added: 0 });
    expect(s.state().totalCards).toBe(3);
    expect(snapshot(notes)).toEqual(before);
    expect(readdirSync(notes).sort()).toEqual(["a.md", "b.txt", "c.png", "sub"]);
  });
  it("thẻ đã xóa không bị nhập lại; thẻ tự thêm trùng với ghi chú không nhân đôi", () => {
    writeFileSync(join(notes, "a.md"), "x :: y\nz :: w\n");
    const s = mk();
    s.addCard("z", "w");
    expect(s.importNotes(notes).added).toBe(1);
    const c = s.nextCard()!;
    expect(s.removeCard(c.id)).toBe(true);
    expect(s.importNotes(notes).added).toBe(0);
    expect(mk().importNotes(notes).added).toBe(0); // nhớ qua lần mở lại
  });
  it("bỏ file quá lớn, giới hạn số file, thư mục không có/tham số sai", () => {
    writeFileSync(join(notes, "big.md"), "big :: card\n" + "x".repeat(IMPORT_MAX_FILE_BYTES));
    writeFileSync(join(notes, "ok.md"), "ok :: card\n");
    const s = mk();
    expect(s.importNotes(notes).added).toBe(1);
    expect(s.importNotes(join(root, "khong-co")).added).toBe(0);
    expect(s.importNotes("").added).toBe(0);
    expect(s.importNotes(42)).toEqual({ added: 0 });
    expect(s.importNotes("x".repeat(2000)).added).toBe(0);
    rmSync(notes, { recursive: true });
    mkdirSync(notes);
    for (let i = 0; i < IMPORT_MAX_FILES + 20; i++) writeFileSync(join(notes, `n${i}.md`), `q${i} :: a${i}`);
    const s2 = createStudyService({ dir: join(root, "d2"), now });
    expect(s2.importNotes(notes).added).toBe(IMPORT_MAX_FILES);
  });
  it("ghi chú mới được ưu tiên khi vượt giới hạn", () => {
    for (let i = 0; i < IMPORT_MAX_FILES + 1; i++) {
      const f = join(notes, `n${i}.md`);
      writeFileSync(f, `q${i} :: a${i}`);
      const t = new Date(2020, 0, 1 + (i === 0 ? 4000 : i % 3000));
      utimesSync(f, t, t);
    }
    const s = mk();
    s.importNotes(notes);
    expect(s.state().totalCards).toBe(IMPORT_MAX_FILES);
    const srcs = new Set<string>();
    for (let c = s.nextCard(); c && srcs.size < IMPORT_MAX_FILES; c = s.nextCard()) { srcs.add(c.src ?? ""); s.grade(c.id, 2); if (srcs.size > 50) break; }
    expect(srcs.has("n0.md")).toBe(true);
  });
});

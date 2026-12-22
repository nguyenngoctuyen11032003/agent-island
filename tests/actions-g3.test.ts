import { describe, expect, it } from "vitest";
import { extractActions, validateAction, validateActionEx, MAX_ACTIONS } from "../src/core/actions";

const NOW = Date.parse("2026-12-16T10:00:00+07:00");
const block = (o: unknown) => "```island-action\n" + JSON.stringify(o) + "\n```";

/** G3 C-E4/E5: thẻ bị loại phải được báo (không nuốt im lặng); chuẩn hóa thay vì loại khi vô hại; tên dự án khớp danh sách thật. */
describe("thẻ bị loại được báo cho người dùng", () => {
  it("mỗi lý do loại có mã riêng, kèm loại thẻ", () => {
    const x = (raw: unknown, opts = {}) => validateActionEx(raw, NOW, opts);
    expect(x({ type: "remind", at: "2026-12-15T10:00:00+07:00", text: "x" })).toMatchObject({ ok: false, reason: "time", type: "remind" });
    expect(x({ type: "remind", at: "2026-12-17T10:00:00+07:00", text: " " })).toMatchObject({ ok: false, reason: "empty" });
    expect(x({ type: "timer", minutes: 0 })).toMatchObject({ ok: false, reason: "range", type: "timer" });
    expect(x({ type: "exec", cmd: "x" })).toMatchObject({ ok: false, reason: "unknown-type" });
    expect(x({ type: "agent", agent: "bash", task: "x" })).toMatchObject({ ok: false, reason: "bad-agent" });
    expect(x({ type: "work", task: "--flag" })).toMatchObject({ ok: false, reason: "flag-like" });
    expect(x({ type: "work", task: "x", project: "a;b" })).toMatchObject({ ok: false, reason: "bad-project" });
    expect(x({ type: "work", task: "x", project: "Dự án lạ" }, { projects: ["Agent_Island"] })).toMatchObject({ ok: false, reason: "unknown-project" });
  });
  it("extractActions trả dropped: JSON hỏng, loại lạ, quá số lượng", () => {
    const text = ["bắt đầu", "```island-action\n{nope\n```", block({ type: "exec" }), ...Array.from({ length: MAX_ACTIONS + 2 }, () => block({ type: "timer", minutes: 5 }))].join("\n");
    const r = extractActions(text, NOW);
    expect(r.actions).toHaveLength(MAX_ACTIONS);
    expect(r.dropped.map((d) => d.reason)).toEqual(["bad-json", "unknown-type", "too-many", "too-many"]);
    expect(r.text).toBe("bắt đầu");
  });
  it("không có thẻ bị loại → dropped rỗng", () => {
    expect(extractActions("xin chào " + block({ type: "note", text: "a" }), NOW).dropped).toEqual([]);
  });
  it("trần số đề xuất tăng lên 4 (1 đang chạy + 3 xếp hàng)", () => {
    expect(MAX_ACTIONS).toBe(4);
  });
});

describe("chuẩn hóa thay vì loại", () => {
  it("task bắt đầu bằng gạch đầu dòng/đánh số → bỏ ký hiệu danh sách; còn giống cờ dòng lệnh thì vẫn loại", () => {
    expect(validateAction({ type: "work", task: "- Dọn thư mục Downloads" }, NOW)).toEqual({ type: "work", task: "Dọn thư mục Downloads" });
    expect(validateAction({ type: "computer", task: "• Mở Paint rồi vẽ hình tròn" }, NOW)).toEqual({ type: "computer", task: "Mở Paint rồi vẽ hình tròn" });
    expect(validateAction({ type: "agent", agent: "claude", task: "1. sửa lỗi đăng nhập" }, NOW)).toMatchObject({ task: "sửa lỗi đăng nhập" });
    expect(validateAction({ type: "agent", agent: "claude", task: "--dangerously-skip-permissions" }, NOW)).toBeNull();
    expect(validateAction({ type: "work", task: "-rf /" }, NOW)).toBeNull();
    expect(validateAction({ type: "work", task: "- - -" }, NOW)).toBeNull();
  });
});

describe("tên dự án", () => {
  it("ký tự thường gặp ( ) + & # ' hợp lệ khi không có danh sách; vẫn chặn đường dẫn/shell", () => {
    for (const project of ["App (v2)", "C++ Tools", "R&D", "C# Samples", "Bob's site", ".NET Core", "front-end@web"]) expect(validateAction({ type: "work", task: "x", project }, NOW), project).toMatchObject({ project });
    for (const project of ["C:\\Windows", "..\\..\\x", "a/b", "x;rm -rf", "$(calc)", "..", "a`b`", "a|b", "a>b"]) expect(validateAction({ type: "work", task: "x", project }, NOW), project).toBeNull();
  });
  it("có danh sách dự án thật: khớp không phân biệt hoa thường và trả TÊN CHUẨN; không có trong danh sách thì loại", () => {
    const projects = ["Agent_Island", "C++ Tools", "R&D (2026)"];
    expect(validateAction({ type: "work", task: "x", project: "agent_island" }, NOW, { projects })).toMatchObject({ project: "Agent_Island" });
    expect(validateAction({ type: "work", task: "x", project: "r&d (2026)" }, NOW, { projects })).toMatchObject({ project: "R&D (2026)" });
    expect(validateAction({ type: "agent", agent: "claude", task: "x", project: "Khác" }, NOW, { projects })).toBeNull();
    expect(validateAction({ type: "work", task: "x" }, NOW, { projects })).toEqual({ type: "work", task: "x" });
  });
});

describe("giữ xuống dòng cho task work/computer", () => {
  it("giữ cấu trúc nhiều dòng (tối đa 40 dòng), bỏ ký tự điều khiển/ẩn; note/agent vẫn một dòng", () => {
    const task = "Mục tiêu: gộp báo cáo\r\n1. Đọc 3 tệp\n2. Gộp\u200b lại\n\n\n\nKết quả: Desktop\\bao-cao.md";
    expect(validateAction({ type: "work", task }, NOW)).toEqual({ type: "work", task: "Mục tiêu: gộp báo cáo\n1. Đọc 3 tệp\n2. Gộp lại\n\nKết quả: Desktop\\bao-cao.md" });
    const long = Array.from({ length: 80 }, (_, i) => `dòng ${i}`).join("\n");
    expect((validateAction({ type: "computer", task: long }, NOW) as { task: string }).task.split("\n")).toHaveLength(40);
    expect(validateAction({ type: "agent", agent: "claude", task: "a\nb" }, NOW)).toMatchObject({ task: "a b" });
    expect(validateAction({ type: "note", text: "a\nb" }, NOW)).toMatchObject({ text: "a b" });
  });
});

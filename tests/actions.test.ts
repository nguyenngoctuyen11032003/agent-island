import { describe, expect, it } from "vitest";
import { describeAction, isBlockedOpenPath, extractActions, validateAction, visibleText } from "../src/core/actions";

const NOW = Date.parse("2026-12-16T10:00:00+07:00");
const block = (o: unknown) => "Ok, mình đề xuất:\n```island-action\n" + JSON.stringify(o) + "\n```";

describe("actions", () => {
  it("nhận remind hợp lệ và tách khỏi văn bản", () => {
    const r = extractActions(block({ type: "remind", at: "2026-12-16T15:00:00+07:00", text: "Họp nhóm" }), NOW);
    expect(r.text).toBe("Ok, mình đề xuất:");
    expect(r.actions).toEqual([{ type: "remind", at: Date.parse("2026-12-16T15:00:00+07:00"), text: "Họp nhóm" }]);
  });
  it("từ chối giờ trong quá khứ, quá xa, thiếu nội dung, loại lạ", () => {
    expect(validateAction({ type: "remind", at: "2026-12-15T10:00:00+07:00", text: "x" }, NOW)).toBeNull();
    expect(validateAction({ type: "remind", at: "2030-01-01T00:00:00Z", text: "x" }, NOW)).toBeNull();
    expect(validateAction({ type: "remind", at: "2026-12-17T10:00:00Z", text: "  " }, NOW)).toBeNull();
    expect(validateAction({ type: "exec", cmd: "rm -rf /" }, NOW)).toBeNull();
    expect(validateAction("remind", NOW)).toBeNull();
  });
  it("giới hạn timer và ép kiểu repeat", () => {
    expect(validateAction({ type: "timer", minutes: 0 }, NOW)).toBeNull();
    expect(validateAction({ type: "timer", minutes: 9999 }, NOW)).toBeNull();
    expect(validateAction({ type: "timer", minutes: 10.4, label: "mì" }, NOW)).toEqual({ type: "timer", minutes: 10, label: "mì" });
    expect(validateAction({ type: "ask", at: "2026-12-17T08:00:00+07:00", text: "giá vàng?", repeat: "weekly" }, NOW)).toMatchObject({ type: "ask", repeat: "none" });
  });
  it("khối hỏng bị bỏ qua, tối đa 4 đề xuất (MAX_ACTIONS)", () => {
    expect(extractActions("a ```island-action\n{nope\n``` b", NOW).actions).toEqual([]);
    const many = Array.from({ length: 5 }, () => block({ type: "timer", minutes: 5 })).join("\n");
    expect(extractActions(many, NOW).actions).toHaveLength(4);
  });
  it("visibleText ẩn cả khối đang stream dở", () => {
    expect(visibleText("Xong rồi ```island-action\n{\"type\":\"rem")).toBe("Xong rồi");
  });
});

describe("hành động mở rộng: giao việc, mở, tìm web", () => {
  it("agent: chỉ claude/codex, tác vụ không bắt đầu bằng '-', dự án chỉ là tên (không phải đường dẫn)", () => {
    expect(validateAction({ type: "agent", agent: "claude", task: "sửa lỗi đăng nhập", project: "Agent_Island" }, NOW)).toEqual({ type: "agent", agent: "claude", task: "sửa lỗi đăng nhập", project: "Agent_Island" });
    expect(validateAction({ type: "agent", agent: "codex", task: "x" }, NOW)).toEqual({ type: "agent", agent: "codex", task: "x" });
    expect(validateAction({ type: "agent", agent: "bash", task: "x" }, NOW)).toBeNull();
    expect(validateAction({ type: "agent", agent: "claude", task: "--dangerously-skip-permissions" }, NOW)).toBeNull();
    expect(validateAction({ type: "agent", agent: "claude", task: "  " }, NOW)).toBeNull();
    for (const project of ["C:\\Windows", "..\\..\\x", "a/b", "x;rm -rf", "$(calc)"]) expect(validateAction({ type: "agent", agent: "claude", task: "x", project }, NOW)).toBeNull();
  });
  it("open/search: cần nội dung, bị cắt độ dài, bỏ ký tự điều khiển", () => {
    expect(validateAction({ type: "open", query: "chrome" }, NOW)).toEqual({ type: "open", query: "chrome" });
    expect(validateAction({ type: "open", query: "  " }, NOW)).toBeNull();
    expect(validateAction({ type: "search", query: "a\u0000b\nc" }, NOW)).toEqual({ type: "search", query: "a b c" });
    expect((validateAction({ type: "search", query: "x".repeat(999) }, NOW) as { query: string }).query).toHaveLength(200);
  });
  it("trích từ câu trả lời và mô tả bằng tiếng Việt", () => {
    const r = extractActions(block({ type: "agent", agent: "claude", task: "viết test", project: "demo" }), NOW);
    expect(r.actions).toHaveLength(1);
    expect(describeAction(r.actions[0]!, "vi")).toBe("Giao cho Claude Code (dự án demo): “viết test”");
  });
});

describe("isBlockedOpenPath (A5-02)", () => {
  it("chặn đuôi thực thi/kịch bản/lối tắt, không phân biệt hoa thường và khoảng trắng/dấu chấm cuối", () => {
    for (const f of ["a.exe", "a.BAT", "a.cmd", "a.ps1", "a.lnk", "a.msi", "a.vbs", "a.js", "a.scr", "a.com", "a.jar", "a.reg", "a.hta", "a.wsf", "a.url", "a.exe.", "a.exe "]) expect(isBlockedOpenPath("C:\\x\\" + f), f).toBe(true);
  });
  it("cho tệp thường và thư mục", () => {
    for (const f of ["C:\\x\\ghi-chu.txt", "C:\\x\\bao-cao.pdf", "C:\\x\\thu-muc"]) expect(isBlockedOpenPath(f), f).toBe(false);
  });
  it("validateAction không bao giờ nhận path từ mô hình/renderer", () => {
    expect(validateAction({ type: "open", query: "x", path: "C:\\Windows\\calc.exe" }, NOW)).toEqual({ type: "open", query: "x" });
  });
});

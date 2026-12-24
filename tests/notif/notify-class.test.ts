import { describe, expect, it } from "vitest";
import {
  ackKey, classifyEvent, clearsFollowUp, DedupeGate, detectFollowUp, newsKind, permGroupOf, permNeedsOwnNotice, stalePerms, type EventInfo, type NoticeClass,
} from "../../src/core/notify-class";

describe("detectFollowUp: tin nhắn cuối có đang hỏi / đề nghị bước tiếp không", () => {
  const asks: Array<[string, string]> = [
    ["Đã sửa xong lỗi đăng nhập. Bạn có muốn tôi chạy thêm test không?", "question"],
    ["Mình đã tạo 3 file. Cần tôi làm tiếp phần giao diện không?", "question"],
    ["Hoàn tất refactor.\n\nDo you want me to run the full test suite?", "question"],
    ["Done. Should I also update the docs?", "question"],
    ["The migration is ready. Would you like me to apply it now?", "question"],
    ["Xong phần backend. Nếu bạn muốn, tôi có thể viết thêm test cho module này.", "offer"],
    ["All set. If you'd like, I can also add a changelog entry.", "offer"],
    ["Tôi thấy hai hướng:\n1. Giữ API cũ\n2. Đổi sang API mới\nBạn chọn hướng nào?", "question"],
    ["Có hai phương án, hãy chọn một:\n1. Dùng SQLite\n2. Dùng JSON", "choices"],
    ["Which approach do you prefer?\n- Option A: cache in memory\n- Option B: cache on disk", "choices"],
    ["Đã xong. Bạn muốn tôi tiếp tục với phần còn lại chứ？", "question"],
    ["Ready to deploy. Shall I proceed?** ", "question"],
  ];
  it.each(asks)("hỏi/đề nghị: %s", (text, _kind) => {
    const f = detectFollowUp(text);
    expect(f, text).toBeDefined();
    expect(f!.excerpt.length).toBeGreaterThan(0);
    expect(f!.excerpt.length).toBeLessThanOrEqual(140);
  });

  const none = [
    "Đã sửa xong lỗi đăng nhập và chạy lại 24 test, tất cả đều pass.",
    "All tests pass. The build is green.",
    "Xong. Nếu cần gì thêm cứ nói nhé.",
    "Done! Let me know if you need anything else.",
    "Hope this helps! Feel free to ask if you have any questions.",
    "Is there anything else I can help with?",
    "Tóm tắt thay đổi:\n- Sửa A\n- Sửa B\n- Sửa C",
    "Đã thêm hàm `isReady()?.value` vào module.\n```ts\nconst x = a ? b : c; // ok?\n```",
    "",
    "   ",
  ];
  it.each(none)("không hỏi: %j", (text) => { expect(detectFollowUp(text)).toBeUndefined(); });

  it("không đọc được (undefined/không phải chuỗi) = chưa biết, không báo", () => {
    expect(detectFollowUp(undefined)).toBeUndefined();
    expect(detectFollowUp(42 as unknown as string)).toBeUndefined();
  });
  it("chỉ nhìn phần đuôi: tin rất dài, câu hỏi nằm ở cuối vẫn bắt được; dấu hỏi ở đầu thì không", () => {
    const long = "x".repeat(50_000);
    expect(detectFollowUp(`${long}\nBạn có muốn tôi tiếp tục không?`)).toBeDefined();
    expect(detectFollowUp(`Bạn có muốn tôi tiếp tục không?\n${long}.`)).toBeUndefined();
  });
  it("che bí mật trong câu trích", () => {
    const f = detectFollowUp("Đã đặt khóa sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA vào .env. Bạn có muốn tôi commit không?");
    expect(f).toBeDefined();
    expect(f!.excerpt).not.toMatch(/AAAAAAAAAAAAAAAA/);
  });
});

describe("classifyEvent: bảng sự kiện hook → loại thông báo", () => {
  type Row = [string, EventInfo, NoticeClass, string?];
  const rows: Row[] = [
    ["quyền từ agent chính", { hook: "PermissionRequest", tool: "Bash" }, "blocking", "permission"],
    ["quyền từ subagent (gom vào thẻ phiên)", { hook: "PermissionRequest", tool: "Bash", fromSubagent: true }, "blocking", "permission"],
    ["AskUserQuestion", { hook: "PermissionRequest", tool: "AskUserQuestion" }, "blocking", "question"],
    ["ExitPlanMode", { hook: "PermissionRequest", tool: "ExitPlanMode" }, "blocking", "plan"],
    ["Notification permission_prompt", { hook: "Notification", notificationType: "permission_prompt" }, "blocking", "permission"],
    ["Notification elicitation_dialog", { hook: "Notification", notificationType: "elicitation_dialog" }, "blocking", "elicitation"],
    ["Notification agent_needs_input", { hook: "Notification", notificationType: "agent_needs_input" }, "blocking", "input"],
    ["Notification không loại (coi như cần xem)", { hook: "Notification" }, "blocking", "input"],
    ["Notification idle_prompt (gộp, không báo riêng)", { hook: "Notification", notificationType: "idle_prompt" }, "ignore", "idle-merged"],
    ["Notification lạ", { hook: "Notification", notificationType: "auth_success" }, "info", "progress"],
    ["Stop có hỏi", { hook: "Stop", followUp: true }, "follow-up", "ask-next"],
    ["Stop không hỏi", { hook: "Stop", followUp: false }, "info", "done"],
    ["Stop không rõ (không đọc được tin cuối)", { hook: "Stop" }, "info", "done"],
    ["StopFailure", { hook: "StopFailure" }, "follow-up", "failure"],
    ["SubagentStart", { hook: "SubagentStart" }, "info", "subagent"],
    ["SubagentStop", { hook: "SubagentStop" }, "info", "subagent"],
    ["PreToolUse", { hook: "PreToolUse", tool: "Bash" }, "ignore"],
    ["PostToolUse", { hook: "PostToolUse", tool: "Bash" }, "ignore"],
    ["UserPromptSubmit", { hook: "UserPromptSubmit" }, "ignore"],
    ["SessionStart/End", { hook: "SessionEnd" }, "ignore"],
    ["hook lạ", { hook: "Whatever" }, "ignore", "unknown-hook"],
  ];
  it.each(rows)("%s", (_n, info, cls, reason) => {
    const r = classifyEvent(info);
    expect(r.cls).toBe(cls);
    if (reason) expect(r.reason).toBe(reason);
  });
  it("quyền của subagent được đánh dấu gom; của agent chính thì không", () => {
    expect(classifyEvent({ hook: "PermissionRequest", tool: "Bash", fromSubagent: true }).grouped).toBe(true);
    expect(classifyEvent({ hook: "PermissionRequest", tool: "Bash" }).grouped).toBeUndefined();
  });
  it("thứ tự ưu tiên: chặn > cần làm tiếp > thông tin", () => {
    const rank = (i: EventInfo) => ({ blocking: 3, "follow-up": 2, info: 1, ignore: 0 })[classifyEvent(i).cls];
    expect(rank({ hook: "PermissionRequest" })).toBeGreaterThan(rank({ hook: "Stop", followUp: true }));
    expect(rank({ hook: "Stop", followUp: true })).toBeGreaterThan(rank({ hook: "Stop" }));
  });
});

describe("clearsFollowUp: sự kiện làm câu hỏi cũ hết hiệu lực", () => {
  it.each([["prompt", false, true], ["interrupt", false, true], ["session_end", false, true], ["tool_start", false, true], ["tool_start", true, false], ["tool_end", false, false], ["subagent_stop", true, false], ["notification", false, false]])("%s (subagent=%s) → %s", (t, sub, out) => {
    expect(clearsFollowUp(t, sub)).toBe(out);
  });
});

describe("newsKind: chuyển trạng thái nào đáng báo", () => {
  it("chờ người = luôn báo", () => expect(newsKind({ state: "waiting" }, false)).toBe("waiting"));
  it("xong có hỏi = báo kèm câu hỏi", () => expect(newsKind({ state: "done", followUp: { at: 1, kind: "question", excerpt: "x?" } }, false)).toBe("ask"));
  it("xong lỗi = cần làm tiếp", () => expect(newsKind({ state: "done", doneAt: 100, failure: { at: 100 } }, false)).toBe("ask"));
  it("lỗi của lượt cũ không làm lượt này thành 'cần làm tiếp'", () => expect(newsKind({ state: "done", doneAt: 100_000, failure: { at: 1 } }, false)).toBeUndefined());
  it("xong thường = im lặng, trừ khi bật 'báo cả khi chạy xong'", () => {
    expect(newsKind({ state: "done" }, false)).toBeUndefined();
    expect(newsKind({ state: "done" }, true)).toBe("done");
  });
  it("trạng thái khác không báo", () => { for (const s of ["running", "idle", "stale", "ended"]) expect(newsKind({ state: s }, true)).toBeUndefined(); });
});

describe("DedupeGate: chống trùng", () => {
  it("cùng khóa trong cửa sổ chỉ qua một lần; hết cửa sổ qua lại", () => {
    const g = new DedupeGate(1000);
    expect(g.pass("a", 0)).toBe(true);
    expect(g.pass("a", 500)).toBe(false);
    expect(g.pass("b", 500)).toBe(true);
    expect(g.pass("a", 1000)).toBe(true);
  });
  it("forget theo tiền tố; có trần bộ nhớ", () => {
    const g = new DedupeGate(10_000, 5);
    g.pass("s1|x", 0); g.pass("s2|x", 0);
    g.forget("s1|");
    expect(g.pass("s1|x", 1)).toBe(true);
    for (let i = 0; i < 50; i++) g.pass(`k${i}`, i);
    expect(g.pass("k49", 60)).toBe(false); // khóa mới nhất vẫn nhớ
  });
});

describe("gom quyền của subagent", () => {
  const p = (id: number, sessionId: string, agentId?: string, createdAt = id): { id: number; sessionId: string; agentId?: string; createdAt: number } => ({ id, sessionId, ...(agentId ? { agentId } : {}), createdAt });
  it("yêu cầu đầu tiên của phiên luôn báo; subagent thứ 2, 3 cùng phiên thì không báo riêng", () => {
    const a = p(1, "s", "sub1"), b = p(2, "s", "sub1"), c = p(3, "s", "sub2");
    expect(permNeedsOwnNotice(a, [a])).toBe(true);
    expect(permNeedsOwnNotice(b, [a, b])).toBe(false);
    expect(permNeedsOwnNotice(c, [a, b, c])).toBe(false);
  });
  it("yêu cầu của AGENT CHÍNH không bao giờ bị nuốt, kể cả khi đã có thẻ của subagent", () => {
    const a = p(1, "s", "sub1"), m = p(2, "s");
    expect(permNeedsOwnNotice(m, [a, m])).toBe(true);
  });
  it("phiên khác thì báo riêng", () => {
    const a = p(1, "s1", "sub1"), b = p(2, "s2", "sub1");
    expect(permNeedsOwnNotice(b, [a, b])).toBe(true);
  });
  it("permGroupOf đếm theo agent chính/con", () => {
    const g = permGroupOf([p(1, "s", "x"), p(2, "s", "x"), p(3, "s", "y"), p(4, "s"), p(5, "t", "z")], "s");
    expect(g).toEqual({ total: 4, main: 1, children: [{ id: "x", count: 2 }, { id: "y", count: 1 }] });
  });
});

describe("stalePerms: chỉ gỡ thẻ CHẮC CHẮN đã qua, không bao giờ làm mất yêu cầu đang chặn", () => {
  const pend = [
    { id: 1, sessionId: "s", tool: "Bash", target: "npm test", createdAt: 1 },
    { id: 2, sessionId: "s", tool: "Bash", target: "git push", createdAt: 2, agentId: "sub1" },
    { id: 3, sessionId: "s", tool: "Write", target: "src/a.ts", createdAt: 3 },
    { id: 4, sessionId: "t", tool: "Bash", target: "npm test", createdAt: 4 },
  ];
  it("prompt mới/ngắt/kết thúc phiên: mọi yêu cầu của phiên đó (không đụng phiên khác)", () => {
    for (const t of ["prompt", "interrupt", "session_end"]) expect(stalePerms(t, { sessionId: "s" }, pend)).toEqual([1, 2, 3]);
  });
  it("Stop của agent chính: chỉ yêu cầu của agent chính; subagent nền có thể còn chờ", () => {
    expect(stalePerms("turn_stop", { sessionId: "s" }, pend)).toEqual([1, 3]);
    expect(stalePerms("turn_stop", { sessionId: "s", agentId: "sub1" }, pend)).toEqual([]);
  });
  it("PostToolUse cùng công cụ + cùng nội dung + cùng agent: gỡ đúng yêu cầu đó", () => {
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Bash", toolSummary: "npm test" }, pend)).toEqual([1]);
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Bash", toolSummary: "git push", agentId: "sub1" }, pend)).toEqual([2]);
  });
  it("khác nội dung (công cụ song song) hoặc khác agent: giữ nguyên chờ", () => {
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Bash", toolSummary: "ls" }, pend)).toEqual([]);
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Bash", toolSummary: "npm test", agentId: "sub1" }, pend)).toEqual([]);
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Read", toolSummary: "x" }, pend)).toEqual([]);
  });
  it("đường dẫn cắt còn 2 cấp vẫn khớp đuôi", () => {
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Write", toolSummary: "src/a.ts" }, [{ id: 9, sessionId: "s", tool: "Write", target: "D:\\proj\\src\\a.ts", createdAt: 1 }])).toEqual([9]);
  });
  it("AG-14: lệnh phải y hệt, đường dẫn phải khớp trọn cấp thư mục: xong việc này không gỡ thẻ của việc khác", () => {
    const one = (tool: string, target: string) => [{ id: 1, sessionId: "s", tool, target, createdAt: 1 }];
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Bash", toolSummary: "npm test" }, one("Bash", "rm -rf dist && npm test"))).toEqual([]);
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "PowerShell", toolSummary: "bar" }, one("PowerShell", "ls foo/bar"))).toEqual([]);
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Edit", toolSummary: "w/config.ts" }, one("Edit", "C:\\p\\myw\\config.ts"))).toEqual([]);
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Edit", toolSummary: "w/config.ts" }, one("Edit", "C:\\p\\w\\config.ts"))).toEqual([1]);
  });
  it("không biết nội dung: chỉ khi MỘT yêu cầu duy nhất của công cụ đó", () => {
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Edit" }, [{ id: 7, sessionId: "s", tool: "Edit", target: "", createdAt: 1 }])).toEqual([7]);
    expect(stalePerms("tool_end", { sessionId: "s", toolName: "Edit" }, [{ id: 7, sessionId: "s", tool: "Edit", createdAt: 1 }, { id: 8, sessionId: "s", tool: "Edit", createdAt: 2 }])).toEqual([]);
  });
  it("sự kiện khác (tool_start, subagent_*, notification) không gỡ gì", () => {
    for (const t of ["tool_start", "subagent_start", "subagent_stop", "notification", "session_start"]) expect(stalePerms(t, { sessionId: "s", toolName: "Bash", toolSummary: "npm test" }, pend)).toEqual([]);
  });
});

describe("ackKey", () => {
  it("đổi theo mốc nên thông báo mới không bị nuốt bởi lần nhấp trước", () => {
    expect(ackKey("ask", "s", 1)).not.toBe(ackKey("ask", "s", 2));
    expect(ackKey("ask", "s", 1)).toBe("ask:s:1");
  });
});

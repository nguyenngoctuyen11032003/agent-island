import { describe, expect, it } from "vitest";
import { announce, announceForMessage, announceForPermission } from "../../src/renderer/a11y/announce";
import { FOCUSABLE, nextFocusIndex } from "../../src/renderer/a11y/focus-trap";
import { liveMessage, MAX_SPOKEN, politenessOf, spoken, type LiveKind } from "../../src/renderer/a11y/live-message";

const KINDS: LiveKind[] = ["permission", "message", "agent-done", "agent-waiting", "error", "reminder", "tab", "island-open", "island-close", "copied", "dnd"];

describe("liveMessage: mức lịch sự", () => {
  it("yêu cầu quyền và lỗi = assertive; còn lại polite", () => {
    expect(liveMessage("permission", { agent: "Claude Code", tool: "Bash" }, "vi")!.politeness).toBe("assertive");
    expect(liveMessage("error", { text: "mất kết nối" }, "en")!.politeness).toBe("assertive");
    for (const k of KINDS.filter((x) => x !== "permission" && x !== "error")) {
      const m = liveMessage(k, { agent: "A", from: "B", text: "C", tab: "Nhạc", on: true }, "vi")!;
      expect(m.politeness, k).toBe("polite");
    }
  });
  it("politenessOf khớp với kết quả thực tế", () => {
    for (const k of KINDS) { const m = liveMessage(k, { agent: "A", tab: "T", text: "x" }, "en"); if (m) expect(m.politeness, k).toBe(politenessOf(k)); }
  });
});

describe("liveMessage: tiếng Việt và tiếng Anh", () => {
  it("quyền (vi)", () => {
    expect(liveMessage("permission", { agent: "Claude Code", tool: "Bash" }, "vi")!.text).toBe("Claude Code xin quyền dùng Bash. Chọn Cho phép hoặc Từ chối.");
    expect(liveMessage("permission", { agent: "Claude Code", tool: "Bash", pending: 3, dangerous: true }, "vi")!.text).toMatch(/^Cảnh báo: lệnh nguy hiểm\. .*còn 3 yêu cầu/);
  });
  it("quyền (en)", () => {
    expect(liveMessage("permission", { agent: "Claude Code", tool: "Bash" }, "en")!.text).toBe("Claude Code requests permission to use Bash. Choose Allow or Deny.");
    expect(liveMessage("permission", {}, "en")!.text).toBe("Permission request. Choose Allow or Deny.");
  });
  it("tin nhắn", () => {
    expect(liveMessage("message", { from: "Lan", text: "Họp lúc 3 giờ" }, "vi")!.text).toBe("Tin nhắn từ Lan: Họp lúc 3 giờ");
    expect(liveMessage("message", { from: "Lan", text: "See you at 3" }, "en")!.text).toBe("Message from Lan: See you at 3");
    expect(liveMessage("message", {}, "en")!.text).toBe("Message");
  });
  it("agent, nhắc lịch, tab, dnd", () => {
    expect(liveMessage("agent-done", { agent: "Codex" }, "vi")!.text).toBe("Codex đã xong việc.");
    expect(liveMessage("agent-waiting", { agent: "Codex" }, "en")!.text).toBe("Codex is waiting for you.");
    expect(liveMessage("reminder", { text: "Họp nhóm", minutes: 5 }, "vi")!.text).toBe("Nhắc: Họp nhóm, sau 5 phút");
    expect(liveMessage("reminder", { text: "Standup", minutes: 1 }, "en")!.text).toBe("Reminder: Standup, in 1 minute");
    expect(liveMessage("reminder", { text: "Standup", minutes: 0 }, "en")!.text).toBe("Reminder: Standup, now");
    expect(liveMessage("tab", { tab: "Nhạc" }, "vi")!.text).toBe("Tab Nhạc");
    expect(liveMessage("tab", {}, "vi")).toBeNull();
    expect(liveMessage("dnd", { on: true }, "vi")!.text).toBe("Đã bật không làm phiền.");
    expect(liveMessage("dnd", { on: false }, "en")!.text).toBe("Do not disturb off.");
  });
  it("mọi loại đều có chữ ở cả hai ngôn ngữ", () => {
    for (const lang of ["vi", "en"] as const) for (const k of KINDS) {
      const m = liveMessage(k, { agent: "A", tab: "T", text: "x", from: "F", tool: "Bash" }, lang);
      expect(m, `${lang}/${k}`).not.toBeNull();
      expect(m!.text.length).toBeGreaterThan(2);
    }
  });
});

describe("liveMessage: chế độ riêng tư không lộ nội dung nhạy cảm", () => {
  const secret = { agent: "Agent-BÍ-MẬT", tool: "Bash", from: "Người-GỬI", text: "mật-khẩu-123", tab: "Tab" };
  it("không kind nào chứa dữ liệu nhạy cảm khi privacy bật", () => {
    for (const lang of ["vi", "en"] as const) for (const k of KINDS) {
      const m = liveMessage(k, { ...secret, privacy: true }, lang);
      if (!m) continue;
      for (const leak of ["BÍ-MẬT", "Bash", "GỬI", "mật-khẩu"]) expect(m.text, `${lang}/${k}`).not.toContain(leak);
    }
  });
  it("privacy giữ nguyên mức assertive cho quyền và lỗi", () => {
    expect(liveMessage("permission", { ...secret, privacy: true }, "vi")!.politeness).toBe("assertive");
    expect(liveMessage("error", { ...secret, privacy: true }, "en")!.politeness).toBe("assertive");
  });
  it("cảnh báo nguy hiểm vẫn được đọc khi riêng tư", () => {
    expect(liveMessage("permission", { dangerous: true, privacy: true }, "en")!.text).toMatch(/dangerous/);
  });
});

describe("spoken: làm sạch và cắt ngắn", () => {
  it("gọn xuống một dòng, bỏ ký tự điều khiển", () => { expect(spoken(" a\n\tb\u0007  c ")).toBe("a b c"); });
  it("cắt ở MAX_SPOKEN và thêm …", () => {
    const s = spoken("x".repeat(500));
    expect(s.length).toBe(MAX_SPOKEN);
    expect(s.endsWith("…")).toBe(true);
  });
  it("undefined -> chuỗi rỗng", () => { expect(spoken(undefined)).toBe(""); });
});

describe("announce*: gọi hàm đọc đúng mức", () => {
  const rec = () => { const calls: [string, string | undefined][] = []; return { calls, say: (m: string, p?: "polite" | "assertive") => { calls.push([m, p]); } }; };
  it("announceForPermission = assertive", () => {
    const r = rec();
    announceForPermission(r.say, { agent: "Claude Code", tool: "Edit" }, { lang: "en" });
    expect(r.calls).toEqual([["Claude Code requests permission to use Edit. Choose Allow or Deny.", "assertive"]]);
  });
  it("announceForMessage = polite, riêng tư thì ẩn nội dung", () => {
    const r = rec();
    announceForMessage(r.say, { from: "Lan", text: "xin chào" }, { lang: "vi" });
    announceForMessage(r.say, { from: "Lan", text: "xin chào" }, { lang: "vi", privacy: true });
    expect(r.calls).toEqual([["Tin nhắn từ Lan: xin chào", "polite"], ["Có tin nhắn mới.", "polite"]]);
  });
  it("announce không đọc gì khi kind không có nội dung", () => {
    const r = rec();
    expect(announce(r.say, "tab", {}, { lang: "vi" })).toBeNull();
    expect(r.calls).toEqual([]);
  });
});

describe("focus-trap thuần", () => {
  it("xoay vòng tiến/lùi", () => {
    expect(nextFocusIndex(3, 0, false)).toBe(1);
    expect(nextFocusIndex(3, 2, false)).toBe(0);
    expect(nextFocusIndex(3, 0, true)).toBe(2);
    expect(nextFocusIndex(3, 1, true)).toBe(0);
  });
  it("focus đang ở ngoài: Tab vào phần tử đầu, Shift+Tab vào phần tử cuối; rỗng -> -1", () => {
    expect(nextFocusIndex(4, -1, false)).toBe(0);
    expect(nextFocusIndex(4, -1, true)).toBe(3);
    expect(nextFocusIndex(0, -1, false)).toBe(-1);
    expect(nextFocusIndex(1, 0, false)).toBe(0);
  });
  it("selector loại phần tử vô hiệu và tabindex -1", () => {
    expect(FOCUSABLE).toContain("button:not([disabled])");
    expect(FOCUSABLE).toContain("[tabindex]:not([tabindex='-1'])");
  });
});

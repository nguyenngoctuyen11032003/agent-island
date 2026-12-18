import { describe, expect, it } from "vitest";
import { healthSourceLabel, localSourceLabel, pendingSuffix, calendarWords } from "../../src/core/inbox-labels";
import { reminderToRaw } from "../../src/main/inbox/sources/calendar";

describe("nhãn hộp thư theo ngôn ngữ (A3-08, E2E-05)", () => {
  it("nhãn nguồn sức khỏe", () => {
    expect(healthSourceLabel("windows-toast", "vi")).toBe("Thông báo Windows");
    expect(healthSourceLabel("windows-toast", "en")).toBe("Windows notifications");
    expect(healthSourceLabel("calendar", "en")).toBe("Calendar");
    expect(healthSourceLabel("agent", "en")).toBe("Agent (Claude, Codex)");
    expect(healthSourceLabel("zalo", "en")).toBe("zalo");
  });
  it("nhãn nguồn logic chỉ dịch tên Việt; tên riêng giữ nguyên", () => {
    expect(localSourceLabel("calendar", "Lịch", "en")).toBe("Calendar");
    expect(localSourceLabel("browser", "Trình duyệt", "en")).toBe("Browser");
    expect(localSourceLabel("system", "Hệ thống", "en")).toBe("System");
    expect(localSourceLabel("zalo", "Zalo", "en")).toBe("Zalo");
    expect(localSourceLabel("calendar", "Lịch", "vi")).toBe("Lịch");
  });
  it("hậu tố nhắc lại và chữ lịch", () => {
    expect(pendingSuffix("vi")).toBe("chưa xử lý");
    expect(pendingSuffix("en")).toBe("unhandled");
    expect(calendarWords("en")).toEqual({ sender: "Calendar", meeting: "Meeting" });
  });
  it("reminderToRaw theo ngôn ngữ; mặc định vi (tương thích)", () => {
    const r = { key: "c|u|1", title: "", start: 10, end: 20, allDay: false, location: "", joinable: false, at: 5 };
    expect(reminderToRaw(r).title).toBe("Cuộc họp");
    const en = reminderToRaw(r, "en");
    expect([en.title, en.senderName, en.conversationTitle]).toEqual(["Meeting", "Calendar", "Calendar"]);
  });
});

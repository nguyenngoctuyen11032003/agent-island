import { describe, expect, it } from "vitest";
import type { Activity } from "../../src/core/activity";
import { heldNotice, noticeTarget, stillLive } from "../../src/core/notice-peek";

const act = (o: Partial<Activity> = {}): Activity => ({ moduleId: "agents", key: "done:s1", priority: 2, persistent: false, createdAt: 10, summary: { icon: "check", text: "web" }, data: { sessionId: "s1" }, ...o });
const none = { hasTab: () => false };

describe("heldNotice: rê chuột lên thông báo", () => {
  it("không rê chuột thì không giữ gì", () => { expect(heldNotice(act(), act(), false)).toBeNull(); });
  it("tin hết hạn trong lúc đang xem vẫn còn tới khi chuột rời", () => { const a = act(); expect(heldNotice(a, undefined, true)).toBe(a); });
  it("tin mới hơn không chen vào dưới con trỏ, kể cả cùng khóa", () => {
    const a = act({ moduleId: "notifications", key: "latest" });
    expect(heldNotice(a, act({ moduleId: "notifications", key: "latest", createdAt: 20 }), true)).toBe(a);
    expect(heldNotice(a, act({ key: "wait:s2", persistent: true }), true)).toBe(a);
  });
  it("cùng tin thì theo bản mới nhất", () => { const b = act({ summary: { icon: "check", text: "mới" } }); expect(heldNotice(act(), b, true)).toBe(b); });
  it("chờ người đã trả lời ở nơi khác thì đóng", () => { expect(heldNotice(act({ key: "wait:s1", persistent: true }), undefined, true)).toBeNull(); });
});

describe("noticeTarget: nhấp thông báo", () => {
  it("agent xong → đúng phiên đó", () => { expect(noticeTarget(act(), none)).toEqual({ view: "agents", sessionId: "s1" }); });
  it("phiên còn thẻ quyền → danh sách agent (nơi có nút duyệt)", () => { expect(noticeTarget(act(), { ...none, pendingPerms: [{ sessionId: "s1" }] })).toEqual({ view: "agents" }); });
  it("module có trang mang tên khác", () => {
    expect(noticeTarget(act({ moduleId: "pomodoro", key: "end" }), none)).toEqual({ view: "timer" });
    expect(noticeTarget(act({ moduleId: "system", key: "alert" }), none)).toEqual({ view: "system" });
  });
  it("lịch và tab đăng ký", () => {
    const o = { hasTab: (id: string) => id === "calendar" || id === "study" };
    expect(noticeTarget(act({ moduleId: "schedule", summary: { icon: "calendar", text: "" } }), o)).toEqual({ view: "calendar" });
    expect(noticeTarget(act({ moduleId: "study" }), o)).toEqual({ view: "study" });
  });
  it("không có trang riêng", () => { expect(noticeTarget(act({ moduleId: "la" }), none)).toBeNull(); expect(noticeTarget(undefined, none)).toBeNull(); });
});

describe("stillLive: thẻ chờ dưới con trỏ không nhảy sang phiên khác (AG-05)", () => {
  const web = act({ key: "wait:web", priority: 4, persistent: true });
  const api = act({ key: "wait:api", priority: 4, persistent: true });
  it("còn chờ (dù đã bị đẩy xuống hàng đợi): giữ, lấy bản mới nhất", () => {
    const seen = { ...web, data: { sessionId: "web", seen: true } };
    expect(stillLive(web, [api, undefined, seen])).toBe(seen);
  });
  it("đã được trả lời: thôi giữ", () => { expect(stillLive(web, [api])).toBeUndefined(); expect(stillLive(null, [api])).toBeUndefined(); });
});

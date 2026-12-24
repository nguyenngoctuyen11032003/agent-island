import { describe, expect, it } from "vitest";
import type { InboxView } from "../../src/core/inbox-ipc";
import {
  badgeFromCounts, badgeText, classify, flattenGroups, groupByConversation, matchesFilter, primaryAction,
  displayTitle, displayPreview, priorityTone, stateKey, canSnooze, sameText, whoOf,
} from "../../src/renderer/inbox/model";

let seq = 0;
function v(p: Partial<InboxView> = {}): InboxView {
  seq++;
  return {
    id: p.id ?? `i${seq}`, kind: "message", logicalSource: "zalo", sourceLabel: "Zalo", vip: false,
    title: "Chào", preview: "nội dung", sensitive: false, receivedAt: 1000 + seq, priority: 2, state: "new",
    silenced: false, reliability: "best-effort", actions: ["open", "mark-read", "snooze"], ...p,
  };
}

describe("classify / matchesFilter", () => {
  it("tin khẩn (priority ≥ 3) thuộc Khẩn và vẫn thuộc nhóm loại của nó", () => {
    const x = v({ priority: 3, kind: "message" });
    expect(classify(x)).toBe("people");
    expect(matchesFilter(x, "urgent")).toBe(true);
    expect(matchesFilter(x, "people")).toBe(true);
    expect(matchesFilter(x, "work")).toBe(false);
  });
  it("email, lời mời, nhắc việc, agent là Công việc; system là Khác", () => {
    for (const kind of ["email", "invite", "reminder", "agent"] as const) expect(classify(v({ kind }))).toBe("work");
    expect(classify(v({ kind: "system" }))).toBe("other");
    expect(classify(v({ kind: "mention" }))).toBe("people");
    expect(classify(v({ kind: "missed-call" }))).toBe("people");
  });
  it("tin im lặng chỉ hiện ở bộ lọc Đã im lặng, không ở Tất cả hay Khẩn", () => {
    const x = v({ silenced: true, priority: 4 });
    expect(matchesFilter(x, "silenced")).toBe(true);
    expect(matchesFilter(x, "all")).toBe(false);
    expect(matchesFilter(x, "urgent")).toBe(false);
    expect(matchesFilter(v(), "silenced")).toBe(false);
  });
  it("Tất cả gồm mọi tin không im lặng", () => {
    expect(matchesFilter(v({ kind: "system", priority: 0 }), "all")).toBe(true);
  });
});

describe("groupByConversation", () => {
  it("gộp theo conversationId, tin không có conversationId đứng riêng", () => {
    const a1 = v({ conversationId: "c1", receivedAt: 10 });
    const a2 = v({ conversationId: "c1", receivedAt: 30 });
    const b = v({ receivedAt: 20 });
    const g = groupByConversation([a1, b, a2]);
    expect(g.map((x) => x.items.length)).toEqual([2, 1]);
    expect(g[0]!.lead.id).toBe(a2.id);          // tin mới nhất đại diện nhóm
    expect(g[0]!.items[0]!.id).toBe(a2.id);
    expect(g[0]!.key).toBe("c:c1");
    expect(g[1]!.key).toBe(`i:${b.id}`);
  });
  it("sắp nhóm theo mức khẩn cao nhất rồi tới tin mới nhất", () => {
    const low = v({ conversationId: "x", priority: 1, receivedAt: 900 });
    const high = v({ conversationId: "y", priority: 4, receivedAt: 100 });
    const mid = v({ conversationId: "z", priority: 2, receivedAt: 500 });
    const mid2 = v({ conversationId: "w", priority: 2, receivedAt: 600 });
    expect(groupByConversation([low, high, mid, mid2]).map((g) => g.key)).toEqual(["c:y", "c:w", "c:z", "c:x"]);
  });
  it("đếm tin chưa đọc và mức cao nhất của nhóm", () => {
    const g = groupByConversation([
      v({ conversationId: "c", state: "new", priority: 1 }),
      v({ conversationId: "c", state: "read", priority: 3 }),
      v({ conversationId: "c", state: "seen", priority: 2 }),
    ])[0]!;
    expect(g.unread).toBe(2);
    expect(g.topPriority).toBe(3);
  });
  it("10.000 tin nhóm dưới 100 ms", () => {
    const items = Array.from({ length: 10_000 }, (_, i) => v({ conversationId: `c${i % 700}`, receivedAt: i, priority: (i % 5) as 0 }));
    const t0 = performance.now();
    const g = groupByConversation(items);
    expect(performance.now() - t0).toBeLessThan(100);
    expect(g.length).toBe(700);
  });
});

describe("flattenGroups", () => {
  it("nhóm thu gọn là một dòng; nhóm mở thêm các tin còn lại", () => {
    const groups = groupByConversation([v({ conversationId: "a", priority: 3 }), v({ conversationId: "a" }), v({ conversationId: "a" }), v({ conversationId: "b" })]);
    expect(groups[0]!.key).toBe("c:a");
    expect(flattenGroups(groups, new Set()).map((r) => r.type)).toEqual(["group", "group"]);
    const open = flattenGroups(groups, new Set([groups[0]!.key]));
    expect(open.map((r) => r.type)).toEqual(["group", "child", "child", "group"]);
    expect(open[1]!.item.id).toBe(groups[0]!.items[1]!.id);
    expect(new Set(open.map((r) => r.rowKey)).size).toBe(open.length);
  });
});

describe("hành động chính và hiển thị riêng tư", () => {
  it("chỉ hiện Trả lời khi actions có reply", () => {
    expect(primaryAction(v({ actions: ["open", "reply"] }))).toBe("reply");
  });
  it("nguồn chỉ có toast (không reply) là Mở cuộc trò chuyện với tin nhắn, Mở với loại khác", () => {
    expect(primaryAction(v({ actions: ["open"], kind: "message" }))).toBe("openConversation");
    expect(primaryAction(v({ actions: ["open"], kind: "email" }))).toBe("open");
    expect(primaryAction(v({ actions: ["mark-read"] }))).toBeNull();
  });
  it("tin nhạy cảm không lộ nội dung", () => {
    const x = v({ sensitive: true, title: "Mã OTP 123456", preview: "123456", sourceLabel: "Vietcombank" });
    expect(displayTitle(x, (l) => `Tin từ ${l}`)).toBe("Tin từ Vietcombank");
    expect(displayPreview(x)).toBe("");
    const y = v({ title: "", senderName: "An", sourceLabel: "Zalo" });
    expect(displayTitle(y, (l) => `Tin từ ${l}`)).toBe("An");
  });
  it("hoãn chỉ khi actions có snooze", () => {
    expect(canSnooze(v({ actions: ["snooze"] }))).toBe(true);
    expect(canSnooze(v({ actions: ["open"] }))).toBe(false);
  });
});

describe("ánh xạ trạng thái", () => {
  it("stateKey theo trạng thái hiệu lực, ưu tiên im lặng", () => {
    expect(stateKey(v({ state: "new" }))).toBe("stateNew");
    expect(stateKey(v({ state: "snoozed" }))).toBe("stateSnoozed");
    expect(stateKey(v({ state: "handled" }))).toBe("stateHandled");
    expect(stateKey(v({ state: "read", silenced: true }))).toBe("stateSilenced");
  });
  it("priorityTone", () => {
    expect(priorityTone(4)).toBe("critical");
    expect(priorityTone(3)).toBe("urgent");
    expect(priorityTone(2)).toBe("normal");
    expect(priorityTone(0)).toBe("low");
  });
});

describe("huy hiệu", () => {
  it("tối đa 99+, ẩn khi 0", () => {
    expect(badgeText(0)).toBe("");
    expect(badgeText(-3)).toBe("");
    expect(badgeText(7)).toBe("7");
    expect(badgeText(99)).toBe("99");
    expect(badgeText(100)).toBe("99+");
    expect(badgeText(Number.NaN)).toBe("");
  });
  it("màu theo mức khẩn cao nhất", () => {
    expect(badgeFromCounts({ total: 5, unread: 3, urgentUnread: 1, silenced: 0, held: 0 })).toEqual({ count: 3, tone: "urgent" });
    expect(badgeFromCounts({ total: 5, unread: 3, urgentUnread: 0, silenced: 0, held: 0 })).toEqual({ count: 3, tone: "normal" });
    expect(badgeFromCounts({ total: 5, unread: 3, urgentUnread: 0, silenced: 0, held: 0 }, 4)).toEqual({ count: 3, tone: "critical" });
    expect(badgeFromCounts(undefined)).toEqual({ count: 0, tone: "normal" });
  });
});

describe("whoOf: không lặp tên đã hiện trên hàng", () => {
  it("toast Windows (người gửi = cuộc trò chuyện = tiêu đề = tên ứng dụng): không còn gì", () => {
    const x = v({ senderName: "Snipping Tool", conversationTitle: "snipping tool ", title: "Snipping Tool" });
    expect(whoOf(x, [x.title, x.sourceLabel, x.preview])).toBe("");
  });
  it("tin agent: dự án đã ở dòng xem trước thì bỏ; tên khác vẫn giữ, không lặp nhau", () => {
    expect(whoOf(v({ conversationTitle: "docs-site" }), ["Claude · docs-site", "Claude", "docs-site"])).toBe("");
    expect(whoOf(v({ senderName: "An", conversationTitle: "Nhóm A" }), ["Chào"])).toBe("An · Nhóm A");
    expect(whoOf(v({ senderName: "An", conversationTitle: "An" }), ["Chào"])).toBe("An");
  });
  it("sameText bỏ qua hoa thường và khoảng trắng thừa", () => {
    expect(sameText("  Docs   Site", "docs site")).toBe(true);
    expect(sameText("a", "b")).toBe(false);
  });
});

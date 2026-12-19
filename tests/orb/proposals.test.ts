import { describe, expect, it } from "vitest";
import { readAssistantActivity, type ProbeEl, type ProbeRoot } from "../../src/renderer/orb/activity";
import { decideProposals } from "../../src/renderer/orb/proposals";

const card = (text: string, detail = ""): ProbeEl => ({
  className: "action-card pending",
  querySelector: (sel) => (sel === ".act-text" ? { textContent: text } : sel === ".sub.wrap" && detail ? { textContent: detail } : null),
});
const root = (cards: ProbeEl[]): ProbeRoot => ({ querySelector: () => null, querySelectorAll: (sel) => (sel === ".action-card.pending" ? cards : []) });

describe("đề xuất chờ xác nhận trên bong bóng Orb", () => {
  it("đọc nội dung thẻ đang chờ, bỏ trùng", () => {
    const a = readAssistantActivity(root([card("Giao việc cho Claude Code", "Chỉ đọc và báo lại"), card("Giao việc cho Claude Code"), card("Nhắc lúc 5 giờ")]));
    expect(a.proposals).toEqual([{ text: "Giao việc cho Claude Code", detail: "Chỉ đọc và báo lại" }, { text: "Nhắc lúc 5 giờ", detail: "" }]);
  });
  it("không có thẻ nào → mảng rỗng; tối đa 5 thẻ", () => {
    expect(readAssistantActivity(root([])).proposals).toEqual([]);
    expect(readAssistantActivity(root(Array.from({ length: 9 }, (_, i) => card(`việc ${i}`)))).proposals).toHaveLength(5);
  });
  it("bấm Xác nhận / Bỏ qua đi qua nút thật của thẻ (cùng đường io.decide)", () => {
    const hits: string[] = [];
    const btn = (id: string, disabled = false) => ({ disabled, click: () => hits.push(id) });
    const mk = (id: string, disabled = false) => ({
      querySelector: (sel: string) => (sel.includes(":not(.primary)") ? (id === "d" ? btn("dismiss") : btn("dismiss2")) : btn(`confirm-${id}`, disabled)),
    });
    const r = { querySelectorAll: () => [mk("a"), mk("b", true)] } as unknown as ParentNode;
    expect(decideProposals(r, "confirm")).toBe(1); // nút bị khóa thì bỏ qua
    expect(decideProposals(r, "dismiss")).toBe(2);
    expect(hits).toEqual(["confirm-a", "dismiss2", "dismiss2"]);
    expect(decideProposals(null, "confirm")).toBe(0);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Hàng đợi quyền không được dựng lại khi yêu cầu cũ nhất biến mất (trả lời ở điện thoại/terminal hoặc hết hạn):
// người đang đọc yêu cầu #3 sẽ bị nhảy về đầu và cú bấm Cho phép rơi vào lệnh khác.
describe("khóa React của thông báo quyền", () => {
  it("AgentNotice khóa theo phiên, không theo yêu cầu đầu hàng", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app).toContain("<AgentNotice key={agentSession.id} ");
  });
  it("thẻ quyền đơn khóa theo yêu cầu để không mang trạng thái sang yêu cầu mới", () => {
    const n = readFileSync("src/renderer/Notice.tsx", "utf8");
    expect(n).toContain("<PermCard key={perm.id} ");
  });
});

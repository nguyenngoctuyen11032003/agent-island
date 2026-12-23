import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const island = read("src/renderer/island.css");
const assistant = read("src/renderer/styles/assistant.css");

describe("khung trợ lý mở rộng: ô chat luôn nằm trong khung", () => {
  it("bộ chọn bố cục đi qua lớp bọc .assistant-mount đúng như Expanded.tsx dựng", () => {
    expect(read("src/renderer/Expanded.tsx")).toContain('className="assistant-mount"');
    expect(island).toMatch(/\.scroll > \.assistant-mount > \.ai > \.ai-thread \{ flex: 0 1 auto/);
    // Bộ chọn con trực tiếp cũ không khớp gì: khung tin nhắn không co, ô chat bị đẩy ra ngoài.
    expect(island).not.toMatch(/\.scroll > \.ai\b|\.scroll:has\(> \.(ai|assistant)\)/);
  });
  it("ngăn kéo lịch sử không tràn khỏi khung (tràn thì island nảy chiều cao khi mở/đóng)", () => {
    expect(assistant).toMatch(/\.aix-drawer-wrap \{ position: absolute; inset: 0;/);
  });
  it("vòng focus của ô nhập vẽ ở cả khung chat", () => {
    expect(assistant).toMatch(/\.aix \.ai-input:focus-visible \{ outline: none; \}/);
    expect(assistant).toMatch(/\.ai-compose:has\(\.ai-input:focus-visible\) \{ border-color/);
  });
});

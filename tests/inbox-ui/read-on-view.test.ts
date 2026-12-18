import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Mã tĩnh: xem tin = đã đọc, và có nút "Đánh dấu tất cả đã đọc" (người dùng báo: vào xem rồi mà tin vẫn chưa đọc).
const src = readFileSync("src/renderer/InboxTab.tsx", "utf8");

describe("hộp thư: xem tin thì đánh dấu đã đọc", () => {
  it("bấm vào hàng đánh dấu đã đọc ngay (onPick gọi markRead)", () => {
    expect(src).toMatch(/const onPick = useCallback\([\s\S]*?markRead\(r\);[\s\S]*?\[markRead\]\)/);
  });
  it("chọn bằng bàn phím đánh dấu sau một nhịp dừng, không phải khi lướt qua", () => {
    expect(src).toMatch(/READ_DWELL_MS/);
    expect(src).toMatch(/setTimeout\(\(\) => markRead\(r\), READ_DWELL_MS\)/);
  });
  it("chỉ đánh dấu tin còn new/seen (không gọi IPC thừa)", () => {
    expect(src).toMatch(/x\.state === "new" \|\| x\.state === "seen"/);
  });
  it("có nút Đánh dấu tất cả đã đọc, chỉ hiện khi còn chưa đọc", () => {
    expect(src).toMatch(/counts\.unread > 0/);
    expect(src).toMatch(/t\("markAllRead"\)/);
    expect(src).toMatch(/inbox\.markAll\("read"\)/);
  });
});

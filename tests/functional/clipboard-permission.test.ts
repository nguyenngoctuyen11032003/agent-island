import { describe, expect, it } from "vitest";
import { allowMedia } from "../../src/main/features/controls";

// Lỗi thật: sau khi trình xử lý quyền chỉ còn cho phép "media", navigator.clipboard.writeText bị từ chối
// ("Write permission denied") nên mọi nút Sao chép (tin nhắn, khối code) im lặng không làm gì.
const base = { isIsland: true, mediaTypes: undefined, controlsOn: false } as const;

describe("quyền clipboard của cửa sổ island", () => {
  it("cho phép ghi văn bản đã lọc (nút Sao chép)", () => {
    expect(allowMedia({ ...base, permission: "clipboard-sanitized-write" })).toBe(true);
  });
  it("không cho cửa sổ khác ghi clipboard", () => {
    expect(allowMedia({ ...base, isIsland: false, permission: "clipboard-sanitized-write" })).toBe(false);
  });
  it("vẫn từ chối đọc clipboard và các quyền khác", () => {
    for (const p of ["clipboard-read", "geolocation", "notifications", "midi", "openExternal"]) expect(allowMedia({ ...base, permission: p }), p).toBe(false);
  });
  it("giữ hành vi cũ của micro và camera", () => {
    expect(allowMedia({ ...base, permission: "media", mediaTypes: ["audio"] })).toBe(true);
    expect(allowMedia({ ...base, permission: "media", mediaTypes: ["video"] })).toBe(false);
    expect(allowMedia({ ...base, permission: "media", mediaTypes: ["video"], controlsOn: true })).toBe(true);
  });
});

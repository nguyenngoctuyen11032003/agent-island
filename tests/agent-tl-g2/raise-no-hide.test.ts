// Hồi quy (đo thật trên Windows 11, G2): tiến trình focus chạy windowsHide nên lần ShowWindow ĐẦU TIÊN dùng SW_HIDE của STARTUPINFO →
// "Mở cửa sổ" làm Windows Terminal BIẾN MẤT khi SetForegroundWindow bị chặn. Raise() không được gọi ShowWindow cho cửa sổ đang hiện.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(join(__dirname, "..", "..", "src/platform/windows.ts"), "utf8");
const raise = /public static bool Raise\(IntPtr h\) \{[\s\S]*?\n  \}/.exec(src)![0];

describe("G2-7 Raise() không làm cửa sổ đích biến mất", () => {
  it("khôi phục cửa sổ thu nhỏ bằng SC_RESTORE, không bằng ShowWindow", () => {
    expect(raise).toMatch(/if \(IsIconic\(h\)\) SendMessage\(h, 0x0112, new IntPtr\(0xF120\)/);
    expect(raise).not.toMatch(/ShowWindow\(h, 9\)/);
  });
  it("ShowWindow(h, 5) chỉ khi cửa sổ đang ẩn", () => {
    for (const m of raise.matchAll(/ShowWindow\(h, \d+\)/g)) expect(raise.slice(Math.max(0, m.index! - 30), m.index)).toContain("if (!IsWindowVisible(h))");
  });
});

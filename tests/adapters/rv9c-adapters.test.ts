import { describe, expect, it } from "vitest";
import { COPILOT_EVENT_MAP } from "../../src/adapters/copilot";
import { maskPaths } from "../../src/adapters/paths";

describe("rv9c: copilot map đủ cặp tên", () => {
  it("SubagentStart (hoa) → subagent_start như subagentStart", () => {
    expect(COPILOT_EVENT_MAP.SubagentStart).toBe("subagent_start");
    expect(COPILOT_EVENT_MAP.subagentStart).toBe("subagent_start");
  });
});

describe("rv9c: maskPaths", () => {
  const home = "C:\\Users\\TUYEN";
  it("che home đứng trước dấu phân tách / hết chuỗi / dấu câu", () => {
    expect(maskPaths("ENOENT open 'C:\\Users\\TUYEN\\.claude\\a.json'", home, true)).toBe("ENOENT open '~\\.claude\\a.json'");
    expect(maskPaths("tại C:/Users/TUYEN/x và C:\\Users\\TUYEN", home, true)).toBe("tại ~/x và ~");
    expect(maskPaths("lỗi ở C:\\Users\\TUYEN.", home, true)).toBe("lỗi ở ~.");
  });
  it("không làm hỏng thư mục anh em có chung tiền tố", () => {
    expect(maskPaths("C:\\Users\\TUYEN2\\x và C:\\Users\\TUYEN.bak\\y", home, true)).toBe("C:\\Users\\TUYEN2\\x và C:\\Users\\TUYEN.bak\\y");
  });
  it("Windows: không phân biệt hoa/thường; nền khác: có phân biệt", () => {
    expect(maskPaths("c:\\users\\tuyen\\x", home, true)).toBe("~\\x");
    expect(maskPaths("c:\\users\\tuyen\\x", home, false)).toBe("c:\\users\\tuyen\\x");
    expect(maskPaths("/home/a/x /home/ab/y", "/home/a", false)).toBe("~/x /home/ab/y");
  });
  it("home có dấu phân tách cuối vẫn che đúng", () => {
    expect(maskPaths("C:\\Users\\TUYEN\\x", "C:\\Users\\TUYEN\\", true)).toBe("~\\x");
  });
});

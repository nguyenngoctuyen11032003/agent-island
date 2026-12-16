import { describe, expect, it } from "vitest";
import { displayLabel, downloadName } from "../../src/core/labels";

// Quét giao diện tiếng Anh thật thấy chữ Việt từ main process lọt vào: tên màn hình và tên mục tải giọng nói.
describe("nhãn do main sinh theo ngôn ngữ", () => {
  it("màn hình: tiếng Việt", () => {
    expect(displayLabel("vi", 0, 1536, 864, true)).toBe("Màn hình 1 (1536×864) — chính");
    expect(displayLabel("vi", 1, 1920, 1080, false)).toBe("Màn hình 2 (1920×1080)");
  });
  it("màn hình: tiếng Anh", () => {
    expect(displayLabel("en", 0, 1536, 864, true)).toBe("Display 1 (1536×864) — primary");
    expect(displayLabel("en", 1, 1920, 1080, false)).toBe("Display 2 (1920×1080)");
  });
  it("mục tải: mô hình, VAD, giọng đọc", () => {
    expect(downloadName("vi", "model", "large-v3-turbo")).toBe("Mô hình large-v3-turbo");
    expect(downloadName("en", "model", "large-v3-turbo")).toBe("large-v3-turbo model");
    expect(downloadName("vi", "vad")).toBe("Silero VAD (lọc im lặng)");
    expect(downloadName("en", "vad")).toBe("Silero VAD (silence filter)");
    expect(downloadName("vi", "voice", "vi_VN-vais1000-medium")).toBe("Giọng vi_VN-vais1000-medium");
    expect(downloadName("en", "voice", "vi_VN-vais1000-medium")).toBe("Voice vi_VN-vais1000-medium");
  });
  it("ngôn ngữ lạ rơi về tiếng Việt như mặc định của ứng dụng", () => {
    expect(displayLabel("fr" as never, 0, 1, 2, false)).toBe("Màn hình 1 (1×2)");
  });
});

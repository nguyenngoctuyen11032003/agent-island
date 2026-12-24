// Làm nóng icon lúc khởi động: nơi agent chạy một lần; hộp thư thử lại đến khi module chạy rồi thôi.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getPath: () => ".", getVersion: () => "0", isPackaged: false }, shell: {}, nativeImage: {}, powerMonitor: {}, safeStorage: {}, BrowserWindow: {}, screen: {}, ipcMain: {}, clipboard: {}, dialog: {} }));

import { WARM_AT_MS, warmIcons } from "../../src/main/features/notifications";

afterEach(() => { vi.useRealTimers(); });

const total = WARM_AT_MS.reduce((a, b) => a + b, 0);

describe("warmIcons", () => {
  it("không làm gì ngay lúc đăng ký; hộp thư chạy muộn thì thử lại, chạy rồi thì dừng", async () => {
    vi.useFakeTimers();
    let up = false;
    const agents = vi.fn(), inbox = vi.fn(() => up);
    warmIcons({ agents, inbox });
    expect(agents).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(WARM_AT_MS[0]!);
    expect(agents).toHaveBeenCalledTimes(1);
    expect(inbox).toHaveBeenCalledTimes(1);
    up = true;
    await vi.advanceTimersByTimeAsync(total);
    expect(inbox).toHaveBeenCalledTimes(2);
    expect(agents).toHaveBeenCalledTimes(1);
  });

  it("hộp thư tắt hẳn: thôi sau mốc cuối", async () => {
    vi.useFakeTimers();
    const inbox = vi.fn(() => false);
    warmIcons({ agents: () => {}, inbox });
    await vi.advanceTimersByTimeAsync(total * 3);
    expect(inbox).toHaveBeenCalledTimes(WARM_AT_MS.length);
  });
});

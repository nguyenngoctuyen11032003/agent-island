import { describe, expect, it } from "vitest";
import { NOTIF_POLL_ACTIVE_MS, NOTIF_POLL_IDLE_MS, WIN_PROBE } from "../../src/main/modules/notifications";

describe("A3-02 chu kỳ đọc thông báo Windows", () => {
  it("chu kỳ khi đang hoạt động ≤150 ms, khi rảnh ≤400 ms", () => {
    expect(NOTIF_POLL_ACTIVE_MS).toBeLessThanOrEqual(150);
    expect(NOTIF_POLL_IDLE_MS).toBeLessThanOrEqual(400);
    expect(NOTIF_POLL_IDLE_MS).toBeGreaterThanOrEqual(NOTIF_POLL_ACTIVE_MS);
  });
  it("script PS dùng chu kỳ ngắn, không còn ngủ 1,5 s", () => {
    expect(WIN_PROBE).not.toMatch(/\$i -lt 15 -and/);
    expect(WIN_PROBE).toContain(`Start-Sleep -Milliseconds ${NOTIF_POLL_ACTIVE_MS}`);
    expect(WIN_PROBE).toContain(`Start-Sleep -Milliseconds ${NOTIF_POLL_IDLE_MS}`);
  });
});

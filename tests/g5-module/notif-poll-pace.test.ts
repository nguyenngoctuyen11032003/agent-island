import { describe, expect, it } from "vitest";
import { NOTIF_ACTIVE_WINDOW_MS, NOTIF_DEEP_IDLE_AFTER_MS, NOTIF_MAX_LATENCY_MS, notifPollMs } from "../../src/core/poll-pace";
import { PROBE_ICON_WAIT_MS, WIN_PROBE } from "../../src/main/modules/notifications";

// I4: listener thông báo Windows poll chậm dần khi lâu không có thông báo và khi dùng pin, nhưng không quá 1 s.
describe("I4: nhịp đọc thông báo Windows", () => {
  const MIN = 60_000;
  it("vừa có hoạt động: nhanh (100 ms); lâu hơn: 300 ms; rất lâu: 600 ms", () => {
    expect(notifPollMs({ sinceActivityMs: 0, saving: false })).toBe(100);
    expect(notifPollMs({ sinceActivityMs: NOTIF_ACTIVE_WINDOW_MS - 1, saving: false })).toBe(100);
    expect(notifPollMs({ sinceActivityMs: NOTIF_ACTIVE_WINDOW_MS, saving: false })).toBe(300);
    expect(notifPollMs({ sinceActivityMs: NOTIF_DEEP_IDLE_AFTER_MS, saving: false })).toBe(600);
  });
  it("tiết kiệm pin: chậm hơn ở mọi bậc nhưng không bao giờ quá 1 giây", () => {
    for (const age of [0, 1 * MIN, 5 * MIN, 30 * MIN, 24 * 60 * MIN]) {
      const eco = notifPollMs({ sinceActivityMs: age, saving: true }), normal = notifPollMs({ sinceActivityMs: age, saving: false });
      expect(eco).toBeGreaterThan(normal);
      expect(eco).toBeLessThanOrEqual(NOTIF_MAX_LATENCY_MS);
    }
    expect(NOTIF_MAX_LATENCY_MS).toBeLessThanOrEqual(1000);
  });
  it("đơn điệu: càng lâu không có thông báo thì nhịp không nhanh lên; đồng hồ lùi (âm) coi như vừa hoạt động", () => {
    let prev = 0;
    for (let age = 0; age <= 60 * MIN; age += 10_000) { const v = notifPollMs({ sinceActivityMs: age, saving: false }); expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
    expect(notifPollMs({ sinceActivityMs: -5000, saving: true })).toBe(notifPollMs({ sinceActivityMs: 0, saving: true }));
    expect(notifPollMs({ sinceActivityMs: Number.NaN, saving: false })).toBe(100);
  });
  it("script PowerShell dùng đúng các hằng số này, nhận lệnh eco và không có Start-Sleep nào vượt 1 s", () => {
    expect(WIN_PROBE).toContain("$eco");
    expect(WIN_PROBE).toMatch(/eco:\(\[01\]\)/);
    const sleeps = [...WIN_PROBE.matchAll(/Start-Sleep -Milliseconds (\d+)/g)].map((m) => +m[1]!);
    for (const age of [0, 3 * MIN, 30 * MIN]) for (const saving of [false, true]) expect(sleeps).toContain(notifPollMs({ sinceActivityMs: age, saving }));
    // Mọi lần ngủ của vòng đọc chính ≤ 1 s (vòng chờ cấp quyền 100 ms × 50 nằm ngoài).
    expect(sleeps.every((n) => n <= 1000)).toBe(true);
  });
});

describe("tiến trình đọc thông báo tra icon trước khi phát tin", () => {
  it("icon đi trước dòng add, chờ có hạn (≤ 300 ms), mỗi app một lần, không ghi đĩa", () => {
    expect(PROBE_ICON_WAIT_MS).toBeLessThanOrEqual(300);
    expect(WIN_PROBE.indexOf("EmitIcon $aumid")).toBeGreaterThan(0);
    expect(WIN_PROBE.indexOf("EmitIcon $aumid")).toBeLessThan(WIN_PROBE.indexOf("Out @{add="));
    expect(WIN_PROBE).toContain(`[AiAumidIcon]::ReadBounded($id, 64, ${PROBE_ICON_WAIT_MS})`);
    expect(WIN_PROBE).toContain("$iconSeen.ContainsKey($id)");
    expect(WIN_PROBE).not.toMatch(/Set-Content|Out-File|WriteAll|\.Save\([^$m]/);
  });
});

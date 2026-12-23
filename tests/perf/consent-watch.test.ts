import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callsIntervalMs, CALLS_BASE_MS, CALLS_WATCHED_MS } from "../../src/core/poll-pace";
import { createSignalCollector } from "../../src/main/profiles/collector";
import { CONSENT_DEBOUNCE_MS, CONSENT_MIN_GAP_MS, CONSENT_SAFETY_MS, createConsentWatch } from "../../src/main/profiles/consent-watch";
import { createSharedProbe } from "../../src/main/profiles/foreground-shared";
import { FOREGROUND_PROBE_CS, parseForeground } from "../../src/main/profiles/foreground";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("báo đổi registry ConsentStore thay cho hỏi reg.exe liên tục", () => {
  it("gộp loạt ghi, báo nhanh, và bão ghi không làm đọc dày hơn giới hạn", () => {
    const w = createConsentWatch(); let n = 0; w.on(() => { n++; });
    expect(w.live()).toBe(false);
    w.changed(); w.changed(); w.changed();
    vi.advanceTimersByTime(CONSENT_DEBOUNCE_MS);
    expect(n).toBe(1); expect(w.live()).toBe(true);
    for (let i = 0; i < 90; i++) { w.changed(); vi.advanceTimersByTime(100); }
    expect(n).toBeLessThanOrEqual(1 + Math.ceil(9000 / CONSENT_MIN_GAP_MS));
    vi.advanceTimersByTime(CONSENT_MIN_GAP_MS);
    const seen = n; vi.advanceTimersByTime(60_000); expect(n).toBe(seen);
  });

  it("probe dùng chung: dòng consent không tới người nghe cửa sổ và không thành mẫu cuối; probe dừng thì hết theo dõi", () => {
    const w = createConsentWatch(); let push: (l: string) => void = () => {};
    const p = createSharedProbe({ start: (_o, onLine) => { push = onLine; return () => {}; } }, w);
    const lines: string[] = [];
    const stop = p.start({ intervalMs: 500 }, (l) => lines.push(l), () => {});
    push('{"exe":"a.exe"}'); push('{"consent":0}');
    expect(lines).toEqual(['{"exe":"a.exe"}']); expect(p.lastLine()).toBe('{"exe":"a.exe"}'); expect(w.live()).toBe(true);
    stop(); expect(w.live()).toBe(false);
    expect(parseForeground('{"consent":1}')).toBeUndefined();
  });

  const collector = (enabled = () => true) => {
    const w = createConsentWatch(); let reads = 0; let gate: Promise<void> | undefined;
    const c = createSignalCollector({ onSignals: () => {}, consent: w, captureEnabled: enabled, probe: { start: () => () => {} }, library: { get: async () => [], refresh: async () => [], peek: () => [] } as never,
      readCapture: async () => { reads++; await gate; return { screenShare: "no", apps: [] }; } });
    return { w, c, reads: () => reads, hold: (g?: Promise<void>) => { gate = g; } };
  };

  it("chưa có theo dõi: vẫn hỏi 5 giây; có theo dõi: chỉ đọc khi đổi + dự phòng mỗi phút", async () => {
    const t = collector(); t.c.start();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.reads()).toBe(5);
    t.w.changed(); await vi.advanceTimersByTimeAsync(CONSENT_DEBOUNCE_MS);
    expect(t.reads()).toBe(6);
    await vi.advanceTimersByTimeAsync(50_000); expect(t.reads()).toBe(6);
    await vi.advanceTimersByTimeAsync(CONSENT_SAFETY_MS - 50_000 + 5000); expect(t.reads()).toBe(7);
    t.w.down(); await vi.advanceTimersByTimeAsync(20_000); // probe chết: về nhịp cũ
    expect(t.reads()).toBeGreaterThanOrEqual(11);
    t.c.stop();
  });

  it("đổi đúng lúc đang đọc thì đọc thêm một lượt; hết tiết kiệm pin thì đọc ngay ở nhịp tới", async () => {
    const t = collector(); let free = () => {}; t.hold(new Promise<void>((r) => { free = r; }));
    t.c.start(); t.w.changed(); await vi.advanceTimersByTimeAsync(CONSENT_DEBOUNCE_MS);
    expect(t.reads()).toBe(1); t.hold(); free(); await vi.advanceTimersByTimeAsync(0);
    expect(t.reads()).toBe(2); t.c.stop();
    let on = true; const s = collector(() => on); s.c.start(); s.w.changed(); await vi.advanceTimersByTimeAsync(1000);
    on = false; s.w.changed(); await vi.advanceTimersByTimeAsync(10_000); const before = s.reads();
    on = true; await vi.advanceTimersByTimeAsync(5000); expect(s.reads()).toBe(before + 1); s.c.stop();
  });

  it("mic/camera: có theo dõi thì thưa, khóa máy vẫn dừng hẳn", () => {
    expect(callsIntervalMs({ saving: false, paused: false, watched: true })).toBe(CALLS_WATCHED_MS);
    expect(callsIntervalMs({ saving: false, paused: false, watched: false })).toBe(CALLS_BASE_MS);
    expect(callsIntervalMs({ saving: false, paused: true, watched: true })).toBeNull();
  });

  it("probe chỉ xin quyền theo dõi (KEY_NOTIFY), không ghi registry", () => {
    expect(FOREGROUND_PROBE_CS).toContain("0, 0x10, out k");
    expect(FOREGROUND_PROBE_CS).not.toMatch(/RegSetValue|RegCreateKey|RegDelete/);
  });
});

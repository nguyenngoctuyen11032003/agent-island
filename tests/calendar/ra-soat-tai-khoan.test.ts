import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalItem } from "../../src/core/calendar-model";
import type { CalendarAccountSummary } from "../../src/core/calendar-types";
import type { AccountEngine } from "../../src/main/calendar/engine";
import type { ModuleContext } from "../../src/main/modules/host";
import { createCalendarService } from "../../src/main/modules/calendar";

const MIN = 60_000;
const ID = "aaaaaaaaaaaaaaaa";
const dirs: string[] = [];
beforeEach(() => { vi.useFakeTimers({ now: Date.parse("2026-12-16T02:00:00Z") }); });
afterEach(() => { vi.useRealTimers(); while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function setup() {
  const st = { connected: true, status: "ok" as CalendarAccountSummary["status"], syncs: 0, gate: undefined as Promise<void> | undefined, changes: 0 };
  const item = (): CalItem => ({ key: `${ID}:1|e1|1`, calId: `${ID}:1`, uid: "e1", start: Date.now() + 20 * MIN, end: Date.now() + 50 * MIN, allDay: false, title: "Họp", location: "", color: "#123456", busy: true });
  const summary = (): CalendarAccountSummary => ({ id: ID, provider: "google", label: "a@x", status: st.status, scopes: ["read"], calendars: [{ id: `${ID}:1`, name: "Chính", color: "#123456", enabled: true }] });
  const eng: AccountEngine = {
    connect: async () => ({ ok: true, accountId: ID }),
    disconnect: async () => { st.connected = false; return true; },
    syncAccount: async () => { st.syncs++; await st.gate; return { calendars: { [`${ID}:1`]: { items: [item()], full: true } }, tasks: [], summary: summary() }; },
    accounts: () => (st.connected ? [summary()] : []),
    toggleCalendar: () => true, completeTask: async () => true, tasks: () => [],
  };
  const dir = mkdtempSync(join(tmpdir(), "ai-cal-rs-")); dirs.push(dir);
  const svc = createCalendarService({
    dataDir: dir, now: () => Date.now(), settings: () => ({ remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false, privacy: false, language: "vi" }),
    onChange: () => { st.changes++; }, log: () => {}, crypto: { available: () => true, encrypt: (s) => s, decrypt: (s) => s }, fetch: async () => ({ status: 304 }), openExternal: () => {}, accounts: eng,
  });
  const ctx = { emit() {}, remove() {}, setData() {}, isExpanded: () => false, setDnd() {}, chime() {}, log() {} } as unknown as ModuleContext;
  return { svc, st, ctx };
}

describe("lịch: tài khoản mất đăng nhập hoặc vừa ngắt kết nối", () => {
  it("tài khoản cần đăng nhập lại không làm lịch tính lại liên tục (4 lần mỗi giây)", async () => {
    const { svc, st, ctx } = setup();
    svc.mainModule.start(ctx);
    await vi.advanceTimersByTimeAsync(1000);
    st.status = "needs-auth";
    await vi.advanceTimersByTimeAsync(20 * MIN);
    st.changes = 0;
    await vi.advanceTimersByTimeAsync(5 * MIN);
    svc.mainModule.stop();
    expect(st.changes).toBeLessThan(20);
  });

  it("ngắt kết nối khi đang đồng bộ: sự kiện của tài khoản đó không hiện lại", async () => {
    const { svc, st, ctx } = setup();
    svc.mainModule.start(ctx);
    await vi.advanceTimersByTimeAsync(1000);
    let open!: () => void;
    st.gate = new Promise<void>((r) => { open = r; });
    const p = svc.refresh();
    await vi.advanceTimersByTimeAsync(10);
    expect(await svc.disconnect(ID)).toBe(true);
    open(); await p;
    expect(svc.state().items).toEqual([]);
    await vi.advanceTimersByTimeAsync(20 * MIN);
    st.changes = 0;
    await vi.advanceTimersByTimeAsync(5 * MIN);
    svc.mainModule.stop();
    expect(st.changes).toBeLessThan(20);
  });
});

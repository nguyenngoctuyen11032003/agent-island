import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CalItem } from "../../src/core/calendar-model";
import type { CalendarAccountSummary, TaskItem } from "../../src/core/calendar-types";
import type { AccountEngine } from "../../src/main/calendar/engine";
import { createCalendarService } from "../../src/main/modules/calendar";
import calendarFragment from "../../src/main/settings-fragments/calendar";
import { loadFeatures, mergeFeatures, fragmentOf } from "../../src/main/settings-fragments";

const MIN = 60_000;
const NOW = Date.parse("2026-12-16T02:00:00Z");
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function fakeEngine() {
  const summary = (status: CalendarAccountSummary["status"] = "ok"): CalendarAccountSummary => ({
    id: "aaaaaaaaaaaaaaaa", provider: "google", label: "a@x", status, scopes: ["read"], calendars: [{ id: "aaaaaaaaaaaaaaaa:111", name: "Chính", color: "#123456", enabled: true }],
  });
  const item: CalItem = { key: "aaaaaaaaaaaaaaaa:111|e1|" + (NOW + 20 * MIN), calId: "aaaaaaaaaaaaaaaa:111", uid: "e1", start: NOW + 20 * MIN, end: NOW + 50 * MIN, allDay: false, title: "Họp Google", location: "", color: "#123456", busy: true, provider: "google", response: "accepted" };
  const task: TaskItem = { id: "t1", accountId: "aaaaaaaaaaaaaaaa", list: "Việc", title: "Nộp báo cáo", due: NOW + 5 * 3600_000, done: false, updatedAt: NOW };
  const st = { connected: false, tasks: [task], calls: [] as string[] };
  const eng: AccountEngine = {
    async connect(provider) { st.calls.push(`connect:${provider}`); st.connected = true; return { ok: true, accountId: "aaaaaaaaaaaaaaaa" }; },
    async disconnect() { st.calls.push("disconnect"); st.connected = false; return true; },
    async syncAccount() { st.calls.push("sync"); return { calendars: { "aaaaaaaaaaaaaaaa:111": { items: [item], full: true } }, tasks: st.tasks, summary: summary() }; },
    accounts: () => (st.connected ? [summary()] : []),
    toggleCalendar: () => true,
    async completeTask(_a, id) { st.tasks = st.tasks.map((t) => (t.id === id ? { ...t, done: true } : t)); return true; },
    tasks: () => st.tasks,
  };
  return { eng, st };
}
function svcWith(eng: AccountEngine | undefined) {
  const dir = mkdtempSync(join(tmpdir(), "ai-cal-acct-")); dirs.push(dir);
  const svc = createCalendarService({
    dataDir: dir, now: () => NOW, settings: () => ({ remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false, privacy: false, language: "vi" }),
    onChange: () => {}, log: () => {},
    crypto: { available: () => true, encrypt: (s) => s, decrypt: (s) => s }, fetch: async () => ({ status: 304 }), openExternal: () => {}, accounts: eng,
  });
  return svc;
}

describe("M3 nối: tài khoản Google/Graph/CalDAV", () => {
  it("kết nối → đồng bộ → sự kiện và việc vào trạng thái, hôm nay có cả hai", async () => {
    const { eng, st } = fakeEngine();
    const svc = svcWith(eng);
    expect(await svc.connect("google")).toEqual({ ok: true, accountId: "aaaaaaaaaaaaaaaa" });
    await new Promise((r) => setTimeout(r, 20));
    const s = svc.state();
    expect(s.items.map((x) => x.title)).toEqual(["Họp Google"]);
    expect(s.accounts).toHaveLength(1);
    expect(st.calls).toContain("sync");
    const t = svc.today();
    expect(t.map((x) => x.type).sort()).toEqual(["event", "task"]);
    expect(await svc.completeTask("aaaaaaaaaaaaaaaa", "t1")).toBe(true);
    expect(svc.today().find((x) => x.type === "task")).toMatchObject({ done: true });
  });

  it("ngắt kết nối xóa sự kiện của tài khoản; wipe cũng ngắt kết nối", async () => {
    const { eng, st } = fakeEngine();
    const svc = svcWith(eng);
    await svc.connect("google"); await new Promise((r) => setTimeout(r, 20));
    expect(await svc.disconnect("aaaaaaaaaaaaaaaa")).toBe(true);
    expect(svc.state().items).toEqual([]);
    await svc.connect("google"); await new Promise((r) => setTimeout(r, 20));
    svc.wipe();
    expect(st.calls.filter((c) => c === "disconnect")).toHaveLength(2);
    expect(svc.state().items).toEqual([]);
  });

  it("không có engine: kết nối trả not-configured, không ném", async () => {
    const svc = svcWith(undefined);
    expect(await svc.connect("graph")).toEqual({ ok: false, error: "not-configured" });
    expect(svc.accounts()).toEqual([]);
    expect(svc.tasks()).toEqual([]);
  });
});

describe("M3 nối: fragment cài đặt lịch", () => {
  it("mặc định mới: mốc 10/2/0, leo thang bật, giờ làm việc T2–T6", () => {
    const f = fragmentOf({ features: loadFeatures(undefined) }, calendarFragment);
    expect(f.reminders.offsets).toEqual([10, 2, 0]);
    expect(f.reminders.escalate).toBe(true);
    expect(f.workHours).toEqual({ days: [1, 2, 3, 4, 5], startMin: 540, endMin: 1080 });
    expect(f.googleClientId).toBe("");
  });
  it("cài đặt cũ chỉ có remindMin=15 → suy ra mốc [15,2,0]", () => {
    const f = fragmentOf({ features: loadFeatures({ calendar: { remindMin: 15 } }) }, calendarFragment);
    expect(f.reminders.offsets).toEqual([15, 2, 0]);
  });
  it("kiểm dữ liệu xấu: mốc, giờ làm việc, client ID có ký tự lạ", () => {
    const base = loadFeatures(undefined);
    const next = mergeFeatures(base, { calendar: { reminders: { offsets: [5, -1, "x", 99999, 5], travelMin: 9999 }, workHours: { startMin: 600, endMin: 500 }, googleClientId: " abc\n def ", msClientId: 5 } });
    const f = fragmentOf({ features: next }, calendarFragment);
    expect(f.reminders.offsets).toEqual([5]);
    expect(f.reminders.travelMin).toBe(240);
    expect(f.workHours.endMin).toBeGreaterThan(f.workHours.startMin);
    expect(f.googleClientId).toBe("abcdef");
    expect(f.msClientId).toBe("");
  });
});

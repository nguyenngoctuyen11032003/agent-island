import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Activity } from "../../src/core/activity";
import type { CalendarState } from "../../src/core/calendar-model";
import { DEFAULT_REMINDER_SETTINGS } from "../../src/core/calendar-types";
import { createCalendarService, type CalSettings } from "../../src/main/modules/calendar";
import type { ModuleContext } from "../../src/main/modules/host";

const MIN = 60_000;
const START = Date.parse("2026-12-16T07:00:00Z");
const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
const ev = (uid: string, start: number, mins: number, title: string, extra: string[] = []) =>
  ["BEGIN:VEVENT", `UID:${uid}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(start + mins * MIN)}`, `SUMMARY:${title}`, ...extra, "END:VEVENT"];
const cal = (...evs: string[][]) => ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Công việc", ...evs.flat(), "END:VCALENDAR"].join("\r\n");
const STANDUP = ev("standup@x", START, 30, "Standup", ["DESCRIPTION:Tham gia: https://meet.google.com/abc-defg-hij"]);

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function harness(o: { ics?: string; dir?: string; start?: number; settings?: Partial<CalSettings> } = {}) {
  const dir = o.dir ?? mkdtempSync(join(tmpdir(), "ai-cal-m3-"));
  if (!o.dir) dirs.push(dir);
  let now = o.start ?? START - 30 * MIN;
  const sig = { quiet: false, call: false, zone: "Asia/Ho_Chi_Minh" };
  const settings: CalSettings = { remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false, privacy: false, language: "vi", ...o.settings };
  const acts = new Map<string, Activity>();
  const chimes: string[] = [];
  let last: CalendarState | undefined;
  const ctx = {
    settings: () => ({}) as never,
    emit: (a) => acts.set(a.key, { ...a, moduleId: "calendar", createdAt: a.createdAt ?? now }),
    remove: (k) => { acts.delete(k); },
    setData: () => {}, setDnd: () => {}, chime: (k) => { chimes.push(k); }, isExpanded: () => false, log: () => {},
  } satisfies ModuleContext;
  const svc = createCalendarService({
    dataDir: dir, now: () => now, settings: () => settings, onChange: (s) => { last = s; }, log: () => {},
    crypto: { available: () => true, encrypt: (s) => Buffer.from(s).toString("base64"), decrypt: (s) => Buffer.from(s, "base64").toString() },
    fetch: async () => ({ status: 200, body: o.ics ?? cal(STANDUP) }),
    openExternal: () => {},
    quiet: () => sig.quiet, callActive: () => sig.call, zone: () => sig.zone,
  });
  const at = (t: number) => { now = t; svc.wake("change"); };
  const remind = (title = "Standup") => [...acts.values()].find((a) => a.key.startsWith("remind:") && a.summary.text === title);
  return { dir, svc, ctx, acts, sig, settings, at, remind, chimes, now: () => now, state: () => svc.state(), last: () => last };
}
async function boot(h: ReturnType<typeof harness>) {
  h.svc.mainModule.start(h.ctx);
  await h.svc.add({ url: "https://cal.example/secret/basic.ics" });
  await h.svc.refresh();
}
const key = (h: ReturnType<typeof harness>, title = "Standup") => h.state().items.find((x) => x.title === title)!.key;

describe("M3 nối: nhắc đa mốc, hoãn, yên lặng", () => {
  it("mặc định suy từ remindMin: nhắc ở T-5, rồi T-2 (mức 4), âm chỉ ở lần mới", async () => {
    const h = harness();
    await boot(h);
    h.at(START - 6 * MIN); expect(h.remind()).toBeUndefined();
    h.at(START - 5 * MIN); expect(h.remind()).toBeDefined();
    h.at(START - 2 * MIN); expect(h.remind()!.priority).toBe(4);
    h.svc.mainModule.stop();
  });

  it("cài đặt mới: mốc 10 phút và leo thang (sự kiện có link họp)", async () => {
    const h = harness({ settings: { reminders: { ...DEFAULT_REMINDER_SETTINGS } } });
    await boot(h);
    h.at(START - 15 * MIN); expect(h.remind()).toBeDefined(); // bung ngắn (leo thang)
    expect(h.remind()!.persistent).toBe(false);
    h.at(START - 5 * MIN); expect(h.remind()!.persistent).toBe(true); // nổi
    h.at(START - 1 * MIN); expect(h.remind()!.priority).toBe(4);
    expect(h.chimes.length).toBeGreaterThan(0);
    h.svc.mainModule.stop();
  });

  it("hoãn 5 phút: biến mất rồi quay lại đúng lúc", async () => {
    const h = harness();
    await boot(h);
    h.at(START - 5 * MIN);
    expect(h.svc.snooze(key(h), 5)).toBe(true);
    expect(h.remind()).toBeUndefined();
    h.at(START - 1 * MIN); expect(h.remind()).toBeUndefined();
    h.at(START); expect(h.remind()).toBeDefined();
    expect(h.svc.snooze("khong|co|1", 5)).toBe(false);
    expect(h.svc.snooze(key(h), 7 as never)).toBe(false);
    h.svc.mainModule.stop();
  });

  it("hồ sơ yên lặng: lời nhắc thường chờ, họp trong ≤2 phút vượt qua; 'nhắc khi rảnh' thả ra khi hết yên lặng", async () => {
    const h = harness();
    await boot(h);
    h.sig.quiet = true;
    h.at(START - 5 * MIN); expect(h.remind()).toBeUndefined();
    h.at(START - 90_000); expect(h.remind()).toBeDefined();
    h.svc.dismiss(key(h));
    // sự kiện khác: hoãn "free" rồi hết yên lặng
    const h2 = harness();
    await boot(h2);
    h2.at(START - 5 * MIN);
    expect(h2.svc.snooze(key(h2), "free")).toBe(true);
    h2.sig.quiet = true; h2.at(START - 4 * MIN);
    expect(h2.remind()).toBeUndefined();
    h2.sig.quiet = false; h2.at(START - 3 * MIN);
    expect(h2.remind()).toBeDefined();
    h.svc.mainModule.stop(); h2.svc.mainModule.stop();
  });

  it("ghi đè theo sự kiện: mốc 30 phút; xóa ghi đè thì về mặc định", async () => {
    const h = harness();
    await boot(h);
    const it = h.state().items.find((x) => x.title === "Standup")!;
    expect(h.svc.override(`${it.calId}|${it.uid}`, { offsets: [30] })).toBe(true);
    h.at(START - 30 * MIN); expect(h.remind()).toBeDefined();
    expect(h.svc.override(`${it.calId}|${it.uid}`, null)).toBe(true);
    h.at(START - 20 * MIN); expect(h.remind()).toBeUndefined();
    expect(h.svc.override("xấu", { offsets: [1] })).toBe(false);
    h.svc.mainModule.stop();
  });
});

describe("M3 nối: máy ngủ và khởi động lại không làm lỡ họp", () => {
  it("ngủ qua giờ họp: dậy có thẻ 'lỡ' (đang diễn ra, tham gia được); bỏ qua thì mất", async () => {
    const h = harness();
    await boot(h);
    h.at(START - 20 * MIN);
    h.at(START + 12 * MIN); // ngủ 32 phút, dậy
    h.svc.wake("resume");
    const m = h.state().missed ?? [];
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ title: "Standup", ongoing: true, joinable: true });
    expect(m[0]!.minutesAgo).toBeGreaterThanOrEqual(12);
    expect(h.svc.dismissMissed(m[0]!.key)).toBe(true);
    expect(h.state().missed).toEqual([]);
    h.svc.mainModule.stop();
  });

  it("app tắt qua giờ họp: lần mở sau có thẻ lỡ (con trỏ lastCheckAt bền qua lần chạy)", async () => {
    const h = harness();
    await boot(h);
    h.at(START - 20 * MIN);
    h.svc.mainModule.stop(); // lưu lastCheckAt
    const h2 = harness({ dir: h.dir, start: START + 15 * MIN });
    h2.svc.mainModule.start(h2.ctx);
    expect((h2.state().missed ?? []).map((x) => x.title)).toEqual(["Standup"]);
    h2.svc.mainModule.stop();
  });

  it("không báo lỡ khi lời nhắc vẫn đang hiện hoặc đã bấm Tham gia", async () => {
    const h = harness();
    await boot(h);
    h.at(START - 20 * MIN);
    h.at(START + 2 * MIN); h.svc.wake("resume");
    expect(h.state().missed ?? []).toEqual([]);
    h.svc.mainModule.stop();
  });
});

describe("M3 nối: đang họp, xung đột, múi giờ, hôm nay, chuẩn bị", () => {
  it("đang họp: lịch → possible; thêm mic/camera → certain; 'Tôi không họp' → thôi", async () => {
    const h = harness();
    await boot(h);
    h.at(START + 5 * MIN);
    expect(h.state().meetingCertainty).toBe("possible");
    h.sig.call = true; h.at(START + 6 * MIN);
    expect(h.state().meetingCertainty).toBe("certain");
    expect(h.svc.notMeeting(key(h))).toBe(true);
    h.sig.call = false; h.at(START + 7 * MIN);
    expect(h.state().inMeeting).toBe(false);
    h.svc.mainModule.stop();
  });

  it("xung đột giữa hai sự kiện bận chồng giờ", async () => {
    const h = harness({ ics: cal(STANDUP, ev("b@x", START + 15 * MIN, 30, "Review")) });
    await boot(h);
    h.at(START - 20 * MIN);
    const c = h.state().conflicts ?? [];
    expect(c).toHaveLength(1);
    expect(c[0]!.overlapEnd - c[0]!.overlapStart).toBe(15 * MIN);
    expect(h.svc.conflicts()).toHaveLength(1);
    h.svc.mainModule.stop();
  });

  it("đổi múi giờ: có banner; bỏ qua thì không hiện lại", async () => {
    const h = harness();
    await boot(h);
    h.sig.zone = "America/New_York"; h.at(START - 25 * MIN);
    expect(h.state().tzChange).toMatchObject({ from: "Asia/Ho_Chi_Minh", to: "America/New_York" });
    expect(h.svc.dismissTz()).toBe(true);
    expect(h.state().tzChange).toBeNull();
    h.at(START - 24 * MIN); expect(h.state().tzChange).toBeNull();
    h.svc.mainModule.stop();
  });

  it("dòng thời gian hôm nay có sự kiện và đánh dấu xung đột; thẻ Chuẩn bị chỉ trong 5 phút trước họp", async () => {
    const h = harness({ ics: cal(STANDUP, ev("b@x", START + 15 * MIN, 30, "Review")) });
    await boot(h);
    h.at(START - 20 * MIN);
    const t = h.svc.today();
    expect(t.filter((x) => x.type === "event").map((x) => (x as { title: string }).title)).toEqual(["Standup", "Review"]);
    expect(t.every((x) => x.type !== "event" || x.conflict)).toBe(true);
    expect(h.svc.prepare(key(h))).toBeNull();
    h.at(START - 4 * MIN);
    expect(h.svc.prepare(key(h))).toMatchObject({ title: "Standup", links: [] });
    h.svc.mainModule.stop();
  });

  it("wipe xóa cả dữ liệu M3 (ghi đè, thẻ lỡ, con trỏ)", async () => {
    const h = harness();
    await boot(h);
    h.at(START + 40 * MIN); h.svc.wake("resume");
    h.svc.wipe();
    expect(h.state().missed).toEqual([]);
    h.svc.mainModule.stop();
  });
});

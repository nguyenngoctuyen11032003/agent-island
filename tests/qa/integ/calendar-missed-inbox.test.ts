import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createCalendarService, calendarTap, type CalSettings } from "../../../src/main/modules/calendar";
import type { ModuleContext } from "../../../src/main/modules/host";

const MIN = 60_000;
const START = Date.parse("2026-12-16T07:00:00Z");
const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
const ev = (uid: string, start: number, mins: number, title: string, extra: string[] = []) =>
  ["BEGIN:VEVENT", `UID:${uid}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(start + mins * MIN)}`, `SUMMARY:${title}`, ...extra, "END:VEVENT"];
const cal = (...evs: string[][]) => ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Công việc", ...evs.flat(), "END:VCALENDAR"].join("\r\n");

type Tapped = Parameters<NonNullable<typeof calendarTap.reminder>>[0];
const dirs: string[] = [];
afterEach(() => { calendarTap.reminder = undefined; while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function harness(ics: string) {
  const dir = mkdtempSync(join(tmpdir(), "ai-qa-integ-cal-"));
  dirs.push(dir);
  let now = START - 30 * MIN;
  const settings: CalSettings = { remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false, privacy: false, language: "vi" };
  const ctx = { settings: () => ({}) as never, emit: () => undefined, remove: () => undefined, setData: () => undefined, setDnd: () => undefined, chime: () => undefined, isExpanded: () => false, log: () => undefined } satisfies ModuleContext;
  const svc = createCalendarService({
    dataDir: dir, now: () => now, settings: () => settings, onChange: () => undefined, log: () => undefined,
    crypto: { available: () => true, encrypt: (s) => Buffer.from(s).toString("base64"), decrypt: (s) => Buffer.from(s, "base64").toString() },
    fetch: async () => ({ status: 200, body: ics }), openExternal: () => undefined, quiet: () => false, callActive: () => false, zone: () => "Asia/Ho_Chi_Minh",
  });
  return { svc, ctx, at: (t: number) => { now = t; svc.wake("change"); } };
}
async function boot(h: ReturnType<typeof harness>) {
  h.svc.mainModule.start(h.ctx);
  await h.svc.add({ url: "https://cal.example/secret/basic.ics" });
  await h.svc.refresh();
}

describe("họp lỡ lúc máy ngủ → hộp thư (calendarTap.reminder một lần mỗi key)", () => {
  it("họp đã trôi qua hoàn toàn lúc ngủ: đúng một lần chuyển vào hộp thư, kèm giờ họp và địa điểm; dậy lại nhiều lần không báo lại", async () => {
    const got: Tapped[] = [];
    calendarTap.reminder = (r) => void got.push(r);
    const h = harness(cal(ev("retro@x", START, 30, "Retro", ["LOCATION:Phòng 3"])));
    await boot(h);
    h.at(START - 20 * MIN);
    got.length = 0;
    h.at(START + 50 * MIN); h.svc.wake("resume"); // ngủ 70 phút, họp (30 phút) đã kết thúc từ lúc nào
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ title: "Retro", start: START, end: START + 30 * MIN, allDay: false, location: "Phòng 3", at: START });
    h.svc.wake("resume"); h.svc.wake("resume"); h.at(START + 55 * MIN); h.svc.wake("resume");
    expect(got).toHaveLength(1);
    h.svc.mainModule.stop();
  });

  it("không có họp lỡ → không gọi; hộp thư ném lỗi không làm hỏng module lịch", async () => {
    const got: Tapped[] = [];
    calendarTap.reminder = (r) => void got.push(r);
    const h = harness(cal(ev("later@x", START + 5 * 60 * MIN, 30, "Sáng mai")));
    await boot(h);
    h.at(START); h.at(START + 40 * MIN); h.svc.wake("resume");
    expect(got.filter((x) => x.title === "Sáng mai")).toHaveLength(0);
    calendarTap.reminder = () => { throw new Error("hộp thư lỗi"); };
    const h2 = harness(cal(ev("retro2@x", START, 30, "Retro 2")));
    await boot(h2);
    h2.at(START - 20 * MIN);
    expect(() => { h2.at(START + 50 * MIN); h2.svc.wake("resume"); }).not.toThrow();
    expect(h2.svc.state().missed.map((m) => m.title)).toEqual(["Retro 2"]);
    h2.svc.mainModule.stop(); h.svc.mainModule.stop();
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createCalendarService, type CalSettings } from "../../src/main/modules/calendar";

// E-C1: máy chủ iCal trả 304 → items cũ bị giữ nguyên, sau ~14 ngày sự kiện lặp "cạn" vì cửa sổ expand đóng băng.
const DAY = 86_400_000;
const START = Date.parse("2026-12-01T01:00:00Z");
const ICS = ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Lặp", "BEGIN:VEVENT", "UID:daily@x", "DTSTART:20261201T010000Z", "DTEND:20261201T013000Z", "RRULE:FREQ=DAILY", "SUMMARY:Standup", "END:VEVENT", "END:VCALENDAR"].join("\r\n");

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function make(opts: { dir?: string } = {}) {
  const dir = opts.dir ?? mkdtempSync(join(tmpdir(), "ai-g5-ical-"));
  if (!opts.dir) dirs.push(dir);
  let now = START;
  const calls: Array<{ etag?: string }> = [];
  const settings: CalSettings = { remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false, privacy: false, language: "vi" };
  const svc = createCalendarService({
    dataDir: dir, now: () => now, settings: () => settings, onChange: () => {}, log: () => {},
    crypto: { available: () => true, encrypt: (s) => Buffer.from(s).toString("base64"), decrypt: (s) => Buffer.from(s, "base64").toString() },
    // máy chủ giả tôn trọng ETag như thật: có If-None-Match khớp thì 304
    fetch: async (_u, o) => { calls.push({ etag: o.etag }); return o.etag === '"v1"' ? { status: 304 } : { status: 200, body: ICS, etag: '"v1"' }; },
    openExternal: () => {},
  });
  return { dir, svc, calls, advance: (ms: number) => { now += ms; }, now: () => now };
}

describe("E-C1: iCal 304 không được làm cạn sự kiện lặp", () => {
  it("20 ngày trôi qua với 304 liên tục: vẫn có sự kiện lặp trong 14 ngày tới", async () => {
    const h = make();
    await h.svc.add({ url: "https://cal.example/s/a.ics" });
    await h.svc.refresh();
    for (let d = 0; d < 20; d++) { h.advance(DAY); await h.svc.refresh(); }
    const st = h.svc.state();
    const future = st.items.filter((x) => x.start > h.now());
    expect(future.length).toBeGreaterThanOrEqual(12);
    const last = Math.max(...future.map((x) => x.start));
    expect(last).toBeGreaterThan(h.now() + 12 * DAY);
  });

  it("vẫn dùng 304 khi dữ liệu còn mới (tiết kiệm băng thông)", async () => {
    const h = make();
    await h.svc.add({ url: "https://cal.example/s/a.ics" });
    await h.svc.refresh();
    h.advance(15 * 60_000); await h.svc.refresh();
    expect(h.calls.at(-1)?.etag).toBe('"v1"');
  });
});

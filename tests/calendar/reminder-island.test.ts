import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Activity } from "../../src/core/activity";
import { arbitrate } from "../../src/core/arbiter";
import { nextWakeAt, reminderPriority, URGENT_MIN, type CalItem } from "../../src/core/calendar-model";
import { createCalendarService, type CalSettings } from "../../src/main/modules/calendar";
import type { ModuleContext } from "../../src/main/modules/host";
import { ReminderNotice, reminderOf } from "../../src/renderer/calendar/ReminderNotice";

(globalThis as { React?: typeof React }).React = React;

const MIN = 60_000;
const START = Date.parse("2026-12-16T07:00:00Z"); // 14:00 giờ VN
const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
const ICS = [
  "BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Công việc",
  "BEGIN:VEVENT", "UID:standup@x", `DTSTART:${stamp(START)}`, `DTEND:${stamp(START + 30 * MIN)}`, "SUMMARY:Standup",
  "DESCRIPTION:Tham gia: https://meet.google.com/abc-defg-hij", "END:VEVENT",
  "BEGIN:VEVENT", "UID:tructiep@x", `DTSTART:${stamp(START + 60 * MIN)}`, `DTEND:${stamp(START + 90 * MIN)}`, "SUMMARY:Gặp trực tiếp", "LOCATION:Phòng 3", "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

function harness() {
  const dir = mkdtempSync(join(tmpdir(), "ai-cal-rem-"));
  let now = START - 5 * MIN;
  const settings: CalSettings = { remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false, privacy: false, language: "vi" };
  const acts = new Map<string, Activity>();
  const dnd = { on: false };
  const opened: string[] = [];
  const ctx = {
    settings: () => ({}) as never,
    emit: (a) => acts.set(a.key, { ...a, moduleId: "calendar", createdAt: a.createdAt ?? now }),
    remove: (k) => { acts.delete(k); },
    setData: () => {}, setDnd: (on) => { dnd.on = on; }, chime: () => {}, isExpanded: () => false, log: () => {},
  } satisfies ModuleContext;
  const svc = createCalendarService({
    dataDir: dir, now: () => now, settings: () => settings, onChange: () => {}, log: () => {},
    crypto: { available: () => true, encrypt: (s) => Buffer.from(s).toString("base64"), decrypt: (s) => Buffer.from(s, "base64").toString() },
    fetch: async () => ({ status: 200, body: ICS }),
    openExternal: (u) => opened.push(u),
  });
  return { dir, svc, ctx, acts, dnd, opened, settings, at: (t: number) => { now = t; svc.settingsChanged(); }, now: () => now };
}

describe("họp không bị lỡ: nhắc trên island", () => {
  const h = harness();
  afterAll(() => { h.svc.mainModule.stop(); rmSync(h.dir, { recursive: true, force: true }); });
  const remind = () => [...h.acts.values()].find((a) => a.key.startsWith("remind:") && a.summary.text === "Standup");

  it("T-5: có lời nhắc mức 2, đếm ngược tới giờ họp, có link họp", async () => {
    h.svc.mainModule.start(h.ctx);
    const r = await h.svc.add({ url: "https://cal.example/secret/basic.ics" });
    expect(r.ok).toBe(true);
    await h.svc.refresh();
    h.at(START - 5 * MIN);
    const a = remind()!;
    expect(a).toBeDefined();
    expect(a.priority).toBe(2);
    expect(a.summary.countdownTo).toBe(START);
    expect(reminderOf(a)).toMatchObject({ join: true });
    // Ngay khi xuất hiện: island tự bung notice (không DND).
    expect(arbitrate({ activities: [a], now: h.now(), dnd: false }).mode).toBe("notice");
  });

  it("T-2: lên mức 4 → vượt Không làm phiền (thủ công / Pomodoro) và giữ notice", () => {
    h.at(START - URGENT_MIN * MIN);
    const a = remind()!;
    expect(a.priority).toBe(4);
    const arb = arbitrate({ activities: [...h.acts.values()], now: h.now() + 60_000, dnd: true, dndOwners: ["pomodoro"] });
    expect(arb.primary?.key).toBe(a.key);
    expect(arb.mode).toBe("notice");
  });

  it("notice có nút Tham gia và Bỏ qua bấm được ngay trên island", () => {
    const html = renderToStaticMarkup(createElement(ReminderNotice, { a: remind()!, now: h.now(), onOpen: () => {} }));
    expect(html).toContain("Tham gia");
    expect(html).toContain('aria-label="Bỏ qua"');
    expect(html).toMatch(/2:00|02:00/); // đếm ngược
  });

  it("đã bắt đầu: vẫn nhắc (trong 10 phút) kèm Tham gia; Tham gia mở link rồi tắt nhắc", () => {
    h.at(START + 3 * MIN);
    const a = remind()!;
    expect(a.priority).toBe(4);
    expect(a.summary.countdownTo).toBeUndefined();
    expect(h.svc.join((a.data as { key: string }).key)).toBe(true);
    expect(h.opened).toEqual(["https://meet.google.com/abc-defg-hij"]);
    expect(remind()).toBeUndefined();
  });

  it("sự kiện bận không có link: vẫn lên mức 4 (Bỏ qua để tắt), không có nút Tham gia", () => {
    h.at(START + 60 * MIN - 1 * MIN);
    const a = [...h.acts.values()].find((x) => x.summary.text === "Gặp trực tiếp")!;
    expect(a.priority).toBe(4);
    const html = renderToStaticMarkup(createElement(ReminderNotice, { a, now: h.now(), onOpen: () => {} }));
    expect(html).not.toContain("Tham gia");
    expect(html).toContain('aria-label="Bỏ qua"');
  });
});

describe("calendar-model: mốc T-2", () => {
  const it0: CalItem = { key: "c|u|1", calId: "c", uid: "u", start: START, end: START + 30 * MIN, allDay: false, title: "x", location: "", color: "#000", busy: true };
  it("reminderPriority: 2 trước T-2, 4 từ T-2; sự kiện rảnh không link giữ mức 2", () => {
    expect(reminderPriority(it0, START - 3 * MIN)).toBe(2);
    expect(reminderPriority(it0, START - 2 * MIN)).toBe(4);
    expect(reminderPriority({ ...it0, busy: false }, START - MIN)).toBe(2);
    expect(reminderPriority({ ...it0, busy: false, join: { service: "meet", url: "https://meet.google.com/a" } }, START - MIN)).toBe(4);
  });
  it("nextWakeAt thức dậy đúng T-2 để nâng mức kịp", () => {
    expect(nextWakeAt([it0], START - 3 * MIN, 5)).toBe(START - 2 * MIN);
  });
});

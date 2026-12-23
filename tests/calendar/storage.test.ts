// Lưu trữ của module lịch: link iCal là thứ người dùng tự dán, mất là mất luôn. Kịch bản: tệp cụt vì tắt máy ngang, đĩa đầy, cache dạng rõ.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Activity } from "../../src/core/activity";
import { DEFAULT_REMINDER_SETTINGS } from "../../src/core/calendar-types";
import { createCalendarService, type CalSettings } from "../../src/main/modules/calendar";
import type { ModuleContext } from "../../src/main/modules/host";
import { recentRecoveries, resetRecoveries, type FileCodec } from "../../src/main/safe-fs";

const MIN = 60_000, START = Date.parse("2026-12-16T07:00:00Z");
const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
const ics = (title: string, extra: string[] = []) => ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Công việc", "BEGIN:VEVENT", "UID:a@x", `DTSTART:${stamp(START)}`, `DTEND:${stamp(START + 30 * MIN)}`, `SUMMARY:${title}`, ...extra, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
const codec: FileCodec = { active: () => true, isEncoded: (r) => r.startsWith("AIENC1:"), encode: (t) => `AIENC1:${Buffer.from(t).toString("base64")}`, decode: (r) => Buffer.from(r.slice(7), "base64").toString() };

const dirs: string[] = [];
afterEach(() => { resetRecoveries(); while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function open(o: { dir?: string; body?: string; settings?: Partial<CalSettings>; codec?: FileCodec; start?: number } = {}) {
  const dir = o.dir ?? mkdtempSync(join(tmpdir(), "ai-cal-store-"));
  if (!o.dir) dirs.push(dir);
  let now = o.start ?? START - 90 * MIN;
  const acts = new Map<string, Activity>(), logs: string[] = [], seen: string[] = [];
  const settings: CalSettings = { remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false, privacy: false, language: "vi", ...o.settings };
  const ctx = {
    settings: () => ({}) as never, emit: (a) => { acts.set(a.key, { ...a, moduleId: "calendar", createdAt: a.createdAt ?? now }); }, remove: (k) => { acts.delete(k); },
    setData: () => {}, setDnd: () => {}, chime: () => {}, isExpanded: () => false, log: () => {},
  } satisfies ModuleContext;
  const svc = createCalendarService({
    dataDir: dir, now: () => now, settings: () => settings, onChange: () => {}, log: (m) => logs.push(m), ...(o.codec ? { codec: o.codec } : {}),
    crypto: { available: () => true, encrypt: (s) => Buffer.from(s).toString("base64"), decrypt: (s) => Buffer.from(s, "base64").toString() },
    fetch: async (u) => { seen.push(u); return { status: 200, body: o.body ?? ics("Họp thử") }; }, openExternal: () => {},
  });
  return { dir, svc, ctx, acts, logs, seen, at: (t: number) => { now = t; svc.wake("change"); } };
}
const add = async (h: ReturnType<typeof open>, n: number) => { const r = await h.svc.add({ url: `https://cal.example/${n}/basic.ics`, name: `Lịch ${n}` }); if (!r.ok) throw new Error(r.error); await h.svc.refresh(r.id); return r.id; };

describe("calendars.json: không mất link đã dán", () => {
  it("tệp cụt (tắt máy ngang) → lấy lại từ bản sao lưu; thêm lịch mới không đè mất lịch cũ", async () => {
    const a = open(); await add(a, 1); await add(a, 2); await add(a, 3); a.svc.mainModule.stop();
    const f = join(a.dir, "calendars.json");
    writeFileSync(f, readFileSync(f, "utf8").slice(0, 40));
    const b = open({ dir: a.dir });
    expect(b.svc.state().calendars.map((c) => c.name)).toEqual(expect.arrayContaining(["Lịch 1", "Lịch 2"]));
    expect(recentRecoveries().map((e) => e.label)).toContain("calendars");
    await add(b, 4);
    expect(open({ dir: a.dir }).svc.state().calendars.length).toBeGreaterThanOrEqual(3);
  });
  it("tệp hỏng và không còn bản sao → giữ bản hỏng để cứu, không xóa mất", () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-cal-store-")); dirs.push(dir);
    writeFileSync(join(dir, "calendars.json"), '{"version":1,"calendars":[{"id":"aa');
    open({ dir });
    expect(readdirSync(dir).some((n) => n.startsWith("calendars.json.corrupt"))).toBe(true);
  });
  it("xóa lịch → link đã mã hóa không nằm lại trong bản sao lưu", async () => {
    const a = open(); const id = await add(a, 1); await add(a, 2); await add(a, 3);
    expect(a.svc.remove(id)).toBe(true);
    for (const n of readdirSync(a.dir)) expect(readFileSync(join(a.dir, n), "utf8"), n).not.toContain(id);
  });
  it("xóa toàn bộ dữ liệu lịch → không còn tệp nào của module (kể cả .bak)", async () => {
    const a = open(); await add(a, 1); await add(a, 2); a.svc.dismiss(a.svc.state().items[0]!.key); a.svc.mainModule.stop();
    a.svc.wipe();
    expect(readdirSync(a.dir)).toEqual([]);
  });
});

describe("không ghi được đĩa (đầy, bị khóa)", () => {
  /** Thư mục nằm đúng chỗ tệp tạm: mọi lần ghi tệp này đều lỗi thật, giống đĩa đầy. */
  const block = (dir: string, name: string) => mkdirSync(join(dir, `${name}.tmp`));
  it("thêm lịch: báo lỗi đĩa, không để lịch ma trong danh sách", async () => {
    const a = open(); block(a.dir, "calendars.json");
    expect(await a.svc.add({ url: "https://cal.example/1/basic.ics" })).toEqual({ ok: false, error: "disk" });
    expect(a.svc.state().calendars).toEqual([]); expect(a.seen).toEqual([]);
  });
  it("tải lịch xong mà không ghi được bản lưu tạm → vẫn là thành công, không báo nhầm lỗi mạng", async () => {
    const a = open(); block(a.dir, "calendar-cache.json");
    await add(a, 1);
    expect(a.svc.state().calendars[0]).toMatchObject({ status: "ok" }); expect(a.svc.state().items).toHaveLength(1);
    expect(a.logs.join("\n")).toMatch(/lưu tạm/);
  });
  it("sửa / xóa / bỏ qua nhắc không ném lỗi ra ngoài", async () => {
    const a = open(); const id = await add(a, 1);
    block(a.dir, "calendars.json"); block(a.dir, "calendar-dismissed.json"); rmSync(join(a.dir, "calendar-cache.json"), { force: true }); block(a.dir, "calendar-cache.json");
    expect(() => a.svc.update(id, { name: "Tên mới" })).not.toThrow();
    expect(() => a.svc.dismiss(a.svc.state().items[0]!.key)).not.toThrow();
    expect(() => a.svc.remove(id)).not.toThrow();
  });
});

describe("calendar-cache.json: bản lưu tạm mã hóa (docs/privacy.md)", () => {
  it("tiêu đề, địa điểm cuộc họp không nằm dạng rõ trên đĩa; mở lại app vẫn đọc được", async () => {
    const a = open({ codec, body: ics("Đàm phán sáp nhập", ["LOCATION:Phòng kín 7"]) }); await add(a, 1); a.svc.mainModule.stop();
    const raw = readFileSync(join(a.dir, "calendar-cache.json"), "utf8");
    expect(raw).not.toMatch(/Đàm phán|Phòng kín/); expect(raw.startsWith("AIENC1:")).toBe(true);
    expect(existsSync(join(a.dir, "calendar-cache.json.bak"))).toBe(false);
    expect(open({ dir: a.dir, codec }).svc.state().items[0]).toMatchObject({ title: "Đàm phán sáp nhập" });
  });
  it("bản cũ dạng rõ → đọc được và được ghi lại dạng mã hóa ngay lúc mở", async () => {
    const a = open({ body: ics("Đàm phán sáp nhập") }); await add(a, 1);
    expect(readFileSync(join(a.dir, "calendar-cache.json"), "utf8")).toContain("Đàm phán");
    expect(open({ dir: a.dir, codec }).svc.state().items).toHaveLength(1);
    expect(readFileSync(join(a.dir, "calendar-cache.json"), "utf8")).not.toContain("Đàm phán");
  });
});

describe("nhắc bung ngắn ở nhiều mốc", () => {
  it("sự kiện thường nhắc trước 60 và 15 phút → mốc 15 phút cũng hiện (không hết hạn sẵn theo mốc 60)", async () => {
    const h = open({ settings: { reminders: { ...DEFAULT_REMINDER_SETTINGS, offsets: [60, 15], escalate: false } } });
    h.svc.mainModule.start(h.ctx); await add(h, 1);
    const one = () => [...h.acts.values()].find((a) => a.key.startsWith("remind:"))!;
    h.at(START - 60 * MIN); expect(one().persistent).toBe(false); expect(one().expiresAt).toBe(START - 60 * MIN + 8000);
    h.at(START - 40 * MIN); expect(one().expiresAt!).toBeLessThan(START - 40 * MIN); // giữa hai mốc: không bung lại
    h.at(START - 15 * MIN); expect(one().expiresAt).toBe(START - 15 * MIN + 8000); expect(one().createdAt).toBe(START - 15 * MIN);
    h.svc.mainModule.stop();
  });
});

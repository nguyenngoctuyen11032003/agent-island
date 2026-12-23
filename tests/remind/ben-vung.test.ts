// Lời nhắc bền vững: đĩa lỗi, tệp bị khóa lúc mở app, đổi múi giờ, giờ không tồn tại (đổi giờ mùa hè).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeClock, Scheduler } from "../../src/core/scheduler";
import { fixedZone, nextRepeat, type Zone } from "../../src/core/rmd-time";
import { createRemindService, type RemindNotification } from "../../src/main/remind/service";
import { createReminderStore } from "../../src/main/remind/store";
import { realFs, type PermFs } from "../../src/main/permrules/fs";
import { at, flush, makeRig, MIN, T0, type Rig } from "./rig";

const rigs: Rig[] = [];
const rig = (o = {}) => { const r = makeRig(o); rigs.push(r); return r; };
afterEach(() => { while (rigs.length) rigs.pop()!.cleanup(); });
const H = 60 * MIN;

describe("không báo xong giả", () => {
  it("đĩa không ghi được → thêm nhắc báo lỗi, không để nhắc ma sẽ mất khi tắt app", () => {
    const r = rig(); mkdirSync(`${r.file}.tmp`, { recursive: true });
    const out = r.svc.add({ text: "nộp báo cáo", trigger: { kind: "time", at: T0 + H } });
    expect(out).toMatchObject({ ok: false, code: "internal" });
    expect(r.svc.list().pending).toEqual([]); expect(r.svc.armedCount().time).toBe(0);
    rmSync(`${r.file}.tmp`, { recursive: true });
    expect(r.svc.add({ text: "nộp báo cáo", trigger: { kind: "time", at: T0 + H } }).ok).toBe(true);
  });
});

describe("reminders.json bị khóa lúc mở app (diệt virus, đồng bộ đám mây)", () => {
  function locked() {
    const base = rig({ start: false });
    writeFileSync(base.file, JSON.stringify({ v: 1, items: [{ id: "a", text: "họp giao ban", trigger: { kind: "time", at: T0 + 10 * MIN }, createdAt: 1 }] }));
    const lock = { on: true };
    const fs: PermFs = { ...realFs, readFileSync: (p, e) => { if (lock.on && p === base.file) throw Object.assign(new Error("busy"), { code: "EBUSY" }); return realFs.readFileSync(p, e); } };
    const clock = new FakeClock(T0), sched = new Scheduler(clock), fired: RemindNotification[] = [];
    const store = createReminderStore({ file: base.file, now: () => clock.now(), fs });
    const svc = createRemindService({ store, scheduler: sched, now: () => clock.now(), zone: fixedZone(420), settings: () => ({ reminders: true, apps: false }), listProcessNames: async () => [], notify: (n) => { fired.push(n); } });
    const run = async (ms: number) => { for (let i = 0; i < ms; i += 1000) { clock.advance(1000); await flush(); } };
    return { file: base.file, lock, svc, fired, run, sched };
  }
  it("tự đọc lại khi khóa nhả, nhắc vẫn nổ đúng giờ", async () => {
    const x = locked(); x.svc.start(); expect(x.svc.list().pending).toEqual([]);
    await x.run(8000); x.lock.on = false; await x.run(30_000);
    expect(x.svc.list().pending.map((r) => r.text)).toEqual(["họp giao ban"]);
    await x.run(10 * MIN); expect(x.fired.map((f) => f.text)).toEqual(["họp giao ban"]);
    x.svc.stop();
  });
  it("thêm nhắc mới sau khi khóa nhả → nhắc cũ còn nguyên trên đĩa", () => {
    const x = locked(); x.svc.start(); x.lock.on = false;
    expect(x.svc.add({ text: "gọi khách", trigger: { kind: "time", at: T0 + H } }).ok).toBe(true);
    expect((JSON.parse(readFileSync(x.file, "utf8")) as { items: Array<{ text: string }> }).items.map((i) => i.text)).toEqual(["họp giao ban", "gọi khách"]);
    x.svc.stop();
  });
  it("đang khóa mà thêm nhắc → báo lỗi, không đè tệp cũ", () => {
    const x = locked(); x.svc.start();
    expect(x.svc.add({ text: "gọi khách", trigger: { kind: "time", at: T0 + H } })).toMatchObject({ ok: false, code: "internal" });
    expect(readFileSync(x.file, "utf8")).toContain("họp giao ban");
    x.svc.stop();
  });
});

/** Múi giờ thử: giờ mùa hè kiểu Mỹ (+60 phút trong khoảng [on, off)); make() ở giờ không tồn tại dời lên 1 giờ như Date của JS. */
function dstZone(std: number, on: number, off: number): Zone {
  const offs = (e: number) => std + (e >= on && e < off ? 60 : 0);
  return {
    parts: (e) => fixedZone(offs(e)).parts(e),
    make: (y, mo, d, h, mi) => {
      const a = fixedZone(std + 60).make(y, mo, d, h, mi), b = fixedZone(std).make(y, mo, d, h, mi);
      return a >= on && a < off ? a : b;
    },
  };
}

describe("nhắc lặp giữ đúng giờ trên đồng hồ", () => {
  it("02:30 mỗi ngày qua đêm đổi giờ mùa hè (02:30 không tồn tại) → hôm sau trở lại 02:30, không trôi sang 03:30 mãi", () => {
    const std = fixedZone(-300);
    const on = std.make(2027, 3, 14, 2, 0), off = std.make(2027, 11, 7, 1, 0), z = dstZone(-300, on, off);
    let t = z.make(2027, 3, 13, 2, 30); const wall = 2 * 60 + 30;
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) { t = nextRepeat(z, t, t, "daily", wall); const p = z.parts(t); seen.push(`${p.d} ${p.h}:${p.mi}`); }
    expect(seen).toEqual(["14 3:30", "15 2:30", "16 2:30"]);
  });
  it("bay sang nước khác: nhắc 09:00 mỗi ngày vẫn nổ lúc 09:00 giờ nơi đến", async () => {
    const a = rig();
    expect(a.svc.add({ text: "uống thuốc", trigger: { kind: "time", at: at(2026, 12, 18, 9, 0) }, repeat: "daily" }).ok).toBe(true);
    a.svc.stop();
    // Mở lại app ở Tokyo (+540) lúc 05:00 sáng giờ Tokyo ngày 18.
    const tokyo = fixedZone(540), clock = new FakeClock(tokyo.make(2026, 12, 18, 5, 0)), sched = new Scheduler(clock), fired: number[] = [];
    const store = createReminderStore({ file: join(a.dir, "reminders.json"), now: () => clock.now() });
    const svc = createRemindService({ store, scheduler: sched, now: () => clock.now(), zone: tokyo, settings: () => ({ reminders: true, apps: false }), listProcessNames: async () => [], notify: () => { fired.push(clock.now()); } });
    svc.start();
    for (let i = 0; i < 30 * 60; i++) { clock.advance(MIN); await flush(); }
    expect(fired.map((t) => { const p = tokyo.parts(t); return `${p.d} ${p.h}:${String(p.mi).padStart(2, "0")}`; })).toEqual(["18 9:00", "19 9:00"]);
    svc.stop();
  });
  it("nhắc lặp do bản cũ lưu (chưa có giờ gốc) vẫn chạy như trước", async () => {
    const r = rig({ start: false });
    writeFileSync(r.file, JSON.stringify({ v: 1, items: [{ id: "a", text: "uống thuốc", trigger: { kind: "time", at: at(2026, 12, 17, 10, 30) }, createdAt: 1, repeat: "daily" }] }));
    const b = rig({ dir: r.dir }); await b.run(H, 60_000);
    expect(b.fired).toHaveLength(1); expect(b.svc.list().pending[0]!.trigger).toEqual({ kind: "time", at: at(2026, 12, 18, 10, 30) });
  });
});

describe("sửa/hủy lời nhắc khi danh sách trong bộ nhớ chỉ là bản lưu cũ (.bak)", () => {
  function rigged() {
    const base = rig({ start: false });
    const mk = (id: string) => ({ id, text: `nhắc ${id}`, trigger: { kind: "time", at: T0 + H }, createdAt: 1 });
    writeFileSync(base.file, JSON.stringify({ v: 1, items: [mk("a"), mk("b"), mk("moi")] }));
    writeFileSync(`${base.file}.bak`, JSON.stringify({ v: 1, items: [mk("a"), mk("b")] }));
    const lock = { on: true };
    const fs: PermFs = { ...realFs, readFileSync: (p, e) => { if (lock.on && p === base.file) throw Object.assign(new Error("busy"), { code: "EBUSY" }); return realFs.readFileSync(p, e); } };
    const store = createReminderStore({ file: base.file, now: () => T0, fs });
    return { lock, store, disk: () => (JSON.parse(readFileSync(base.file, "utf8")) as { items: Array<{ id: string; text: string }> }).items };
  }
  it("khóa vừa nhả: hủy/sửa trên danh sách đầy đủ, lời nhắc mới nhất còn nguyên", () => {
    const x = rigged(); x.lock.on = false;
    expect(x.store.remove("a")).toBe(true);
    expect(x.disk().map((i) => i.id)).toEqual(["b", "moi"]);
    const y = rigged(); y.lock.on = false;
    expect(y.store.update("b", (r) => { r.text = "đổi"; })?.text).toBe("đổi");
    expect(y.disk().map((i) => i.text)).toEqual(["nhắc a", "đổi", "nhắc moi"]);
  });
  it("còn khóa: không báo đã hủy/sửa, không đụng tệp", () => {
    const x = rigged();
    expect(x.store.remove("a")).toBe(false);
    expect(x.store.update("b", (r) => { r.text = "đổi"; })).toBeUndefined();
    expect(x.store.prune()).toBe(0);
    x.lock.on = false;
    expect(x.store.list().map((i) => i.id)).toEqual(["a", "b", "moi"]);
  });
});

import { afterEach, describe, expect, it } from "vitest";
import { Scheduler } from "../../src/core/scheduler";
import { createRemindService } from "../../src/main/remind/service";
import { createReminderStore } from "../../src/main/remind/store";
import { MIN, T0, Z, at, flush, makeRig, type Rig } from "./rig";

const rigs: Rig[] = [];
const rig = (o: Parameters<typeof makeRig>[0] = {}) => { const r = makeRig(o); rigs.push(r); return r; };
afterEach(() => { while (rigs.length) rigs.pop()?.cleanup(); });

const addTime = (r: Rig, minutes: number, text = "uống thuốc", repeat?: "daily" | "weekdays") => {
  const x = r.svc.add({ text, trigger: { kind: "time", at: r.clock.now() + minutes * MIN }, repeat });
  if (!x.ok) throw new Error(x.code);
  return x.reminder;
};
const addApp = (r: Rig, app: string, text = "kiểm tra") => {
  const x = r.svc.add({ text, trigger: { kind: "app", app } });
  if (!x.ok) throw new Error(x.code);
  return x.reminder;
};

describe("nhắc theo giờ", () => {
  it("bắn đúng giờ, đúng một lần, rồi chuyển sang đã bắn", async () => {
    const r = rig();
    const x = addTime(r, 10);
    await r.run(9 * MIN);
    expect(r.fired).toHaveLength(0);
    await r.run(2 * MIN);
    expect(r.fired).toHaveLength(1);
    expect(r.fired[0]).toMatchObject({ title: "Nhắc việc", text: "uống thuốc", late: false });
    expect(r.fired[0]?.reminder.id).toBe(x.id);
    await r.run(60 * MIN);
    expect(r.fired).toHaveLength(1);
    const l = r.svc.list();
    expect(l.pending).toHaveLength(0);
    expect(l.fired.map((f) => f.id)).toEqual([x.id]);
    expect(l.fired[0]?.firedAt).toBeGreaterThanOrEqual(x.trigger.kind === "time" ? x.trigger.at : 0);
  });

  it("danh sách chờ sắp theo giờ gần nhất trước, nhắc theo ứng dụng ở cuối", () => {
    const r = rig();
    addApp(r, "code.exe", "a");
    addTime(r, 30, "c");
    addTime(r, 5, "b");
    expect(r.svc.list().pending.map((p) => p.text)).toEqual(["b", "c", "a"]);
  });

  it("bền qua khởi động lại: app đóng lúc đến giờ → bắn bù MỘT lần, ghi trễ bao lâu", async () => {
    const r1 = rig();
    addTime(r1, 10, "họp");
    addTime(r1, 20, "gọi");
    r1.svc.stop(); r1.sched.dispose();
    // Mở lại app sau 45 phút (cùng thư mục dữ liệu, bộ lập lịch mới).
    const r2 = rig({ dir: r1.dir, startAt: T0 + 45 * MIN });
    expect(r2.fired.map((f) => f.text).sort()).toEqual(["gọi", "họp"]);
    expect(r2.fired.every((f) => f.late)).toBe(true);
    expect(r2.fired.find((f) => f.text === "họp")?.title).toBe("Nhắc việc (trễ 35 phút)");
    await r2.run(10 * MIN);
    expect(r2.fired).toHaveLength(2); // không bắn lại
    expect(r2.svc.list().pending).toHaveLength(0);
    // Và lần mở thứ ba không bắn nữa.
    r2.svc.stop(); r2.sched.dispose();
    const r3 = rig({ dir: r1.dir, startAt: T0 + 120 * MIN });
    expect(r3.fired).toHaveLength(0);
  });

  it("lời nhắc chưa tới giờ vẫn được gắn lại sau khởi động lại", async () => {
    const r1 = rig();
    addTime(r1, 30, "sau");
    r1.svc.stop(); r1.sched.dispose();
    const r2 = rig({ dir: r1.dir, startAt: T0 + 10 * MIN });
    expect(r2.fired).toHaveLength(0);
    expect(r2.svc.armedCount().time).toBe(1);
    await r2.run(21 * MIN);
    expect(r2.fired).toHaveLength(1);
    expect(r2.fired[0]?.late).toBe(false);
  });

  it("máy ngủ (giờ tường nhảy, bộ hẹn đơn điệu đứng): refresh() + onResume() chỉ bắn đúng một lần", async () => {
    const r = rig();
    addTime(r, 30, "dậy đi");
    r.clock.jump(2 * 3_600_000); // ngủ 2 giờ
    r.svc.refresh();
    r.sched.onResume();
    await flush();
    await r.run(5000);
    expect(r.fired).toHaveLength(1);
    expect(r.fired[0]?.late).toBe(true);
    expect(r.fired[0]?.title).toMatch(/^Nhắc việc \(trễ 1 giờ 30 phút\)$/);
  });

  it("máy ngủ: chỉ riêng bộ lập lịch báo dậy (onResume) cũng bắn bù đúng một lần", async () => {
    const r = rig();
    addTime(r, 30, "dậy đi");
    r.clock.jump(2 * 3_600_000);
    r.sched.onResume();
    await r.run(5000);
    expect(r.fired).toHaveLength(1);
    expect(r.fired[0]?.late).toBe(true);
  });

  it("đồng hồ lùi: không bắn sớm", async () => {
    const r = rig();
    addTime(r, 30, "x");
    r.clock.jump(-20 * MIN);
    r.sched.onTimeChange();
    await r.run(40 * MIN);
    expect(r.fired).toHaveLength(0);
    await r.run(15 * MIN);
    expect(r.fired).toHaveLength(1);
  });

  it("nhắc hàng ngày: bắn rồi dời sang ngày mai; bỏ lỡ nhiều ngày chỉ bắn một lần rồi dời tới lần tương lai kế", async () => {
    const r1 = rig();
    const x = r1.svc.add({ text: "uống nước", trigger: { kind: "time", at: at(2026, 12, 18, 7, 0) }, repeat: "daily" });
    expect(x.ok).toBe(true);
    await r1.run(21 * 3_600_000 + 5 * MIN, 5 * MIN); // tới 07:05 ngày 18
    expect(r1.fired).toHaveLength(1);
    expect(r1.svc.list().pending[0]?.trigger).toEqual({ kind: "time", at: at(2026, 12, 19, 7, 0) });
    expect(r1.svc.list().fired).toHaveLength(0); // nhắc lặp luôn ở danh sách chờ
    r1.svc.stop(); r1.sched.dispose();
    // Không mở app 3 ngày.
    const r2 = rig({ dir: r1.dir, startAt: at(2026, 12, 22, 9, 0) });
    expect(r2.fired).toHaveLength(1);
    expect(r2.fired[0]?.late).toBe(true);
    expect(r2.svc.list().pending[0]?.trigger).toEqual({ kind: "time", at: at(2026, 12, 23, 7, 0) });
  });

  it("nhắc các ngày trong tuần bỏ qua cuối tuần", async () => {
    const fri = at(2026, 12, 18, 8, 30);
    const r = rig({ startAt: at(2026, 12, 18, 8, 0) });
    r.svc.add({ text: "họp nhanh", trigger: { kind: "time", at: fri }, repeat: "weekdays" });
    await r.run(31 * MIN, 30_000);
    expect(r.fired).toHaveLength(1);
    expect(r.svc.list().pending[0]?.trigger).toEqual({ kind: "time", at: at(2026, 12, 21, 8, 30) });
  });

  it("hoãn nhắc một lần sau khi bắn: bắn lại sau số phút đã chọn", async () => {
    const r = rig();
    const x = addTime(r, 5, "uống thuốc");
    await r.run(6 * MIN);
    expect(r.fired).toHaveLength(1);
    const s = r.svc.snooze(x.id, 15);
    expect(s?.firedAt).toBeUndefined();
    expect(r.svc.list().pending).toHaveLength(1);
    await r.run(14 * MIN);
    expect(r.fired).toHaveLength(1);
    await r.run(2 * MIN);
    expect(r.fired).toHaveLength(2);
  });

  it("hoãn nhắc lặp: thêm một lần nhắc sớm, KHÔNG đổi lịch lặp", async () => {
    const r = rig();
    const x = r.svc.add({ text: "r", trigger: { kind: "time", at: at(2026, 12, 18, 7, 0) }, repeat: "daily" });
    if (!x.ok) throw new Error();
    r.svc.snooze(x.reminder.id, 30);
    await r.run(31 * MIN);
    expect(r.fired).toHaveLength(1);
    const p = r.svc.list().pending[0];
    expect(p?.trigger).toEqual({ kind: "time", at: at(2026, 12, 18, 7, 0) });
    expect(p?.snoozeUntil).toBeUndefined();
    await r.run(21 * 3_600_000, 5 * MIN);
    expect(r.fired).toHaveLength(2);
  });

  it("hoãn mặc định 10 phút, giới hạn 1..1440", () => {
    const r = rig();
    const x = addTime(r, 60);
    const t = r.clock.now();
    expect(r.svc.snooze(x.id)?.trigger).toEqual({ kind: "time", at: t + 10 * MIN });
    expect(r.svc.snooze(x.id, 0)?.trigger).toEqual({ kind: "time", at: t + MIN });
    expect(r.svc.snooze(x.id, 99999)?.trigger).toEqual({ kind: "time", at: t + 1440 * MIN });
    expect(r.svc.snooze("khong-co", 5)).toBeUndefined();
  });

  it("hủy: không bắn, gỡ bộ hẹn", async () => {
    const r = rig();
    const x = addTime(r, 5);
    expect(r.sched.list()).toContain(`rmd:t:${x.id}`);
    expect(r.svc.cancel(x.id)).toBe(true);
    expect(r.sched.list()).toEqual([]);
    await r.run(10 * MIN);
    expect(r.fired).toHaveLength(0);
    expect(r.svc.cancel(x.id)).toBe(false);
  });

  it("từ chối giờ quá khứ, nội dung rỗng/quá dài, điều kiện sai, quá nhiều lời nhắc", () => {
    const r = rig();
    const t = r.clock.now();
    expect(r.svc.add({ text: "x", trigger: { kind: "time", at: t - 1 } })).toMatchObject({ ok: false, code: "past" });
    expect(r.svc.add({ text: "x", trigger: { kind: "time", at: t } })).toMatchObject({ ok: false, code: "past" });
    expect(r.svc.add({ text: "   ", trigger: { kind: "time", at: t + MIN } })).toMatchObject({ ok: false, code: "invalid" });
    expect(r.svc.add({ text: "a".repeat(201), trigger: { kind: "time", at: t + MIN } })).toMatchObject({ ok: false, code: "invalid" });
    expect(r.svc.add({ text: "x", trigger: { kind: "time", at: NaN } })).toMatchObject({ ok: false, code: "invalid" });
    expect(r.svc.add({ text: "x", trigger: { kind: "time", at: t + 10 * 365 * 86_400_000 } })).toMatchObject({ ok: false, code: "invalid" });
    expect(r.svc.add({ text: "x", trigger: { kind: "app", app: "<bad>" } })).toMatchObject({ ok: false, code: "invalid" });
    expect(r.svc.add({ text: "x", trigger: { kind: "zzz" } as never })).toMatchObject({ ok: false, code: "invalid" });
    for (let i = 0; i < 100; i++) expect(r.svc.add({ text: `n${i}`, trigger: { kind: "time", at: t + (i + 1) * MIN } }).ok).toBe(true);
    expect(r.svc.add({ text: "n100", trigger: { kind: "time", at: t + 500 * MIN } })).toMatchObject({ ok: false, code: "limit" });
  });

  it("tắt nhắc trong cài đặt: không thêm được, bộ hẹn bị gỡ; bật lại thì bắn bù", async () => {
    const r = rig();
    addTime(r, 10);
    r.settings.reminders = false;
    r.svc.refresh();
    expect(r.sched.list()).toEqual([]);
    expect(r.svc.add({ text: "x", trigger: { kind: "time", at: r.clock.now() + MIN } })).toMatchObject({ ok: false, code: "disabled" });
    await r.run(30 * MIN, 5 * MIN);
    expect(r.fired).toHaveLength(0);
    r.settings.reminders = true;
    r.svc.refresh();
    expect(r.fired).toHaveLength(1);
    expect(r.fired[0]?.late).toBe(true);
    expect(r.svc.list().enabled).toBe(true);
  });

  it("onChanged được gọi khi thêm/hủy/hoãn/bắn", async () => {
    const r = rig();
    const x = addTime(r, 1);
    const n1 = r.changes.n;
    expect(n1).toBeGreaterThan(0);
    await r.run(2 * MIN);
    expect(r.changes.n).toBeGreaterThan(n1);
    const n2 = r.changes.n;
    r.svc.snooze(x.id, 5);
    r.svc.cancel(x.id);
    expect(r.changes.n).toBeGreaterThan(n2 + 1);
  });

  it("title tiếng Anh", async () => {
    const r = rig({ lang: "en" });
    addTime(r, 1, "call");
    await r.run(2 * MIN);
    expect(r.fired[0]?.title).toBe("Reminder");
  });

  it("dọn: nhắc đã bắn giữ tối đa 50 mục", async () => {
    const r = rig();
    for (let i = 0; i < 60; i++) { addTime(r, 1, `n${i}`); await r.run(2 * MIN, MIN); }
    expect(r.fired).toHaveLength(60);
    expect(r.svc.list().fired.length).toBeLessThanOrEqual(50);
  });

  it("lỗi trong notify không làm hỏng dịch vụ", async () => {
    const r = rig();
    const svc = createRemindService({ store: createReminderStore({ file: r.file + ".2", now: () => r.clock.now() }), scheduler: r.sched, now: () => r.clock.now(), zone: Z, settings: () => ({ reminders: true, apps: true }), listProcessNames: async () => [], notify: () => { throw new Error("boom"); } });
    svc.start();
    const x = svc.add({ text: "a", trigger: { kind: "time", at: r.clock.now() + MIN } });
    expect(x.ok).toBe(true);
    await r.run(2 * MIN);
    expect(svc.list().fired).toHaveLength(1);
    svc.stop();
  });

  it("dùng được với đúng lớp Scheduler của lõi (giao diện TimeScheduler)", () => {
    const r = rig();
    const s: import("../../src/main/remind/service").TimeScheduler = r.sched;
    expect(s).toBeInstanceOf(Scheduler);
  });
});

describe("không tốn CPU khi rảnh", () => {
  it("không có lời nhắc nào: không có tác vụ nào trong bộ lập lịch, không dò tiến trình", async () => {
    const r = rig();
    expect(r.sched.list()).toEqual([]);
    await r.run(60_000);
    expect(r.procs.calls).toBe(0);
    expect(r.svc.armedCount()).toEqual({ time: 0, apps: false });
  });

  it("chỉ có nhắc theo giờ: không dò tiến trình", async () => {
    const r = rig();
    addTime(r, 30);
    await r.run(60_000);
    expect(r.procs.calls).toBe(0);
    expect(r.sched.has("rmd:apps")).toBe(false);
  });

  it("thêm nhắc ứng dụng thì bật dò; hủy nhắc cuối cùng thì tắt dò", async () => {
    const r = rig();
    const x = addApp(r, "code.exe");
    expect(r.sched.has("rmd:apps")).toBe(true);
    await r.run(30_000);
    expect(r.procs.calls).toBeGreaterThan(3);
    r.svc.cancel(x.id);
    expect(r.sched.has("rmd:apps")).toBe(false);
    const c = r.procs.calls;
    await r.run(60_000);
    expect(r.procs.calls).toBe(c);
  });

  it("nhắc ứng dụng đã bắn thì ngừng dò", async () => {
    const r = rig();
    addApp(r, "code.exe");
    await r.run(6000);
    r.procs.list.push("Code.exe");
    await r.run(6000);
    expect(r.fired).toHaveLength(1);
    expect(r.sched.has("rmd:apps")).toBe(false);
  });

  it("tắt nhắc theo ứng dụng trong cài đặt: ngừng dò, không thêm được; bật lại thì dò tiếp", async () => {
    const r = rig();
    addApp(r, "code.exe");
    r.settings.apps = false;
    r.svc.refresh();
    expect(r.sched.has("rmd:apps")).toBe(false);
    expect(r.svc.add({ text: "x", trigger: { kind: "app", app: "chrome.exe" } })).toMatchObject({ ok: false, code: "apps-disabled" });
    r.settings.apps = true;
    r.svc.refresh();
    expect(r.sched.has("rmd:apps")).toBe(true);
  });

  it("stop() gỡ mọi bộ hẹn", () => {
    const r = rig();
    addTime(r, 5); addApp(r, "code.exe");
    r.svc.stop();
    expect(r.sched.list()).toEqual([]);
    expect(r.svc.armedCount()).toEqual({ time: 0, apps: false });
  });
});

describe("nhắc theo ứng dụng", () => {
  it("chỉ bắn khi tiến trình XUẤT HIỆN mới; chu kỳ 5 giây", async () => {
    const r = rig();
    addApp(r, "code.exe", "commit code");
    await r.run(30_000);
    expect(r.fired).toHaveLength(0);
    const calls = r.procs.calls;
    expect(calls).toBeGreaterThanOrEqual(5);
    expect(calls).toBeLessThanOrEqual(8); // ~ 30 s / 5 s (+ lần dò nền)
    r.procs.list.push("Code.exe");
    await r.run(6000);
    expect(r.fired).toHaveLength(1);
    expect(r.fired[0]).toMatchObject({ text: "commit code", late: false });
    expect(r.fired[0]?.reminder.trigger).toEqual({ kind: "app", app: "code.exe" });
    expect(r.svc.list().fired).toHaveLength(1);
  });

  it("ứng dụng đã chạy sẵn lúc đặt nhắc: không bắn; tắt rồi mở lại mới bắn", async () => {
    const r = rig({ procs: ["explorer.exe", "chrome.exe"] });
    addApp(r, "chrome.exe");
    await r.run(30_000);
    expect(r.fired).toHaveLength(0);
    r.procs.list = ["explorer.exe"];
    await r.run(10_000);
    expect(r.fired).toHaveLength(0);
    r.procs.list = ["explorer.exe", "chrome.exe"];
    await r.run(6000);
    expect(r.fired).toHaveLength(1);
  });

  it("đặt nhắc lúc ứng dụng đã chạy khi dò đang bật: baseline lấy ngay, không bắn nhầm", async () => {
    const r = rig();
    addApp(r, "slack.exe", "đầu tiên"); // bật dò
    await r.run(10_000);
    r.procs.list.push("slack.exe", "zoom.exe");
    await r.run(6000); // slack xuất hiện → bắn nhắc đầu
    expect(r.fired.map((f) => f.text)).toEqual(["đầu tiên"]);
    addApp(r, "zoom.exe", "zoom"); // zoom đã chạy sẵn
    await r.run(20_000);
    expect(r.fired).toHaveLength(1);
  });

  it("danh sách rỗng hoặc lỗi dò không bị coi là 'ứng dụng đã tắt rồi mở lại'", async () => {
    const r = rig({ procs: ["explorer.exe", "code.exe"] });
    addApp(r, "code.exe");
    await r.run(10_000);
    r.procs.list = []; // lần đọc hỏng
    await r.run(10_000);
    r.procs.list = ["explorer.exe", "code.exe"];
    r.procs.throwNext = true;
    await r.run(10_000);
    expect(r.fired).toHaveLength(0);
  });

  it("chống dội: ứng dụng khởi động lại liên tục không bắn thêm nhắc thứ hai trong thời gian chờ", async () => {
    const r = rig();
    addApp(r, "code.exe", "một");
    await r.run(6000);
    r.procs.list.push("code.exe");
    await r.run(6000);
    expect(r.fired.map((f) => f.text)).toEqual(["một"]);
    addApp(r, "code.exe", "hai");
    r.procs.list = r.procs.list.filter((n) => n !== "code.exe");
    await r.run(6000);
    r.procs.list.push("code.exe"); // mở lại sau ~6 s: trong thời gian chống dội 30 s
    await r.run(6000);
    expect(r.fired.map((f) => f.text)).toEqual(["một"]);
    r.procs.list = r.procs.list.filter((n) => n !== "code.exe");
    await r.run(40_000);
    r.procs.list.push("code.exe");
    await r.run(6000);
    expect(r.fired.map((f) => f.text)).toEqual(["một", "hai"]);
  });

  it("bí danh nhiều tiến trình: Teams (teams.exe) khớp nhắc ms-teams.exe", async () => {
    const r = rig();
    addApp(r, "ms-teams.exe");
    await r.run(6000);
    r.procs.list.push("Teams.exe");
    await r.run(6000);
    expect(r.fired).toHaveLength(1);
  });

  it("hoãn nhắc ứng dụng: bỏ qua lần mở trong thời gian hoãn", async () => {
    const r = rig();
    const x = addApp(r, "code.exe");
    r.svc.snooze(x.id, 5);
    await r.run(6000);
    r.procs.list.push("code.exe");
    await r.run(6000);
    expect(r.fired).toHaveLength(0);
    r.procs.list = r.procs.list.filter((n) => n !== "code.exe");
    await r.run(5 * MIN);
    r.procs.list.push("code.exe");
    await r.run(6000);
    expect(r.fired).toHaveLength(1);
  });

  it("nhắc ứng dụng bền qua khởi động lại; ứng dụng đang chạy sẵn lúc mở app không bắn", async () => {
    const r1 = rig();
    addApp(r1, "code.exe");
    r1.svc.stop(); r1.sched.dispose();
    const r2 = rig({ dir: r1.dir, procs: ["explorer.exe", "code.exe"] });
    expect(r2.svc.list().pending).toHaveLength(1);
    await r2.run(20_000);
    expect(r2.fired).toHaveLength(0);
    r2.procs.list = ["explorer.exe"];
    await r2.run(6000);
    r2.procs.list.push("code.exe");
    await r2.run(6000);
    expect(r2.fired).toHaveLength(1);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAudioService, type AudioDeps } from "../../src/main/audio/audio";
import { APP_A, DEV_1, DEV_2, fakeLauncher, listMsg } from "./fake";
import type { AudioState } from "../../src/core/ent-types";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
afterEach(() => { vi.useRealTimers(); });

function make(over: Partial<AudioDeps> = {}) {
  const f = fakeLauncher();
  const logs: string[] = [];
  const svc = createAudioService({ launch: f.launch, now: () => Date.now(), log: (m) => logs.push(m), platform: "win32", ...over });
  const events: AudioState[] = [];
  svc.onChange((s) => events.push(s));
  return { svc, f, logs, events };
}
/** Khởi động và cho helper đầu tiên in list. */
function up(over: Partial<AudioDeps> = {}, msg: Record<string, unknown> = listMsg()) {
  const m = make(over);
  m.svc.start();
  m.f.helpers[0]!.say({ t: "ready" });
  m.f.helpers[0]!.say(msg);
  return m;
}

describe("vòng đời (nạp lười)", () => {
  it("chưa start thì không sinh helper, state() null", () => {
    const { svc, f } = make();
    expect(f.helpers.length).toBe(0);
    expect(svc.state()).toBeNull();
  });
  it("start sinh đúng một helper và gửi list; gọi lại start không sinh thêm", () => {
    const { svc, f } = make();
    svc.start(); svc.start();
    expect(f.helpers.length).toBe(1);
    expect(f.helpers[0]!.sent).toEqual(["list"]);
  });
  it("list đầu tiên thành cache; stop kill helper và xóa cache", () => {
    const { svc, f } = up();
    expect(svc.state()).toMatchObject({ available: true, apps: [APP_A, expect.anything()], canSwitchDevice: false });
    svc.stop();
    expect(f.helpers[0]!.killed).toBe(true);
    expect(svc.state()).toBeNull();
  });
  it("sau stop, sự kiện muộn của helper cũ bị bỏ qua và không tự khởi động lại", () => {
    const { svc, f, events } = up();
    const n = events.length;
    svc.stop();
    f.helpers[0]!.say(listMsg({ master: { volume: 0.9, muted: false, peak: 0 } }));
    f.helpers[0]!.die(1);
    vi.advanceTimersByTime(60_000);
    expect(f.helpers.length).toBe(1);
    expect(svc.state()).toBeNull();
    expect(events.length).toBe(n);
  });
  it("ngoài Windows: available:false, reason not-windows, không sinh helper", () => {
    const { svc, f, events } = make({ platform: "linux" });
    svc.start();
    expect(f.helpers.length).toBe(0);
    expect(svc.state()).toMatchObject({ available: false, reason: "not-windows", apps: [], devices: [] });
    expect(events.length).toBe(1);
    expect(svc.setVolume("master", 0.5)).toBe(false);
    expect(svc.meter(true)).toBe(false);
  });
  it("dòng lạ từ helper chỉ ghi log, không làm hỏng trạng thái", () => {
    const { svc, f, logs } = up();
    f.helpers[0]!.say("rác rưởi");
    expect(svc.state()?.available).toBe(true);
    expect(logs.some((l) => l.includes("bỏ dòng lạ"))).toBe(true);
  });
});

describe("kiểm tham số", () => {
  it("setVolume: kẹp 0..1, gửi đúng lệnh, cập nhật lạc quan", () => {
    const { svc, f } = up();
    const h = f.helpers[0]!;
    expect(svc.setVolume("master", 1.7)).toBe(true);
    expect(svc.setVolume(APP_A.id, -2)).toBe(true);
    expect(svc.setVolume("master", 0.25)).toBe(true);
    expect(h.sent.slice(1)).toEqual(["vol:master:1.000", `vol:${APP_A.id}:0.000`, "vol:master:0.250"]);
    expect(svc.state()?.master.volume).toBe(0.25);
    expect(svc.state()?.apps[0]?.volume).toBe(0);
  });
  it("setVolume: từ chối NaN/Infinity/không phải số, id xấu hoặc không biết", () => {
    const { svc, f } = up();
    const h = f.helpers[0]!;
    for (const v of [NaN, Infinity, -Infinity, "0.5" as unknown as number, null as unknown as number]) expect(svc.setVolume("master", v)).toBe(false);
    for (const id of ["", "a:b", "master:1", "vol", "chrome|ffffffff", "x\ny", "a;b"]) expect(svc.setVolume(id, 0.5)).toBe(false);
    expect(h.sent).toEqual(["list"]);
  });
  it("setMute: boolean chặt, id phải biết", () => {
    const { svc, f } = up();
    const h = f.helpers[0]!;
    expect(svc.setMute("master", true)).toBe(true);
    expect(svc.setMute(APP_A.id, false)).toBe(true);
    expect(svc.setMute(APP_A.id, 1 as unknown as boolean)).toBe(false);
    expect(svc.setMute("la|00000000", true)).toBe(false);
    expect(h.sent.slice(1)).toEqual(["mute:master:1", `mute:${APP_A.id}:0`]);
    expect(svc.state()?.master.muted).toBe(true);
  });
  it("chưa có dữ liệu (helper chưa in list) thì từ chối đặt", () => {
    const { svc, f } = make();
    svc.start();
    expect(svc.setVolume("master", 0.5)).toBe(false);
    expect(f.helpers[0]!.sent).toEqual(["list"]);
  });
  it("chưa start thì mọi lệnh trả false", async () => {
    const { svc } = make();
    expect(svc.setVolume("master", 0.5)).toBe(false);
    expect(svc.setMute("master", true)).toBe(false);
    expect(svc.meter(true)).toBe(false);
    expect(await svc.setDevice(DEV_1.id)).toEqual({ ok: false, error: "switch-disabled" });
  });
});

describe("đổi thiết bị (API không chính thức)", () => {
  it("allowSwitch=false: từ chối, KHÔNG gửi gì cho helper, canSwitchDevice=false", async () => {
    const { svc, f } = up();
    expect(await svc.setDevice(DEV_2.id)).toEqual({ ok: false, error: "switch-disabled" });
    expect(f.opts[0]).toEqual({ allowSwitch: false });
    expect(f.helpers[0]!.sent).toEqual(["list"]);
    expect(svc.state()?.canSwitchDevice).toBe(false);
  });
  it("allowSwitch=true: gửi lệnh, chờ ack, trả ok", async () => {
    const { svc, f } = up({ allowSwitch: true });
    expect(f.opts[0]).toEqual({ allowSwitch: true });
    expect(svc.state()?.canSwitchDevice).toBe(true);
    const p = svc.setDevice(DEV_2.id);
    expect(f.helpers[0]!.sent).toContain(`device:${DEV_2.id}`);
    f.helpers[0]!.say({ t: "ack", cmd: "device", ok: true });
    expect(await p).toEqual({ ok: true });
  });
  it("helper từ chối: trả lỗi của helper", async () => {
    const { svc, f } = up({ allowSwitch: true });
    const p = svc.setDevice(DEV_2.id);
    f.helpers[0]!.say({ t: "ack", cmd: "device", ok: false, error: "hresult-0x80004005" });
    expect(await p).toEqual({ ok: false, error: "hresult-0x80004005" });
  });
  it("id sai/không có trong danh sách bị từ chối trước khi gửi; quá hạn không ack thì timeout", async () => {
    const { svc, f } = up({ allowSwitch: true, deviceTimeoutMs: 1000 });
    expect(await svc.setDevice("a:b")).toEqual({ ok: false, error: "bad-id" });
    expect(await svc.setDevice("master")).toEqual({ ok: false, error: "bad-id" });
    expect(await svc.setDevice("{0.0.0.00000000}.{zzz}")).toEqual({ ok: false, error: "device-not-found" });
    expect(f.helpers[0]!.sent).toEqual(["list"]);
    const p = svc.setDevice(DEV_2.id);
    vi.advanceTimersByTime(1000);
    expect(await p).toEqual({ ok: false, error: "timeout" });
  });
  it("helper chết khi đang chờ ack: trả lỗi helper-exited", async () => {
    const { svc, f } = up({ allowSwitch: true });
    const p = svc.setDevice(DEV_2.id);
    f.helpers[0]!.die(1);
    expect(await p).toEqual({ ok: false, error: "helper-exited" });
  });
  it("allowSwitch đổi lúc chạy: applySettings khởi động lại helper với cờ mới; cờ tắt thì chặn ngay", async () => {
    let allow = false;
    const { svc, f } = up({ allowSwitch: () => allow });
    allow = true;
    // Cờ bật nhưng helper cũ chưa có quyền: vẫn từ chối.
    expect(await svc.setDevice(DEV_2.id)).toEqual({ ok: false, error: "switch-disabled" });
    svc.applySettings();
    expect(f.helpers[0]!.killed).toBe(true);
    expect(f.opts[1]).toEqual({ allowSwitch: true });
    f.helpers[1]!.say(listMsg());
    expect(svc.state()?.canSwitchDevice).toBe(true);
    allow = false;
    expect(await svc.setDevice(DEV_2.id)).toEqual({ ok: false, error: "switch-disabled" });
  });
});

describe("giảm nhịp onChange", () => {
  it("không phát quá 10 lần/giây dù helper dồn dập, và luôn kết thúc ở giá trị mới nhất", () => {
    const { f, svc, events } = up();
    const h = f.helpers[0]!;
    const base = events.length;
    const stamps: number[] = [];
    svc.onChange(() => stamps.push(Date.now()));
    for (let i = 1; i <= 100; i++) {
      h.say(listMsg({ master: { volume: i / 200, muted: false, peak: 0 } }));
      vi.advanceTimersByTime(10);
    }
    vi.advanceTimersByTime(200);
    for (let i = 1; i < stamps.length; i++) expect(stamps[i]! - stamps[i - 1]!).toBeGreaterThanOrEqual(100);
    expect(stamps.length).toBeLessThanOrEqual(11);
    expect(events.length - base).toBe(stamps.length);
    expect(svc.state()?.master.volume).toBe(0.5);
    expect(events[events.length - 1]?.master.volume).toBe(0.5);
  });
  it("dữ liệu không đổi thì không phát", () => {
    const { f, events } = up();
    const n = events.length;
    for (let i = 0; i < 5; i++) { f.helpers[0]!.say(listMsg()); vi.advanceTimersByTime(500); }
    expect(events.length).toBe(n);
  });
  it("hủy đăng ký onChange hoạt động", () => {
    const { svc, f } = up();
    const seen: number[] = [];
    const off = svc.onChange(() => seen.push(1));
    f.helpers[0]!.say(listMsg({ master: { volume: 0.9, muted: false, peak: 0 } }));
    vi.advanceTimersByTime(200);
    expect(seen.length).toBe(1);
    off();
    f.helpers[0]!.say(listMsg({ master: { volume: 0.1, muted: false, peak: 0 } }));
    vi.advanceTimersByTime(200);
    expect(seen.length).toBe(1);
  });
  it("người nghe ném lỗi không làm hỏng dịch vụ", () => {
    const { svc, f, logs } = up();
    svc.onChange(() => { throw new Error("hỏng"); });
    f.helpers[0]!.say(listMsg({ master: { volume: 0.9, muted: false, peak: 0 } }));
    vi.advanceTimersByTime(200);
    expect(svc.state()?.master.volume).toBe(0.9);
    expect(logs.some((l) => l.includes("onChange lỗi"))).toBe(true);
  });
});

describe("tự khởi động lại helper", () => {
  it("chết thì chạy lại sau độ trễ lùi dần, gửi lại list và meter đang bật", () => {
    const { svc, f } = up();
    svc.meter(true);
    expect(f.helpers[0]!.sent).toContain("meter:1");
    f.helpers[0]!.die(1);
    expect(f.helpers.length).toBe(1);
    vi.advanceTimersByTime(499);
    expect(f.helpers.length).toBe(1);
    vi.advanceTimersByTime(1);
    expect(f.helpers.length).toBe(2);
    expect(f.helpers[1]!.sent).toEqual(["list", "meter:1"]);
    // lần chết thứ hai: chờ 1500 ms
    f.helpers[1]!.die(1);
    vi.advanceTimersByTime(1499);
    expect(f.helpers.length).toBe(2);
    vi.advanceTimersByTime(1);
    expect(f.helpers.length).toBe(3);
  });
  it("chết quá 3 lần: available:false, reason helper-failed, có phát onChange, lệnh bị từ chối", async () => {
    const { svc, f, events } = up({ allowSwitch: true });
    f.helpers[0]!.die(1);
    for (const wait of [500, 1500, 4000]) {
      vi.advanceTimersByTime(wait);
      f.helpers[f.helpers.length - 1]!.die(1, "Add-Type lỗi");
    }
    vi.advanceTimersByTime(600_000);
    expect(f.helpers.length).toBe(4); // 1 ban đầu + 3 lần chạy lại
    expect(svc.state()).toMatchObject({ available: false, reason: "helper-failed" });
    expect(events[events.length - 1]).toMatchObject({ available: false, reason: "helper-failed" });
    expect(svc.setVolume("master", 0.5)).toBe(false);
    expect(svc.meter(true)).toBe(false);
    expect(await svc.setDevice(DEV_2.id)).toMatchObject({ ok: false });
  });
  it("start() lại sau khi bỏ cuộc sẽ thử lại từ đầu", () => {
    const { svc, f } = up();
    f.helpers[0]!.die(1);
    for (const wait of [500, 1500, 4000]) { vi.advanceTimersByTime(wait); f.helpers[f.helpers.length - 1]!.die(1); }
    expect(svc.state()?.reason).toBe("helper-failed");
    svc.stop();
    svc.start();
    expect(f.helpers.length).toBe(5);
    f.helpers[4]!.say(listMsg());
    expect(svc.state()?.available).toBe(true);
  });
  it("sống đủ lâu thì bộ đếm lỗi được đặt lại", () => {
    const { svc, f } = up();
    f.helpers[0]!.die(1);
    vi.advanceTimersByTime(500); // helper 2
    f.helpers[1]!.say(listMsg());
    f.helpers[1]!.die(1);
    vi.advanceTimersByTime(1500); // helper 3
    f.helpers[2]!.say(listMsg());
    vi.advanceTimersByTime(61_000);
    f.helpers[2]!.die(1); // đã khỏe: tính là lần chết đầu -> 500 ms
    vi.advanceTimersByTime(500);
    expect(f.helpers.length).toBe(4);
    expect(svc.state()?.available).toBe(true);
  });
  it("không sinh được helper (launch ném lỗi) cũng đi qua cơ chế lùi dần rồi bỏ cuộc", () => {
    const launch = vi.fn(() => { throw new Error("không có powershell"); });
    const { svc } = make({ launch });
    svc.start();
    expect(launch).toHaveBeenCalledTimes(1);
    for (const wait of [500, 1500, 4000]) vi.advanceTimersByTime(wait);
    expect(launch).toHaveBeenCalledTimes(4);
    expect(svc.state()).toMatchObject({ available: false, reason: "helper-failed" });
  });
});

describe("đo mức đỉnh (meter)", () => {
  it("mặc định tắt: dịch vụ không bao giờ gửi meter:1 và bỏ qua tick peak lạc", () => {
    const { svc, f } = up();
    f.helpers[0]!.say({ t: "peak", master: 0.9, apps: { [APP_A.id]: 0.8 } });
    expect(f.helpers[0]!.sent).toEqual(["list"]);
    expect(svc.state()?.master.peak).toBe(0);
    expect(svc.state()?.apps[0]?.peak).toBe(0);
  });
  it("bật: gửi meter:1 một lần, nhận peak; tắt: gửi meter:0, đưa peak về 0 và bỏ tick muộn", () => {
    const { svc, f } = up();
    const h = f.helpers[0]!;
    expect(svc.meter(true)).toBe(true);
    expect(svc.meter(true)).toBe(true);
    h.say({ t: "peak", master: 0.9, apps: { [APP_A.id]: 0.8 } });
    expect(svc.state()?.master.peak).toBe(0.9);
    expect(svc.state()?.apps[0]?.peak).toBe(0.8);
    expect(svc.meter(false)).toBe(true);
    expect(h.sent.filter((l) => l.startsWith("meter:"))).toEqual(["meter:1", "meter:0"]);
    expect(svc.state()?.master.peak).toBe(0);
    h.say({ t: "peak", master: 0.5, apps: {} });
    expect(svc.state()?.master.peak).toBe(0);
  });
  it("tham số không phải boolean bị từ chối", () => {
    const { svc } = up();
    expect(svc.meter(1 as unknown as boolean)).toBe(false);
  });
  it("peak đổi liên tục vẫn bị giảm nhịp ≤ 10 lần/giây", () => {
    const { svc, f, events } = up();
    svc.meter(true);
    const base = events.length;
    for (let i = 0; i < 100; i++) { f.helpers[0]!.say({ t: "peak", master: (i % 99) / 100, apps: {} }); vi.advanceTimersByTime(10); }
    vi.advanceTimersByTime(200);
    expect(events.length - base).toBeLessThanOrEqual(11);
  });
});

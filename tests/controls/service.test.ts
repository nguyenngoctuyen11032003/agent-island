import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockAdapter } from "../../src/main/modules/controls-win/mock";
import type { ControlsAdapter, ControlsState } from "../../src/main/modules/controls-win/types";
import { createControlsService, validateCommand } from "../../src/main/modules/controls";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

describe("validateCommand", () => {
  it("nhận lệnh hợp lệ và kẹp âm lượng", () => {
    expect(validateCommand({ type: "volume", level: 140.4 })).toEqual({ type: "volume", level: 100 });
    expect(validateCommand({ type: "volume", level: -3 })).toEqual({ type: "volume", level: 0 });
    expect(validateCommand({ type: "radio", kind: "wifi", on: true })).toEqual({ type: "radio", kind: "wifi", on: true });
    expect(validateCommand({ type: "app-mute", key: "chrome", muted: false, extra: 1 })).toEqual({ type: "app-mute", key: "chrome", muted: false });
    expect(validateCommand({ type: "wifi-disconnect" })).toEqual({ type: "wifi-disconnect" });
  });
  it("lệnh mới: hotspot, máy bay, độ sáng, micro, chụp/quay", () => {
    expect(validateCommand({ type: "hotspot", on: true, x: 1 })).toEqual({ type: "hotspot", on: true });
    expect(validateCommand({ type: "airplane", on: false })).toEqual({ type: "airplane", on: false });
    expect(validateCommand({ type: "brightness", level: 250 })).toEqual({ type: "brightness", level: 100 });
    expect(validateCommand({ type: "brightness", level: -5.4 })).toEqual({ type: "brightness", level: 0 });
    expect(validateCommand({ type: "mic-mute", muted: true })).toEqual({ type: "mic-mute", muted: true });
    expect(validateCommand({ type: "capture", mode: "shot" })).toEqual({ type: "capture", mode: "shot" });
    expect(validateCommand({ type: "capture", mode: "record" })).toEqual({ type: "capture", mode: "record" });
    for (const bad of [
      { type: "hotspot" }, { type: "hotspot", on: "1" }, { type: "airplane", on: 1 }, { type: "brightness", level: "50" }, { type: "brightness", level: Number.NaN },
      { type: "mic-mute", muted: "yes" }, { type: "capture" }, { type: "capture", mode: "video" }, { type: "capture", mode: ["shot"] }, { type: "capture", mode: "SHOT" },
    ]) expect(validateCommand(bad)).toBeNull();
  });
  it("từ chối kiểu sai, kind lạ, chuỗi rỗng/quá dài/ký tự điều khiển, NaN", () => {
    for (const bad of [
      null, "volume", { type: "volume", level: "50" }, { type: "volume", level: Number.NaN }, { type: "radio", kind: "nfc", on: true },
      { type: "radio", kind: "wifi", on: "yes" }, { type: "output", id: "" }, { type: "output", id: "x".repeat(513) },
      { type: "wifi-connect", profile: "a\nb" }, { type: "app-volume", key: "chrome" }, { type: "rm -rf" }, { type: "__proto__" },
    ]) expect(validateCommand(bad)).toBeNull();
  });
});

describe("ControlsService", () => {
  function setup(adapter: ControlsAdapter = createMockAdapter()) {
    const emits: ControlsState[] = [];
    const s = createControlsService(adapter, (st) => emits.push(st), { audioMs: 1000, radiosMs: 5000, leaseMs: 6000 });
    return { s, emits, adapter };
  }

  it("chưa watch: không poll, trạng thái 'loading'", async () => {
    const spy = createMockAdapter(); const read = vi.spyOn(spy, "readAudio");
    const { s } = setup(spy);
    vi.advanceTimersByTime(5000); await flush();
    expect(read).not.toHaveBeenCalled();
    expect(s.state().audio.status).toBe("loading");
  });

  it("watch: đọc ngay, poll âm thanh mỗi 1 s, Wi-Fi/BT mỗi 5 s", async () => {
    const a = createMockAdapter(); const audio = vi.spyOn(a, "readAudio"); const wifi = vi.spyOn(a, "readWifi");
    const { s, emits } = setup(a);
    s.watch(true); await flush();
    expect(audio).toHaveBeenCalledTimes(1); expect(wifi).toHaveBeenCalledTimes(1);
    expect(emits.at(-1)?.audio.status).toBe("ok");
    for (let i = 0; i < 4; i++) { vi.advanceTimersByTime(1000); await flush(); }
    expect(audio).toHaveBeenCalledTimes(5); expect(wifi).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000); await flush();
    expect(wifi).toHaveBeenCalledTimes(2);
    s.stop();
  });

  it("hết lease (renderer không gia hạn) → ngừng poll", async () => {
    const a = createMockAdapter(); const audio = vi.spyOn(a, "readAudio");
    const { s } = setup(a);
    s.watch(true); await flush();
    for (let i = 0; i < 10; i++) { vi.advanceTimersByTime(1000); await flush(); }
    const n = audio.mock.calls.length;
    expect(n).toBeLessThanOrEqual(8);
    vi.advanceTimersByTime(10_000); await flush();
    expect(audio.mock.calls.length).toBe(n);
  });

  it("watch(false) dừng ngay", async () => {
    const a = createMockAdapter(); const audio = vi.spyOn(a, "readAudio");
    const { s } = setup(a);
    s.watch(true); await flush(); s.watch(false);
    vi.advanceTimersByTime(5000); await flush();
    expect(audio).toHaveBeenCalledTimes(1);
  });

  it("lệnh hợp lệ chạy adapter rồi đọc lại phần liên quan và phát trạng thái", async () => {
    const { s, emits } = setup();
    const r = await s.command({ type: "mute", muted: true }); await flush();
    expect(r).toEqual({ ok: true });
    expect(emits.at(-1)?.audio.master?.muted).toBe(true);
  });

  it("lệnh sai → invalid, không gọi adapter", async () => {
    const a = createMockAdapter(); const run = vi.spyOn(a, "run");
    const { s } = setup(a);
    await expect(s.command({ type: "volume", level: "x" })).resolves.toEqual({ ok: false, reason: "invalid" });
    expect(run).not.toHaveBeenCalled();
  });

  it("một phần lỗi không ảnh hưởng phần khác", async () => {
    const a = createMockAdapter();
    vi.spyOn(a, "readBluetooth").mockResolvedValue({ status: "unavailable", reason: "timeout", radio: "unknown", devices: [] });
    const { s } = setup(a);
    s.watch(true); await flush();
    expect(s.state().bluetooth.reason).toBe("timeout");
    expect(s.state().audio.status).toBe("ok");
    expect(s.state().wifi.status).toBe("ok");
    s.stop();
  });

  it("không đọc chồng: lượt đọc chậm chưa xong thì bỏ lượt sau", async () => {
    const a = createMockAdapter();
    let release: () => void = () => {};
    const audio = vi.spyOn(a, "readAudio").mockImplementation(() => new Promise((r) => { release = () => r({ status: "ok", master: { level: 1, muted: false }, outputs: [], apps: [] }); }));
    const { s } = setup(a);
    s.watch(true); await flush();
    vi.advanceTimersByTime(3000); await flush();
    expect(audio).toHaveBeenCalledTimes(1);
    release(); await flush();
    s.stop();
  });

  it("không phát lại khi trạng thái không đổi", async () => {
    const { s, emits } = setup();
    s.watch(true); await flush();
    const n = emits.length;
    vi.advanceTimersByTime(1000); await flush();
    expect(emits.length).toBe(n);
    s.stop();
  });
});

describe("ControlsService: ô mới", () => {
  function setup(adapter: ControlsAdapter = createMockAdapter()) {
    const emits: ControlsState[] = [];
    const s = createControlsService(adapter, (st) => emits.push(st), { audioMs: 1000, radiosMs: 5000, leaseMs: 6000 });
    return { s, emits };
  }

  it("watch đọc hotspot, máy bay, độ sáng cùng nhịp Wi-Fi/Bluetooth; khả năng chụp/quay chỉ đọc MỘT lần", async () => {
    const a = createMockAdapter(); const hs = vi.spyOn(a, "readHotspot"); const ap = vi.spyOn(a, "readAirplane"); const dp = vi.spyOn(a, "readDisplay"); const cp = vi.spyOn(a, "readCapture");
    const { s } = setup(a);
    s.watch(true); await flush();
    expect([hs, ap, dp, cp].map((f) => f.mock.calls.length)).toEqual([1, 1, 1, 1]);
    expect(s.state().hotspot.status).toBe("ok");
    expect(s.state().display.brightness).toBe(70);
    expect(s.state().capture).toMatchObject({ status: "ok", shot: true, record: true });
    for (let i = 0; i < 12; i++) { vi.advanceTimersByTime(1000); s.watch(true); await flush(); }
    expect(hs.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(cp).toHaveBeenCalledTimes(1);
    s.stop();
  });

  it("bật hotspot: chạy lệnh rồi đọc lại hotspot; lỗi thì vẫn đọc lại để giao diện hoàn tác về giá trị thật", async () => {
    const { s, emits } = setup();
    await expect(s.command({ type: "hotspot", on: true })).resolves.toEqual({ ok: true });
    expect(emits.at(-1)?.hotspot).toMatchObject({ on: true, clients: 1 });
    const bad = createMockAdapter({ fail: { hotspot: "no-internet" } });
    const b = setup(bad);
    await expect(b.s.command({ type: "hotspot", on: true })).resolves.toEqual({ ok: false, reason: "no-internet" });
    expect(b.s.state().hotspot.on).toBe(false);
  });

  it("máy bay đọc lại cả Wi-Fi và Bluetooth; độ sáng đọc lại display; micro đọc lại audio", async () => {
    const { s } = setup();
    await s.command({ type: "airplane", on: true });
    expect(s.state().airplane.on).toBe(true);
    expect(s.state().wifi.radio).toBe("off");
    expect(s.state().bluetooth.radio).toBe("off");
    await s.command({ type: "airplane", on: false });
    expect(s.state().airplane.on).toBe(false);
    expect(s.state().wifi.radio).toBe("on");
    await s.command({ type: "brightness", level: 33 });
    expect(s.state().display.brightness).toBe(33);
    await s.command({ type: "mic-mute", muted: true });
    expect(s.state().audio.mic).toEqual({ muted: true });
  });

  it("chụp/quay: không có Snipping Tool quay thì lệnh record bị từ chối, shot vẫn chạy", async () => {
    const a = createMockAdapter({ capture: { status: "ok", shot: true, record: false } });
    const { s } = setup(a);
    await expect(s.command({ type: "capture", mode: "record" })).resolves.toEqual({ ok: false, reason: "unsupported" });
    await expect(s.command({ type: "capture", mode: "shot" })).resolves.toEqual({ ok: true });
    await expect(s.captureActive()).resolves.toBe(true); // phiên giả 1,5 s
    vi.advanceTimersByTime(2000);
    await expect(s.captureActive()).resolves.toBe(false);
  });

  it("captureActive: adapter ném lỗi → null (không ném ra ngoài); đã dừng → null", async () => {
    const a = createMockAdapter();
    vi.spyOn(a, "captureActive").mockRejectedValue(new Error("x"));
    const { s } = setup(a);
    await expect(s.captureActive()).resolves.toBeNull();
    s.stop();
    await expect(s.captureActive()).resolves.toBeNull();
  });

  it("một ô lỗi (hotspot timeout) không làm mất ô khác", async () => {
    const a = createMockAdapter();
    vi.spyOn(a, "readHotspot").mockResolvedValue({ status: "unavailable", reason: "timeout", on: false, changing: false, clients: 0, maxClients: 0 });
    const { s } = setup(a);
    s.watch(true); await flush();
    expect(s.state().hotspot.reason).toBe("timeout");
    expect(s.state().airplane.status).toBe("ok");
    expect(s.state().audio.status).toBe("ok");
    s.stop();
  });
});

describe("createMockAdapter", () => {
  it("bật/tắt radio và có thể giả lỗi", async () => {
    const a = createMockAdapter({ fail: { radio: "access-denied" } });
    await expect(a.run({ type: "radio", kind: "wifi", on: false })).resolves.toEqual({ ok: false, reason: "access-denied" });
    const b = createMockAdapter();
    await b.run({ type: "radio", kind: "wifi", on: false });
    expect((await b.readWifi(false)).radio).toBe("off");
  });
});

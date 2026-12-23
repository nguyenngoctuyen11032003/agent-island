import { describe, expect, it, vi } from "vitest";
import { RpcError } from "../../src/main/modules/controls-win/worker";
import { createRpcAdapter } from "../../src/platform/windows-controls";

const rpcOf = (impl: (op: string, args?: Record<string, unknown>) => unknown) => ({ call: vi.fn(async (op: string, args?: Record<string, unknown>) => impl(op, args)), stop: vi.fn() });

describe("createRpcAdapter", () => {
  it("ánh xạ lệnh sang op của worker", async () => {
    const rpc = rpcOf((op) => (op === "set-app" ? 2 : true));
    const a = createRpcAdapter(rpc);
    await a.run({ type: "radio", kind: "wifi", on: false });
    await a.run({ type: "radio", kind: "bluetooth", on: true });
    await a.run({ type: "app-volume", key: "chrome", level: 30 });
    await a.run({ type: "app-mute", key: "chrome", muted: true });
    await a.run({ type: "wifi-connect", profile: "Home" });
    expect(rpc.call.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["set-radio", { kind: "WiFi", on: false }],
      ["set-radio", { kind: "Bluetooth", on: true }],
      ["set-app", { key: "chrome", level: 30, mute: -1 }],
      ["set-app", { key: "chrome", level: -1, mute: 1 }],
      ["wifi-connect", { profile: "Home" }],
      ["wifi", { scan: false }], // kiểm lại đã nối thật chưa
    ]);
  });

  it("lỗi worker → kết quả có lý do, không ném", async () => {
    const a = createRpcAdapter(rpcOf(() => { throw new RpcError("access:DeniedBySystem"); }));
    await expect(a.run({ type: "radio", kind: "bluetooth", on: true })).resolves.toEqual({ ok: false, reason: "access-denied" });
    await expect(a.readAudio()).resolves.toMatchObject({ status: "unavailable", reason: "access-denied" });
  });

  it("đặt âm lượng ứng dụng không còn phiên nào → lỗi", async () => {
    const a = createRpcAdapter(rpcOf(() => 0));
    await expect(a.run({ type: "app-volume", key: "gone", level: 5 })).resolves.toEqual({ ok: false, reason: "error" });
  });

  it("timeout khi đọc Wi-Fi → không khả dụng 'timeout'", async () => {
    const a = createRpcAdapter(rpcOf(() => { throw new RpcError("timeout"); }));
    await expect(a.readWifi(false)).resolves.toMatchObject({ status: "unavailable", reason: "timeout" });
    await expect(a.readBluetooth()).resolves.toMatchObject({ status: "unavailable", reason: "timeout" });
  });
});

describe("nối Wi-Fi: chỉ báo xong khi Windows đã nối thật", () => {
  // WlanConnect chỉ NHẬN yêu cầu rồi trả về ngay; sai mật khẩu / ngoài vùng phủ thì vài giây sau mới hỏng, không có lỗi nào.
  const net = (connected: boolean) => ({ interfaces: [{ id: "i" }], radio: "On", networks: [{ ssid: "Nha", profile: "Nha-5G", saved: true, connected, signal: 80, secured: true }] });
  it("chờ tới khi đúng hồ sơ mạng hiện là đã nối rồi mới trả ok", async () => {
    let reads = 0;
    const a = createRpcAdapter(rpcOf((op) => (op === "wifi" ? net(++reads >= 3) : true)), { wifiPollMs: 1, wifiWaitMs: 1000 });
    await expect(a.run({ type: "wifi-connect", profile: "Nha-5G" })).resolves.toEqual({ ok: true });
    expect(reads).toBe(3);
  });
  it("hết thời gian mà chưa nối → báo không nối được, không báo thành công", async () => {
    const a = createRpcAdapter(rpcOf((op) => (op === "wifi" ? net(false) : true)), { wifiPollMs: 1, wifiWaitMs: 20 });
    await expect(a.run({ type: "wifi-connect", profile: "Nha-5G" })).resolves.toEqual({ ok: false, reason: "connect-failed" });
  });
  it("không đọc được danh sách mạng (thiếu quyền vị trí) thì không kết luận là hỏng", async () => {
    const a = createRpcAdapter(rpcOf((op) => (op === "wifi" ? { interfaces: [{ id: "i" }], radio: "On", networks: [], networksError: "win32:5" } : true)), { wifiPollMs: 1, wifiWaitMs: 20 });
    await expect(a.run({ type: "wifi-connect", profile: "Nha-5G" })).resolves.toEqual({ ok: true });
  });
});

describe("createRpcAdapter: ô mới", () => {
  it("ánh xạ lệnh sang op và timeout riêng (hotspot dài hơn lệnh thường)", async () => {
    const rpc = rpcOf(() => true);
    const a = createRpcAdapter(rpc);
    await a.run({ type: "hotspot", on: true });
    await a.run({ type: "airplane", on: true });
    await a.run({ type: "brightness", level: 40 });
    await a.run({ type: "mic-mute", muted: true });
    await a.run({ type: "capture", mode: "record" });
    await a.run({ type: "capture", mode: "shot" });
    expect(rpc.call.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["set-hotspot", { on: true }], ["set-airplane", { on: true }], ["set-brightness", { level: 40 }], ["set-mic-mute", { muted: true }],
      ["capture", { record: true }], ["capture", { record: false }],
    ]);
    const timeouts = rpc.call.mock.calls.map((c) => c[2] as number | undefined);
    expect(timeouts[0]).toBeGreaterThanOrEqual(25_000); // script chờ tối đa 25 s
    expect(timeouts[1]).toBeGreaterThanOrEqual(15_000);
    expect(timeouts[4]).toBeGreaterThanOrEqual(10_000); // khởi động nguội Snipping Tool ~2,5 s + chờ công tắc
  });

  it("đọc ô mới: parse JSON của worker; lỗi worker → không khả dụng có lý do, không ném", async () => {
    const data: Record<string, unknown> = {
      hotspot: { capability: "Enabled", state: "Off", clients: 0, max: 8 },
      airplane: { radios: [{ kind: "WiFi", state: "On" }] },
      display: { supported: true, current: 100, levels: [] },
      "capture-caps": { shot: true, record: true },
      "capture-active": true,
    };
    const a = createRpcAdapter(rpcOf((op) => data[op]));
    await expect(a.readHotspot()).resolves.toMatchObject({ status: "ok", on: false });
    await expect(a.readAirplane()).resolves.toMatchObject({ status: "ok", on: false });
    await expect(a.readDisplay()).resolves.toMatchObject({ status: "ok", brightness: 100 });
    await expect(a.readCapture()).resolves.toMatchObject({ status: "ok", record: true });
    await expect(a.captureActive()).resolves.toBe(true);
    const bad = createRpcAdapter(rpcOf(() => { throw new RpcError("timeout"); }));
    await expect(bad.readHotspot()).resolves.toMatchObject({ status: "unavailable", reason: "timeout" });
    await expect(bad.readAirplane()).resolves.toMatchObject({ reason: "timeout" });
    await expect(bad.readDisplay()).resolves.toMatchObject({ reason: "timeout" });
    await expect(bad.readCapture()).resolves.toMatchObject({ reason: "timeout" });
    await expect(bad.captureActive()).resolves.toBeNull();
  });

  it("lỗi hotspot của Windows được dịch thành lý do dễ hiểu", async () => {
    for (const [code, reason] of [["hotspot:NoInternet", "no-internet"], ["hotspot:OperationInProgress", "busy"], ["hotspot:DisabledByGroupPolicy", "policy"], ["hotspot:WiFiDeviceOff", "no-radio"]] as const) {
      const a = createRpcAdapter(rpcOf(() => { throw new RpcError(code); }));
      await expect(a.run({ type: "hotspot", on: true })).resolves.toEqual({ ok: false, reason });
    }
  });

  it("chụp/quay: lỗi từ worker (không có công tắc quay, quá hạn mở) → lý do", async () => {
    const a1 = createRpcAdapter(rpcOf(() => { throw new RpcError("capture-unsupported"); }));
    await expect(a1.run({ type: "capture", mode: "record" })).resolves.toEqual({ ok: false, reason: "unsupported" });
    const a2 = createRpcAdapter(rpcOf(() => { throw new RpcError("capture-timeout"); }));
    await expect(a2.run({ type: "capture", mode: "shot" })).resolves.toEqual({ ok: false, reason: "timeout" });
  });
});

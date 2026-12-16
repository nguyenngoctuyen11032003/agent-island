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

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAudio } from "../../src/main/modules/controls-win/audio";
import { parseBluetooth, btKindOf } from "../../src/main/modules/controls-win/bluetooth";
import { asArray, reasonOf } from "../../src/main/modules/controls-win/reason";
import { parseWifi } from "../../src/main/modules/controls-win/wifi";

const fx = (n: string): unknown => JSON.parse(readFileSync(join(__dirname, "fixtures", n), "utf8"));

describe("asArray", () => {
  it("bọc object đơn (PowerShell gộp mảng 1 phần tử) thành mảng", () => {
    expect(asArray({ a: 1 })).toEqual([{ a: 1 }]);
    expect(asArray(null)).toEqual([]);
    expect(asArray([1, 2])).toEqual([1, 2]);
  });
});

describe("reasonOf", () => {
  it("ánh xạ mã lỗi worker sang lý do", () => {
    expect(reasonOf("timeout")).toBe("timeout");
    expect(reasonOf("access:DeniedByUser")).toBe("access-denied");
    expect(reasonOf("win32:5")).toBe("access-denied");
    expect(reasonOf("no-interface")).toBe("no-adapter");
    expect(reasonOf("no-radio")).toBe("no-radio");
    expect(reasonOf("no-output")).toBe("no-output");
    expect(reasonOf("mute-unsupported")).toBe("unsupported");
    expect(reasonOf("worker-failed")).toBe("worker-failed");
    expect(reasonOf("Something weird")).toBe("error");
    expect(reasonOf(undefined)).toBe("error");
  });
});

describe("parseWifi", () => {
  const w = parseWifi(fx("wifi.json"));
  it("trạng thái ok, radio bật", () => {
    expect(w.status).toBe("ok");
    expect(w.radio).toBe("on");
  });
  it("bỏ mạng ẩn (SSID rỗng) và gộp SSID trùng, giữ cờ đã lưu + hồ sơ", () => {
    expect(w.networks.map((n) => n.ssid)).toEqual(["Home", "Office_5G", "Guest", "Cafe Trà Sữa"]);
    const office = w.networks.find((n) => n.ssid === "Office_5G")!;
    expect(office).toMatchObject({ saved: true, profile: "Office_5G", signal: 87, secured: true, connected: false });
  });
  it("mạng đang nối đứng đầu và là current", () => {
    expect(w.current).toMatchObject({ ssid: "Home", signal: 33, connected: true });
  });
  it("không có card Wi-Fi → không khả dụng no-adapter", () => {
    expect(parseWifi({ radio: null, interfaces: [], networks: [] })).toMatchObject({ status: "unavailable", reason: "no-adapter", networks: [], current: null });
  });
  it("radio tắt → danh sách rỗng", () => {
    const off = parseWifi({ radio: "Off", interfaces: [{ id: "x", desc: "d", state: 0 }], networks: [{ ssid: "A", signal: 50 }] });
    expect(off).toMatchObject({ status: "ok", radio: "off", networks: [], current: null });
  });
  it("lỗi đọc danh sách (quyền vị trí) → listError, radio vẫn đọc được", () => {
    const e = parseWifi({ radio: "On", interfaces: { id: "x", desc: "d", state: 1 }, networks: [], networksError: "win32:5" });
    expect(e).toMatchObject({ status: "ok", radio: "on", listError: "access-denied" });
  });
  it("kẹp tín hiệu 0–100 và bỏ phần tử rác", () => {
    const g = parseWifi({ radio: "On", interfaces: [{ id: "x" }], networks: [{ ssid: "A", signal: 250 }, "rác", null, { ssid: 5 }] });
    expect(g.networks).toEqual([{ ssid: "A", signal: 100, secured: false, saved: false, connected: false, profile: "" }]);
  });
  it("dữ liệu không phải object → không khả dụng", () => {
    expect(parseWifi("x")).toMatchObject({ status: "unavailable", reason: "error" });
  });
});

describe("parseBluetooth", () => {
  const b = parseBluetooth(fx("bluetooth.json"));
  it("radio bật, thiết bị đang kết nối đứng trước, ghép pin theo ContainerId", () => {
    expect(b.status).toBe("ok");
    expect(b.radio).toBe("on");
    expect(b.devices.map((d) => d.name)).toEqual(["AirPods Pro của Tuyền", "MX Master", "BT2301", "iPhone"]);
    expect(b.devices[0]).toMatchObject({ kind: "audio", connected: true, battery: 80 });
    expect(b.devices[1]).toMatchObject({ kind: "input", battery: 100 });
    expect(b.devices[2]).toMatchObject({ kind: "audio", connected: false, battery: null });
  });
  it("không có radio Bluetooth → không khả dụng no-radio", () => {
    expect(parseBluetooth({ radio: null, devices: [], batteries: [] })).toMatchObject({ status: "unavailable", reason: "no-radio" });
  });
  it("radio tắt vẫn liệt kê thiết bị đã ghép, nhưng không ai đang kết nối", () => {
    const off = parseBluetooth({ radio: "Off", devices: { name: "X", connected: true, container: "c", category: "Unknown" }, batteries: [] });
    expect(off.radio).toBe("off");
    expect(off.devices).toEqual([{ id: "c", name: "X", kind: "other", connected: false, battery: null }]);
  });
  it("phân loại thiết bị theo Category", () => {
    expect(btKindOf("Audio.Headphone")).toBe("audio");
    expect(btKindOf("Communication.Headset.Bluetooth")).toBe("audio");
    expect(btKindOf("Input.Keyboard")).toBe("input");
    expect(btKindOf("Input.Gaming")).toBe("input");
    expect(btKindOf("Communication.Phone")).toBe("phone");
    expect(btKindOf("Unknown")).toBe("other");
  });
});

describe("parseAudio", () => {
  const a = parseAudio(fx("audio.json"));
  it("âm lượng tổng + thiết bị mặc định", () => {
    expect(a.status).toBe("ok");
    expect(a.master).toEqual({ level: 18, muted: false });
    expect(a.outputs.filter((o) => o.isDefault).map((o) => o.name)).toEqual(["Speakers (Realtek(R) Audio)"]);
  });
  it("gộp phiên cùng ứng dụng, ứng dụng đang phát đứng trước, âm hệ thống cuối", () => {
    expect(a.apps.map((x) => x.key)).toEqual(["chrome", "electron", "system"]);
    expect(a.apps[0]).toMatchObject({ name: "Google Chrome", level: 100, active: true, canMute: false });
  });
  it("không có thiết bị đầu ra → không khả dụng no-output", () => {
    expect(parseAudio({ master: null, outputs: [], apps: [] })).toMatchObject({ status: "unavailable", reason: "no-output", master: null });
  });
  it("lỗi đọc phiên ứng dụng không làm mất âm lượng tổng", () => {
    const p = parseAudio({ master: { level: 40, muted: true }, outputs: { id: "o", name: "Loa", isDefault: true }, apps: null, appsError: "boom" });
    expect(p).toMatchObject({ status: "ok", master: { level: 40, muted: true }, apps: [], appsError: true });
    expect(p.outputs).toHaveLength(1);
  });
});

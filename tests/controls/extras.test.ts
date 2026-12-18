import { describe, expect, it } from "vitest";
import { parseAirplane, parseCapture, parseDisplay, parseHotspot } from "../../src/main/modules/controls-win/extras";
import { parseAudio } from "../../src/main/modules/controls-win/audio";
import { reasonOf } from "../../src/main/modules/controls-win/reason";
import { CONTROLS_PS } from "../../src/main/modules/controls-win/script";
import { tileMode } from "../../src/renderer/controls/tiles";

describe("parseHotspot (op hotspot)", () => {
  it("đọc đúng trạng thái đã đo trên máy thật: Enabled/Off/8 thiết bị tối đa", () => {
    expect(parseHotspot({ capability: "Enabled", state: "Off", clients: 0, max: 8 })).toEqual({ status: "ok", on: false, changing: false, clients: 0, maxClients: 8 });
    expect(parseHotspot({ capability: "Enabled", state: "On", clients: 2, max: 8 })).toMatchObject({ on: true, clients: 2 });
    expect(parseHotspot({ capability: "Enabled", state: "InTransition", clients: 0, max: 8 })).toMatchObject({ on: false, changing: true });
  });
  it("không có kết nối Internet để chia sẻ → no-internet", () => {
    expect(parseHotspot({ noProfile: true })).toMatchObject({ status: "unavailable", reason: "no-internet" });
  });
  it("bị chính sách chặn → policy; phần cứng/SKU/nhà mạng → unsupported (ô bị ẩn)", () => {
    expect(parseHotspot({ capability: "DisabledByGroupPolicy" })).toMatchObject({ reason: "policy" });
    for (const c of ["DisabledByHardwareLimitation", "DisabledBySku", "DisabledByOperator", "DisabledByRequiredAppNotInstalled", "DisabledDueToUnknownCause", "DisabledBySystemCapability", ""]) expect(parseHotspot({ capability: c })).toMatchObject({ status: "unavailable", reason: "unsupported" });
  });
  it("rác → error, số thiết bị bị kẹp", () => {
    for (const bad of [null, "x", 5, []]) expect(parseHotspot(bad)).toMatchObject({ status: "unavailable", reason: "error" });
    expect(parseHotspot({ capability: "Enabled", state: "On", clients: 1e9, max: -4 })).toMatchObject({ clients: 999, maxClients: 0 });
  });
});

describe("parseAirplane (op airplane)", () => {
  it("máy bay BẬT khi không còn bộ phát nào đang bật", () => {
    expect(parseAirplane({ radios: [{ kind: "WiFi", state: "Off" }, { kind: "Bluetooth", state: "Off" }] })).toEqual({ status: "ok", on: true, radios: 2 });
    expect(parseAirplane({ radios: [{ kind: "WiFi", state: "On" }, { kind: "Bluetooth", state: "Off" }] })).toMatchObject({ on: false });
  });
  it("PowerShell gộp mảng một phần tử thành object", () => {
    expect(parseAirplane({ radios: { kind: "WiFi", state: "On" } })).toMatchObject({ on: false, radios: 1 });
  });
  it("không có bộ phát hoặc toàn bộ bị công tắc phần cứng khoá → no-radio (ô ẩn)", () => {
    expect(parseAirplane({ radios: [] })).toMatchObject({ reason: "no-radio" });
    expect(parseAirplane({ radios: null })).toMatchObject({ reason: "no-radio" });
    expect(parseAirplane({ radios: [{ kind: "WiFi", state: "Disabled" }] })).toMatchObject({ reason: "no-radio" });
    expect(parseAirplane(undefined)).toMatchObject({ reason: "error" });
  });
});

describe("parseDisplay (op display)", () => {
  it("laptop: độ sáng hiện tại; 101 mức liên tục thì không mang mảng levels", () => {
    const levels = Array.from({ length: 101 }, (_, i) => i);
    expect(parseDisplay({ supported: true, current: 100, levels })).toEqual({ status: "ok", brightness: 100, levels: [] });
  });
  it("máy chỉ có vài mức rời rạc thì giữ lại (đã sắp xếp, bỏ trùng)", () => {
    expect(parseDisplay({ supported: true, current: 50, levels: [100, 0, 50, 50, 25] })).toMatchObject({ brightness: 50, levels: [0, 25, 50, 100] });
  });
  it("máy để bàn / không có WMI → no-display", () => {
    expect(parseDisplay({ supported: false })).toMatchObject({ status: "unavailable", reason: "no-display", brightness: null });
    expect(parseDisplay({})).toMatchObject({ reason: "no-display" });
    expect(parseDisplay(null)).toMatchObject({ reason: "error" });
  });
  it("kẹp giá trị ngoài 0–100", () => {
    expect(parseDisplay({ supported: true, current: 250, levels: [] })).toMatchObject({ brightness: 100 });
  });
});

describe("parseCapture (op capture-caps)", () => {
  it("quay chỉ hiện khi Snipping Tool có chế độ quay", () => {
    expect(parseCapture({ shot: true, record: true })).toEqual({ status: "ok", shot: true, record: true });
    expect(parseCapture({ shot: true, record: false })).toEqual({ status: "ok", shot: true, record: false });
  });
  it("không có cả hai → no-capture", () => {
    expect(parseCapture({ shot: false, record: false })).toMatchObject({ status: "unavailable", reason: "no-capture" });
    expect(parseCapture(7)).toMatchObject({ reason: "error" });
  });
});

describe("parseAudio: micro", () => {
  const base = { master: { level: 10, muted: false }, outputs: [{ id: "a", name: "A", isDefault: true }], apps: [] };
  it("có micro → trạng thái tắt tiếng; không có → null", () => {
    expect(parseAudio({ ...base, mic: { muted: true } })).toMatchObject({ status: "ok", mic: { muted: true } });
    expect(parseAudio({ ...base, mic: { muted: false } })).toMatchObject({ mic: { muted: false } });
    expect(parseAudio({ ...base, mic: null })).toMatchObject({ mic: null });
    expect(parseAudio(base)).toMatchObject({ mic: null });
  });
});

describe("reasonOf: lỗi mới của worker", () => {
  it("hotspot:<Status> → lý do dễ hiểu", () => {
    expect(reasonOf("hotspot:NoInternet")).toBe("no-internet");
    expect(reasonOf("hotspot:NetworkLimitedConnectivity")).toBe("no-internet");
    expect(reasonOf("hotspot:OperationInProgress")).toBe("busy");
    expect(reasonOf("hotspot:WiFiDeviceOff")).toBe("no-radio");
    expect(reasonOf("hotspot:DisabledByGroupPolicy")).toBe("policy");
    expect(reasonOf("hotspot:DisabledBySku")).toBe("unsupported");
    expect(reasonOf("hotspot:Unknown")).toBe("error");
    expect(reasonOf("hotspot:EntitlementCheckTimeout")).toBe("error");
  });
  it("mã còn lại", () => {
    expect(reasonOf("no-mic")).toBe("no-mic");
    expect(reasonOf("no-display")).toBe("no-display");
    expect(reasonOf("capture-timeout")).toBe("timeout");
    expect(reasonOf("capture-unsupported")).toBe("unsupported");
  });
});

describe("tileMode: ô ẩn / xám / khung xương / hiện", () => {
  it("không nút giả: máy không có → ẩn; tạm không dùng → xám có lý do", () => {
    expect(tileMode("ok")).toBe("show");
    expect(tileMode("loading")).toBe("skeleton");
    for (const r of ["no-capture", "no-display", "no-radio", "unsupported", "not-windows", "no-mic"] as const) expect(tileMode("unavailable", r)).toBe("hide");
    for (const r of ["no-internet", "policy", "timeout", "worker-failed", "error", "busy", "access-denied"] as const) expect(tileMode("unavailable", r)).toBe("gray");
    expect(tileMode("unavailable")).toBe("gray");
  });
});

describe("script PowerShell (CONTROLS_PS)", () => {
  it("không có dấu backtick hay ${ lọt vào template literal", () => {
    expect(CONTROLS_PS).not.toContain("`");
    expect(CONTROLS_PS).not.toContain("${");
  });
  it("khai báo đủ các op mà adapter gọi", () => {
    for (const op of ["hotspot", "set-hotspot", "airplane", "set-airplane", "display", "set-brightness", "set-mic-mute", "capture-caps", "capture-active", "capture"]) expect(CONTROLS_PS).toContain(`'${op}' {`);
  });
  it("chụp/quay dùng đúng định danh đã đo trên Snipping Tool thật", () => {
    for (const k of ["ms-screenclip:", "SnipOverlayRootWindow", "RecordingAreaIndicatorWindow", "CaptureModeToggleSwitch"]) expect(CONTROLS_PS).toContain(k);
  });
  it("hotspot không ép bật khi đã đúng trạng thái và có trần chờ", () => {
    expect(CONTROLS_PS).toContain("OperationInProgress");
    expect(CONTROLS_PS).toMatch(/Await \$op .* 25000/);
  });
});

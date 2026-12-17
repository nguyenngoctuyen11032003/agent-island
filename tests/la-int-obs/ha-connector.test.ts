import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LaHaSettings } from "../../src/core/m9-types";
import { HA_HANDSHAKE_TIMEOUT_MS, createHaConnector } from "../../src/main/la-int/ha/connector";
import { FakeWebSocket, SECRET_TOKEN, makeHarness, type Harness } from "./fakes";

const URL = "ws://homeassistant.local:8123/api/websocket";
const ENT = ["light.living", "sensor.temp", "binary_sensor.smoke_kitchen", "alarm_control_panel.home"];
const CFG: LaHaSettings = { enabled: true, url: URL, entities: ENT };
const S = (id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id: id, state, attributes });
const BASE_STATES = [
  S("light.living", "on", { friendly_name: "Đèn phòng khách" }),
  S("sensor.temp", "21.5", { friendly_name: "Nhiệt độ", unit_of_measurement: "°C" }),
  S("binary_sensor.smoke_kitchen", "off", { friendly_name: "Khói bếp", device_class: "smoke" }),
  S("alarm_control_panel.home", "armed_home", { friendly_name: "Báo động" }),
  S("light.not_tracked", "on", { friendly_name: "Không theo dõi" }),
];
const change = (id: number, entity: string, next: unknown) => ({ id, type: "event", event: { event_type: "state_changed", data: { entity_id: entity, new_state: next } } });

function boot(cfg: LaHaSettings = CFG, secrets: Record<string, string> = { "la.ha.token": SECRET_TOKEN }) {
  const h = makeHarness(secrets);
  const c = createHaConnector(() => cfg);
  c.start(h.deps);
  const ws = FakeWebSocket.last();
  ws.open();
  return { h, c, ws };
}
function authed(cfg: LaHaSettings = CFG) {
  const b = boot(cfg);
  b.ws.serverSend({ type: "auth_required", ha_version: "2025.1.0" });
  b.ws.serverSend({ type: "auth_ok", ha_version: "2025.1.0" });
  return b;
}
/** Đã xác thực và đã nhận get_states (id 1) → chờ debounce để danh sách hiện. */
function loaded(states: unknown[] = BASE_STATES, cfg: LaHaSettings = CFG) {
  const b = authed(cfg);
  b.ws.serverSend({ id: 1, type: "result", success: true, result: states });
  vi.advanceTimersByTime(500);
  return b;
}
const frameTypes = (ws: FakeWebSocket) => ws.sentJson().map((m) => m.type);

beforeEach(() => { vi.useFakeTimers(); FakeWebSocket.reset(); });
afterEach(() => { vi.useRealTimers(); });

describe("xác thực và đăng ký", () => {
  it("không timer/socket trước start()", () => {
    createHaConnector(() => CFG);
    expect(vi.getTimerCount()).toBe(0);
    expect(FakeWebSocket.instances).toHaveLength(0);
  });
  it("auth_required → auth bằng token đã lưu; auth_ok → get_states (id 1) rồi subscribe_events (id 2)", () => {
    const { ws } = authed();
    expect(ws.url).toBe(URL);
    expect(ws.sentJson()).toEqual([
      { type: "auth", access_token: SECRET_TOKEN },
      { id: 1, type: "get_states" },
      { id: 2, type: "subscribe_events", event_type: "state_changed" },
    ]);
  });
  it("auth_invalid → fail('Home Assistant: token không hợp lệ'), không thử lại, không timer", () => {
    const { h, ws } = boot();
    ws.serverSend({ type: "auth_required" });
    ws.serverSend({ type: "auth_invalid", message: "Invalid access token or password" });
    expect(h.fails).toEqual(["Home Assistant: token không hợp lệ"]);
    ws.serverClose(1000);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(300_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(ws.sentJson().filter((m) => m.type === "get_states")).toHaveLength(0);
  });
  it("chưa có token → fail, không gửi auth", () => {
    const { h, ws } = boot(CFG, {});
    ws.serverSend({ type: "auth_required" });
    expect(h.fails).toEqual(["Home Assistant: chưa có token"]);
    expect(ws.sent).toHaveLength(0);
  });
  it("get_states lỗi → fail", () => {
    const { h, ws } = authed();
    ws.serverSend({ id: 1, type: "result", success: false, error: { code: "unknown" } });
    expect(h.fails).toEqual(["Home Assistant: không đọc được trạng thái"]);
  });
  it("URL không hợp lệ / không có WebSocket → fail, không socket", () => {
    for (const url of ["http://x/api/websocket", "ws://u:p@x/api", ""]) {
      const h = makeHarness({});
      createHaConnector(() => ({ ...CFG, url })).start(h.deps);
      expect(h.fails).toHaveLength(1);
    }
    expect(FakeWebSocket.instances).toHaveLength(0);
    const h2 = makeHarness({}, { noWs: true });
    createHaConnector(() => CFG).start(h2.deps);
    expect(h2.fails).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("danh sách thực thể rỗng", () => {
  it("không kết nối, không timer, không đẩy; chưa cần token", () => {
    const h = makeHarness({});
    const c = createHaConnector(() => ({ ...CFG, entities: [] }));
    c.start(h.deps);
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.pushed).toHaveLength(0);
    expect(h.fails).toEqual([]);
    c.stop();
  });
  it("mục sai trong danh sách bị bỏ; còn lại rỗng thì như trên", () => {
    const h = makeHarness({});
    createHaConnector(() => ({ ...CFG, entities: ["BAD", "x y", "call_service"] })).start(h.deps);
    expect(FakeWebSocket.instances).toHaveLength(0);
  });
});

describe("hiển thị", () => {
  it("chỉ theo dõi thực thể được liệt kê; gộp 500 ms rồi đẩy MỘT danh sách riêng tư", () => {
    const { h, ws } = authed();
    ws.serverSend({ id: 1, type: "result", success: true, result: BASE_STATES });
    vi.advanceTimersByTime(499);
    expect(h.pushed).toHaveLength(0);
    vi.advanceTimersByTime(1);
    const list = h.live().get("ha:entities")!;
    expect(list).toMatchObject({ kind: "list", title: "Home Assistant", privacy: "private" });
    expect(list.items).toEqual([
      { label: "Đèn phòng khách", value: "on" },
      { label: "Nhiệt độ", value: "21.5 °C" },
      { label: "Khói bếp", value: "off" },
      { label: "Báo động", value: "armed_home" },
    ]);
    expect(JSON.stringify(list)).not.toContain("không theo dõi");
    expect(h.bad).toEqual([]);
  });
  it("state_changed cập nhật danh sách sau debounce; thực thể không theo dõi bị bỏ qua", () => {
    const { h, ws } = loaded();
    const n = h.pushed.length;
    ws.serverSend(change(2, "light.not_tracked", S("light.not_tracked", "off")));
    vi.advanceTimersByTime(5000);
    expect(h.pushed).toHaveLength(n);
    ws.serverSend(change(2, "light.living", S("light.living", "off", { friendly_name: "Đèn phòng khách" })));
    vi.advanceTimersByTime(499);
    expect(h.pushed).toHaveLength(n);
    vi.advanceTimersByTime(1);
    expect(h.live().get("ha:entities")?.items?.[0]).toEqual({ label: "Đèn phòng khách", value: "off" });
  });
  it("thay đổi chỉ ở thuộc tính không hiển thị → không đẩy lại", () => {
    const { h, ws } = loaded();
    const n = h.pushed.length;
    ws.serverSend(change(2, "light.living", S("light.living", "on", { friendly_name: "Đèn phòng khách", brightness: 120 })));
    vi.advanceTimersByTime(5000);
    expect(h.pushed).toHaveLength(n);
  });
  it("new_state = null (thực thể bị xóa) → hiện unavailable", () => {
    const { h, ws } = loaded();
    ws.serverSend(change(2, "sensor.temp", null));
    vi.advanceTimersByTime(1000);
    expect(h.live().get("ha:entities")?.items?.[1]).toEqual({ label: "Nhiệt độ", value: "unavailable" });
  });
  it("sự kiện đến trước kết quả get_states không bị ghi đè bằng ảnh chụp cũ", () => {
    const { h, ws } = authed();
    ws.serverSend(change(2, "light.living", S("light.living", "off", { friendly_name: "Đèn phòng khách" })));
    ws.serverSend({ id: 1, type: "result", success: true, result: BASE_STATES });
    vi.advanceTimersByTime(1000);
    expect(h.live().get("ha:entities")?.items?.[0]).toEqual({ label: "Đèn phòng khách", value: "off" });
  });
  it("thực thể không có trong HA → 'không tìm thấy'", () => {
    const { h } = loaded([S("light.living", "on")]);
    expect(h.live().get("ha:entities")?.items?.[1]).toEqual({ label: "sensor.temp", value: "không tìm thấy" });
  });
});

describe("cảnh báo", () => {
  it("báo động triggered và khói on → alert danger priority high riêng tư; trở lại bình thường → gỡ", () => {
    const { h, ws } = loaded();
    ws.serverSend(change(2, "alarm_control_panel.home", S("alarm_control_panel.home", "triggered", { friendly_name: "Báo động" })));
    ws.serverSend(change(2, "binary_sensor.smoke_kitchen", S("binary_sensor.smoke_kitchen", "on", { friendly_name: "Khói bếp", device_class: "smoke" })));
    vi.advanceTimersByTime(3000);
    const alerts = [...h.live().values()].filter((a) => a.kind === "alert");
    expect(alerts).toHaveLength(2);
    for (const a of alerts) expect(a).toMatchObject({ tone: "danger", priority: "high", privacy: "private" });
    expect(alerts.map((a) => a.subtitle).sort()).toEqual(["Báo động", "Khói bếp"]);
    ws.serverSend(change(2, "alarm_control_panel.home", S("alarm_control_panel.home", "disarmed", { friendly_name: "Báo động" })));
    vi.advanceTimersByTime(3000);
    expect([...h.live().values()].filter((a) => a.kind === "alert")).toHaveLength(1);
    expect(h.removed).toContain("ha:alert:alarm_control_panel.home");
    expect(h.bad).toEqual([]);
  });
  it("cảnh báo đi trước danh sách và tối đa 4 cảnh báo + 1 danh sách (hạn mức 5)", () => {
    const ents = Array.from({ length: 8 }, (_, i) => `binary_sensor.s${i}`);
    const cfg = { ...CFG, entities: ents };
    const states = ents.map((e) => S(e, "on", { device_class: "gas", friendly_name: e }));
    const { h } = loaded(states, cfg);
    vi.advanceTimersByTime(10_000);
    expect(h.live().size).toBe(5);
    expect(h.pushed[0]!.input.kind).toBe("alert");
  });
});

describe("tần suất", () => {
  it("bão thay đổi trên nhiều thực thể (kèm 4 cảnh báo) vẫn ≤ 2 lần đẩy/giây", () => {
    const ents = Array.from({ length: 8 }, (_, i) => `binary_sensor.s${i}`);
    const cfg = { ...CFG, entities: ents };
    const { h, ws } = loaded(ents.map((e) => S(e, "off", { device_class: "smoke" })), cfg);
    for (let round = 0; round < 20; round++) {
      for (const e of ents) ws.serverSend(change(2, e, S(e, round % 2 ? "on" : "off", { device_class: "smoke", friendly_name: `${e}-${round}` })));
      vi.advanceTimersByTime(137);
    }
    vi.advanceTimersByTime(20_000);
    expect(h.pushed.length).toBeGreaterThan(3);
    expect(h.maxPerSecond()).toBeLessThanOrEqual(2);
    expect(h.bad).toEqual([]);
  });
  it("32 thực thể + tên rất dài vẫn thỏa ràng buộc", () => {
    const ents = Array.from({ length: 32 }, (_, i) => `sensor.s${i}`);
    const { h } = loaded(ents.map((e) => S(e, "x".repeat(300), { friendly_name: "N".repeat(300), unit_of_measurement: "W" })), { ...CFG, entities: ents });
    expect(h.live().get("ha:entities")?.items).toHaveLength(8);
    expect(h.bad).toEqual([]);
  });
});

describe("chỉ đọc: không bao giờ call_service", () => {
  it("mọi khung gửi đi là auth/get_states/subscribe_events, kể cả khi máy chủ gửi thứ lạ", () => {
    const { ws } = loaded();
    ws.serverSend({ id: 9, type: "event", event: { event_type: "call_service", data: { domain: "light", service: "turn_off" } } });
    ws.serverSend({ type: "result", id: 7, success: true, result: { service: "x" } });
    ws.serverSend({ type: "ping", id: 3 });
    ws.serverSend(change(2, "light.living", S("light.living", "off")));
    vi.advanceTimersByTime(5000);
    expect(new Set(frameTypes(ws))).toEqual(new Set(["auth", "get_states", "subscribe_events"]));
    expect(ws.sent.join("")).not.toContain("call_service");
  });
});

describe("mất kết nối và lùi dần", () => {
  it("mất kết nối → gỡ mọi activity ngay; thử lại 5, 10, 20, 40, 60, 60 s với một timer", () => {
    const { h, ws, c } = loaded();
    ws.serverSend(change(2, "alarm_control_panel.home", S("alarm_control_panel.home", "triggered")));
    vi.advanceTimersByTime(2000);
    expect(h.live().size).toBe(2);
    ws.serverClose(1006);
    expect(h.live().size).toBe(0);
    for (const d of [5000, 10_000, 20_000, 40_000, 60_000, 60_000]) {
      const n = FakeWebSocket.instances.length;
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(d - 1);
      expect(FakeWebSocket.instances).toHaveLength(n);
      vi.advanceTimersByTime(1);
      expect(FakeWebSocket.instances).toHaveLength(n + 1);
      FakeWebSocket.last().serverClose(1006);
    }
    c.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(h.fails).toEqual([]);
  });
  it("kết nối lại thành công → lùi dần về 5 s và dựng lại danh sách", () => {
    const { h, ws, c } = loaded();
    ws.serverClose(1006);
    vi.advanceTimersByTime(5000);
    FakeWebSocket.last().serverClose(1006);
    vi.advanceTimersByTime(10_000);
    const ws3 = FakeWebSocket.last();
    ws3.open(); ws3.serverSend({ type: "auth_required" }); ws3.serverSend({ type: "auth_ok" });
    ws3.serverSend({ id: 3, type: "result", success: true, result: BASE_STATES }); // id tăng dần qua các lần kết nối
    vi.advanceTimersByTime(600);
    expect(h.live().has("ha:entities")).toBe(true);
    ws3.serverClose(1006);
    vi.advanceTimersByTime(5000);
    expect(FakeWebSocket.instances).toHaveLength(4);
    c.stop();
  });
  it("quá hạn bắt tay → đóng và thử lại", () => {
    const h = makeHarness({ "la.ha.token": SECRET_TOKEN });
    const c = createHaConnector(() => CFG);
    c.start(h.deps);
    const first = FakeWebSocket.last();
    vi.advanceTimersByTime(HA_HANDSHAKE_TIMEOUT_MS);
    expect(first.closed).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    c.stop();
  });
});

describe("stop()", () => {
  it("không để lại timer/socket, gỡ activity (kể cả đang chờ đẩy), idempotent", () => {
    const { h, ws, c } = loaded();
    ws.serverSend(change(2, "light.living", S("light.living", "off")));
    expect(vi.getTimerCount()).toBe(1); // hàng đợi đang chờ
    c.stop();
    expect(ws.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.live().size).toBe(0);
    const n = h.pushed.length, rm = h.removed.length;
    c.stop();
    expect(h.removed).toHaveLength(rm);
    ws.serverSend(change(2, "light.living", S("light.living", "on")));
    vi.advanceTimersByTime(120_000);
    expect(h.pushed).toHaveLength(n);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
  it("stop trong lúc chờ thử lại; start lại được", () => {
    const h = makeHarness({ "la.ha.token": SECRET_TOKEN });
    const c = createHaConnector(() => CFG);
    c.start(h.deps);
    FakeWebSocket.last().serverClose(1006);
    c.stop();
    expect(vi.getTimerCount()).toBe(0);
    c.start(h.deps);
    expect(FakeWebSocket.instances).toHaveLength(2);
    c.stop();
  });
});

describe("không rò token", () => {
  it("log/fail/activity/danh sách gỡ không chứa token; token chỉ nằm trong khung auth", () => {
    const { h, ws } = loaded();
    ws.serverSend(change(2, "light.living", S("light.living", "off")));
    vi.advanceTimersByTime(2000);
    ws.serverClose(1006);
    vi.advanceTimersByTime(5000);
    const ws2 = FakeWebSocket.last();
    ws2.open(); ws2.serverSend({ type: "auth_required" }); ws2.serverSend({ type: "auth_invalid" });
    const blob = h.logs.join("\n") + h.fails.join("\n") + JSON.stringify(h.pushed) + h.removed.join("\n");
    expect(h.logs.length).toBeGreaterThan(0);
    expect(blob).not.toContain(SECRET_TOKEN);
    expect(ws.sent.filter((s) => s.includes(SECRET_TOKEN))).toHaveLength(1);
  });
});

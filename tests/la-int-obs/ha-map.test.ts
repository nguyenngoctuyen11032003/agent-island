import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HA_ALLOWED_TYPES, HA_LIST_ID, HA_MAX_ALERTS, buildHaAuth, buildHaGetStates, buildHaSubscribe, haAlertActivity, haAlertId, haAlerts, haListActivity, haUrlOk,
  isEntityId, parseEntitiesText, parseHaMessage, parseHaState, plain, type HaEntityState,
} from "../../src/core/lai-ha-map";
import { createPushQueue } from "../../src/core/lai-ha-queue";
import { LA_ID_RE, type LiveActivityInput } from "../../src/core/m9-types";
import { violations } from "./fakes";

const st = (id: string, state: string, extra: Partial<HaEntityState> = {}): HaEntityState => ({ id, state, name: extra.name ?? id, ...extra });

describe("entity_id và địa chỉ", () => {
  it("isEntityId", () => {
    for (const ok of ["light.living_room", "sensor.temp_2", "binary_sensor.door", "sensor.1abc"]) expect(isEntityId(ok)).toBe(true);
    for (const bad of ["Light.x", "light", "light.", ".x", "light.a b", "light.a-b", "1light.x", "a.b.c", "", "x".repeat(130) + ".y", 5]) expect(isEntityId(bad)).toBe(false);
  });
  it("parseEntitiesText: tách dòng/dấu phẩy, hạ chữ thường, bỏ trùng, báo mục sai, tối đa 32", () => {
    const r = parseEntitiesText("light.a\n  Sensor.B , light.a;\n\nbad line\nswitch.c\r\n1.x");
    expect(r.ids).toEqual(["light.a", "sensor.b", "switch.c"]);
    expect(r.invalid).toEqual(["bad line", "1.x"]);
    const many = parseEntitiesText(Array.from({ length: 40 }, (_, i) => `sensor.s${i}`).join("\n"));
    expect(many.ids).toHaveLength(32);
    expect(many.tooMany).toBe(true);
    expect(parseEntitiesText("")).toEqual({ ids: [], invalid: [], tooMany: false });
  });
  it("haUrlOk: chỉ ws/wss, có host, không nhúng tài khoản", () => {
    for (const ok of ["ws://homeassistant.local:8123/api/websocket", "wss://ha.example.com/api/websocket", "ws://192.168.1.5:8123/api/websocket"]) expect(haUrlOk(ok)).toBe(true);
    for (const bad of ["", "http://x/api/websocket", "https://x", "ws://", "ws://u:p@host/api", "javascript:alert(1)", "not a url", "ws://" + "a".repeat(400), 3]) expect(haUrlOk(bad)).toBe(false);
  });
});

describe("thông điệp", () => {
  it("chỉ dựng auth / get_states / subscribe_events", () => {
    expect(JSON.parse(buildHaAuth("T"))).toEqual({ type: "auth", access_token: "T" });
    expect(JSON.parse(buildHaGetStates(1))).toEqual({ id: 1, type: "get_states" });
    expect(JSON.parse(buildHaSubscribe(2))).toEqual({ id: 2, type: "subscribe_events", event_type: "state_changed" });
    expect([...HA_ALLOWED_TYPES]).toEqual(["auth", "get_states", "subscribe_events"]);
    expect([HA_ALLOWED_TYPES].join()).not.toContain("call_service");
  });
  it("parseHaMessage", () => {
    expect(parseHaMessage('{"type":"auth_required","ha_version":"2025.1"}')).toEqual({ kind: "auth_required" });
    expect(parseHaMessage('{"type":"auth_ok"}')).toEqual({ kind: "auth_ok" });
    expect(parseHaMessage('{"type":"auth_invalid","message":"x"}')).toEqual({ kind: "auth_invalid" });
    expect(parseHaMessage('{"id":1,"type":"result","success":true,"result":[]}')).toEqual({ kind: "result", id: 1, success: true, result: [] });
    expect(parseHaMessage('{"id":2,"type":"event","event":{"event_type":"state_changed","data":{"entity_id":"light.a","new_state":{"entity_id":"light.a","state":"on"}}}}'))
      .toMatchObject({ kind: "state_changed", id: 2, entityId: "light.a" });
    expect(parseHaMessage('{"id":2,"type":"event","event":{"event_type":"other","data":{}}}')).toEqual({ kind: "ignored" });
    expect(parseHaMessage('{"type":"pong","id":3}')).toEqual({ kind: "ignored" });
    expect(parseHaMessage("{xx")).toBeNull();
    expect(parseHaMessage(42)).toBeNull();
    expect(parseHaMessage('{"type":"result","success":true}')).toBeNull();
  });
  it("parseHaState: tên thân thiện, đơn vị, device_class, làm sạch", () => {
    expect(parseHaState({ entity_id: "sensor.t", state: "21.5", attributes: { friendly_name: "Nhiệt độ", unit_of_measurement: "°C", device_class: "Temperature" } }))
      .toEqual({ id: "sensor.t", state: "21.5", name: "Nhiệt độ", deviceClass: "temperature", unit: "°C" });
    expect(parseHaState({ entity_id: "light.a", state: "on" })).toEqual({ id: "light.a", state: "on", name: "light.a" });
    expect(parseHaState({ entity_id: "BAD", state: "on" })).toBeNull();
    expect(parseHaState({ entity_id: "light.a", state: 5 })).toBeNull();
    expect(parseHaState(null)).toBeNull();
    expect(parseHaState({ entity_id: "light.a", state: "on", attributes: { friendly_name: "A\u0000\n B" } })?.name).toBe("A B");
  });
  it("plain cắt độ dài và bỏ ký tự điều khiển", () => {
    expect(plain("a\tb\n\u0007c", 80)).toBe("a b c");
    expect(plain("x".repeat(100), 10)).toHaveLength(10);
    expect(plain(undefined, 5)).toBe("");
  });
});

describe("ánh xạ activity", () => {
  it("danh sách: ≤ 8 dòng 'tên = trạng thái', riêng tư, thỏa ràng buộc", () => {
    const order = Array.from({ length: 12 }, (_, i) => `sensor.s${i}`);
    const m = new Map(order.map((id, i) => [id, st(id, String(i), { name: `Cảm biến ${i}`, unit: "W" })]));
    const a = haListActivity(order, m);
    expect(a).toMatchObject({ id: HA_LIST_ID, kind: "list", title: "Home Assistant", privacy: "private", expiresIn: 86_400 });
    expect(a.items).toHaveLength(8);
    expect(a.items?.[0]).toEqual({ label: "Cảm biến 0", value: "0 W" });
    expect(a.subtitle).toBe("12 thiết bị, 4 chưa hiện");
    expect(violations(a)).toEqual([]);
  });
  it("thực thể chưa thấy → 'không tìm thấy'", () => {
    const a = haListActivity(["light.x"], new Map());
    expect(a.items).toEqual([{ label: "light.x", value: "không tìm thấy" }]);
  });
  it("tên/trạng thái cực dài vẫn ≤ 4 KB và đúng giới hạn trường", () => {
    const order = Array.from({ length: 8 }, (_, i) => `sensor.s${i}`);
    const m = new Map(order.map((id) => [id, { id, state: "y".repeat(500), name: "n".repeat(500), unit: "u".repeat(50) } as HaEntityState]));
    expect(violations(haListActivity(order, m))).toEqual([]);
  });
  it("cảnh báo: alarm triggered; smoke/gas/moisture/safety on; còn lại thì không", () => {
    expect(haAlertActivity(st("alarm_control_panel.home", "triggered", { name: "Báo động nhà" }))).toMatchObject({ kind: "alert", tone: "danger", priority: "high", privacy: "private", subtitle: "Báo động nhà", title: "Báo động đang kích hoạt" });
    for (const dc of ["smoke", "gas", "moisture", "safety"]) {
      const a = haAlertActivity(st("binary_sensor.x", "on", { deviceClass: dc }));
      expect(a).toMatchObject({ kind: "alert", tone: "danger", priority: "high" });
      expect(violations(a!)).toEqual([]);
    }
    expect(haAlertActivity(st("alarm_control_panel.home", "armed_away"))).toBeNull();
    expect(haAlertActivity(st("alarm_control_panel.home", "disarmed"))).toBeNull();
    expect(haAlertActivity(st("binary_sensor.x", "off", { deviceClass: "smoke" }))).toBeNull();
    expect(haAlertActivity(st("binary_sensor.x", "on", { deviceClass: "door" }))).toBeNull();
    expect(haAlertActivity(st("binary_sensor.x", "on"))).toBeNull();
    expect(haAlertActivity(st("sensor.x", "on", { deviceClass: "smoke" }))).toBeNull();
  });
  it("id cảnh báo hợp lệ kể cả khi entity_id dài; tối đa 4 cảnh báo", () => {
    const long = `binary_sensor.${"a".repeat(100)}`;
    expect(LA_ID_RE.test(haAlertId(long))).toBe(true);
    expect(haAlertId(long)).toBe(haAlertId(long));
    expect(LA_ID_RE.test(haAlertId("binary_sensor.smoke_kitchen"))).toBe(true);
    const order = Array.from({ length: 7 }, (_, i) => `binary_sensor.sm${i}`);
    const m = new Map(order.map((id) => [id, st(id, "on", { deviceClass: "smoke" })]));
    expect(haAlerts(order, m).size).toBe(HA_MAX_ALERTS);
    expect(HA_MAX_ALERTS).toBe(4);
  });
});

describe("hàng đợi đẩy", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const act = (id: string, title = "t"): LiveActivityInput => ({ id, kind: "status", title, expiresIn: 60 });
  const mk = () => { const pushed: { at: number; i: LiveActivityInput }[] = []; const q = createPushQueue({ now: () => Date.now(), push: (i) => { pushed.push({ at: Date.now(), i }); return true; } }); return { q, pushed }; };

  it("gộp: debounce 500 ms, cùng id lấy bản mới nhất", () => {
    const { q, pushed } = mk();
    q.enqueue(act("a", "1")); vi.advanceTimersByTime(300); q.enqueue(act("a", "2"));
    vi.advanceTimersByTime(199); expect(pushed).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(pushed.map((p) => p.i.title)).toEqual(["2"]);
  });
  it("giãn cách ≥ 600 ms: nhiều id → tối đa 2 lần đẩy trong mọi cửa sổ 1 giây", () => {
    const { q, pushed } = mk();
    for (let i = 0; i < 6; i++) q.enqueue(act(`x${i}`));
    vi.advanceTimersByTime(10_000);
    expect(pushed).toHaveLength(6);
    for (let i = 1; i < pushed.length; i++) expect(pushed[i]!.at - pushed[i - 1]!.at).toBeGreaterThanOrEqual(600);
    for (let i = 0; i < pushed.length; i++) expect(pushed.filter((p) => p.at >= pushed[i]!.at && p.at - pushed[i]!.at < 1000).length).toBeLessThanOrEqual(2);
  });
  it("ưu tiên nhỏ đi trước", () => {
    const { q, pushed } = mk();
    q.enqueue(act("list"), 1); q.enqueue(act("alert"), 0);
    vi.advanceTimersByTime(5000);
    expect(pushed.map((p) => p.i.id)).toEqual(["alert", "list"]);
  });
  it("bỏ qua bản trùng nội dung đã đẩy; nội dung đổi thì đẩy lại", () => {
    const { q, pushed } = mk();
    q.enqueue(act("a")); vi.advanceTimersByTime(600);
    q.enqueue(act("a")); vi.advanceTimersByTime(2000);
    expect(pushed).toHaveLength(1);
    q.enqueue(act("a", "khác")); vi.advanceTimersByTime(2000);
    expect(pushed).toHaveLength(2);
    // đổi rồi đổi lại trước khi đẩy → không đẩy gì
    q.enqueue(act("a", "tạm")); q.enqueue(act("a", "khác")); vi.advanceTimersByTime(2000);
    expect(pushed).toHaveLength(2);
  });
  it("drop và cancel: không đẩy, không để timer", () => {
    const { q, pushed } = mk();
    q.enqueue(act("a")); q.enqueue(act("b")); q.drop("a");
    expect(q.pending()).toBe(1);
    q.cancel();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(pushed).toHaveLength(0);
  });
  it("đẩy bị từ chối thì không ghi nhớ 'đã đẩy' (đổi nội dung mới đẩy lại)", () => {
    let ok = false; const pushed: string[] = [];
    const q = createPushQueue({ now: () => Date.now(), push: (i) => { pushed.push(i.title); return ok; } });
    q.enqueue(act("a", "1")); vi.advanceTimersByTime(600);
    ok = true;
    q.enqueue(act("a", "1")); vi.advanceTimersByTime(600);
    expect(pushed).toEqual(["1", "1"]);
  });
});

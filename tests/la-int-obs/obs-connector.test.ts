import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LaObsSettings } from "../../src/core/m9-types";
import { OBS_HANDSHAKE_TIMEOUT_MS, createObsConnector } from "../../src/main/la-int/obs/connector";
import { FakeWebSocket, SECRET_PW, makeHarness, type Harness } from "./fakes";

const CFG: LaObsSettings = { enabled: true, host: "127.0.0.1", port: 4455 };
const HELLO_AUTH = { op: 0, d: { obsWebSocketVersion: "5.5.0", rpcVersion: 1, authentication: { challenge: "CHALLENGE-xyz", salt: "SALT-abc" } } };
const HELLO_OPEN = { op: 0, d: { obsWebSocketVersion: "5.5.0", rpcVersion: 1 } };
const IDENTIFIED = { op: 2, d: { negotiatedRpcVersion: 1 } };
const expectedAuth = (pw: string) => {
  const s = createHash("sha256").update(pw + "SALT-abc").digest("base64");
  return createHash("sha256").update(s + "CHALLENGE-xyz").digest("base64");
};

type Req = { requestType: string; requestId: string };
const requests = (ws: FakeWebSocket): Req[] => ws.sentJson().filter((m) => m.op === 6).map((m) => (m as { d: Req }).d);
const respond = (ws: FakeWebSocket, type: string, data: Record<string, unknown>, ok = true) => {
  const r = [...requests(ws)].reverse().find((x) => x.requestType === type);
  if (!r) throw new Error(`không có yêu cầu ${type}`);
  ws.serverSend({ op: 7, d: { requestType: type, requestId: r.requestId, requestStatus: { result: ok, code: ok ? 100 : 600 }, ...(ok ? { responseData: data } : {}) } });
};
const rec = (active: boolean, durationMs = 0, paused = false) => ({ outputActive: active, outputPaused: paused, outputDuration: durationMs, outputTimecode: "00:00:00.000" });
const stream = (active: boolean, durationMs = 0, reconnecting = false) => ({ outputActive: active, outputReconnecting: reconnecting, outputDuration: durationMs });
const event = (ws: FakeWebSocket, type: "RecordStateChanged" | "StreamStateChanged", active: boolean, state: string) =>
  ws.serverSend({ op: 5, d: { eventType: type, eventIntent: 64, eventData: { outputActive: active, outputState: `OBS_WEBSOCKET_OUTPUT_${state}` } } });

function boot(cfg: LaObsSettings = CFG, secrets: Record<string, string> = { "la.obs.password": SECRET_PW }, hello: unknown = HELLO_AUTH) {
  const h = makeHarness(secrets);
  const c = createObsConnector(() => cfg);
  c.start(h.deps);
  const ws = FakeWebSocket.last();
  ws.open();
  ws.serverSend(hello);
  return { h, c, ws };
}
/** Kết nối + Identified + trạng thái ban đầu (không ghi/phát). */
function ready() {
  const b = boot();
  b.ws.serverSend(IDENTIFIED);
  respond(b.ws, "GetRecordStatus", rec(false));
  respond(b.ws, "GetStreamStatus", stream(false));
  return b;
}

beforeEach(() => { vi.useFakeTimers(); FakeWebSocket.reset(); });
afterEach(() => { vi.useRealTimers(); });

describe("bắt tay Hello → Identify", () => {
  it("không timer/socket nào trước start()", () => {
    createObsConnector(() => CFG);
    expect(vi.getTimerCount()).toBe(0);
    expect(FakeWebSocket.instances).toHaveLength(0);
  });
  it("kết nối ws://host:port theo cài đặt", () => {
    const { ws } = boot({ ...CFG, host: "pc-studio.local", port: 4466 });
    expect(ws.url).toBe("ws://pc-studio.local:4466");
  });
  it("Hello có xác thực → Identify với chuỗi băm đúng, chỉ đăng ký Outputs", () => {
    const { ws } = boot();
    const idf = ws.sentJson()[0] as { op: number; d: Record<string, unknown> };
    expect(idf.op).toBe(1);
    expect(idf.d).toEqual({ rpcVersion: 1, eventSubscriptions: 64, authentication: expectedAuth(SECRET_PW) });
  });
  it("Hello không xác thực → Identify không có authentication (kể cả khi có mật khẩu lưu)", () => {
    const { ws } = boot(CFG, { "la.obs.password": SECRET_PW }, HELLO_OPEN);
    expect((ws.sentJson()[0] as { d: Record<string, unknown> }).d).toEqual({ rpcVersion: 1, eventSubscriptions: 64 });
  });
  it("mật khẩu rỗng/không lưu + OBS đòi xác thực → vẫn Identify (OBS sẽ từ chối)", () => {
    const { ws } = boot(CFG, {});
    expect((ws.sentJson()[0] as { d: { authentication: string } }).d.authentication).toBe(expectedAuth(""));
  });
  it("Identified → hỏi trạng thái ghi hình và phát; chỉ gửi Identify + Get*Status", () => {
    const { ws } = boot();
    ws.serverSend(IDENTIFIED);
    expect(requests(ws).map((r) => r.requestType).sort()).toEqual(["GetRecordStatus", "GetStreamStatus"]);
    for (const m of ws.sentJson()) expect([1, 6]).toContain(m.op);
  });
  it("quá hạn bắt tay → đóng và thử lại", () => {
    const h = makeHarness();
    const c = createObsConnector(() => CFG);
    c.start(h.deps);
    FakeWebSocket.last().open();
    const first = FakeWebSocket.last();
    vi.advanceTimersByTime(OBS_HANDSHAKE_TIMEOUT_MS);
    expect(first.closed).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    c.stop();
  });
});

describe("hiển thị ghi hình / phát", () => {
  it("không ghi/phát → không đẩy gì, không timer nào", () => {
    const { h } = ready();
    expect(h.pushed).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("đang ghi sẵn khi kết nối → activity status danger '00:12:34'", () => {
    const b = boot();
    b.ws.serverSend(IDENTIFIED);
    respond(b.ws, "GetRecordStatus", rec(true, 754_000));
    respond(b.ws, "GetStreamStatus", stream(false));
    expect(b.h.live().get("obs:record")).toMatchObject({ kind: "status", title: "Đang ghi hình", subtitle: "00:12:34", tone: "danger", expiresIn: 30 });
    expect(b.h.bad).toEqual([]);
  });
  it("sự kiện bắt đầu ghi → hỏi trạng thái rồi đẩy", () => {
    const { h, ws } = ready();
    event(ws, "RecordStateChanged", true, "STARTED");
    expect(h.pushed).toHaveLength(0);
    respond(ws, "GetRecordStatus", rec(true, 1500));
    expect(h.live().get("obs:record")).toMatchObject({ title: "Đang ghi hình", subtitle: "00:00:01" });
    expect(h.pushed).toHaveLength(1);
  });
  it("làm mới mỗi 5 s chỉ khi đang ghi; expiresIn được làm mới; thời lượng chạy", () => {
    const { h, ws } = ready();
    event(ws, "RecordStateChanged", true, "STARTED");
    respond(ws, "GetRecordStatus", rec(true, 0));
    expect(vi.getTimerCount()).toBe(1);
    const before = requests(ws).length;
    vi.advanceTimersByTime(4999);
    expect(requests(ws)).toHaveLength(before);
    vi.advanceTimersByTime(1);
    expect(requests(ws)).toHaveLength(before + 1);
    expect(requests(ws).at(-1)?.requestType).toBe("GetRecordStatus"); // không hỏi luồng khi luồng không phát
    respond(ws, "GetRecordStatus", rec(true, 5000));
    expect(h.live().get("obs:record")?.subtitle).toBe("00:00:05");
    vi.advanceTimersByTime(5000);
    respond(ws, "GetRecordStatus", rec(true, 10_000));
    expect(h.live().get("obs:record")?.subtitle).toBe("00:00:10");
    expect(h.pushed.every((p) => p.input.expiresIn === 30)).toBe(true);
  });
  it("tạm dừng → tone wait; tiếp tục → danger; dừng → gỡ ngay và hết timer", () => {
    const { h, ws } = ready();
    event(ws, "RecordStateChanged", true, "STARTED"); respond(ws, "GetRecordStatus", rec(true, 60_000));
    vi.advanceTimersByTime(700);
    event(ws, "RecordStateChanged", true, "PAUSED"); respond(ws, "GetRecordStatus", rec(true, 60_000, true));
    expect(h.live().get("obs:record")).toMatchObject({ title: "Tạm dừng ghi hình", tone: "wait", subtitle: "00:01:00" });
    vi.advanceTimersByTime(700);
    event(ws, "RecordStateChanged", true, "RESUMED"); respond(ws, "GetRecordStatus", rec(true, 61_000));
    expect(h.live().get("obs:record")).toMatchObject({ title: "Đang ghi hình", tone: "danger" });
    event(ws, "RecordStateChanged", false, "STOPPED");
    expect(h.live().has("obs:record")).toBe(false);
    expect(h.removed).toContain("obs:record");
    expect(vi.getTimerCount()).toBe(0);
    const n = ws.sent.length;
    vi.advanceTimersByTime(120_000);
    expect(ws.sent).toHaveLength(n); // dừng rồi thì không poll nữa
  });
  it("phản hồi cũ đến muộn sau sự kiện dừng không làm hiện lại 'ma'", () => {
    const { h, ws } = ready();
    event(ws, "RecordStateChanged", true, "STARTED");
    const stale = [...requests(ws)].reverse().find((r) => r.requestType === "GetRecordStatus")!;
    event(ws, "RecordStateChanged", false, "STOPPED");
    ws.serverSend({ op: 7, d: { requestType: "GetRecordStatus", requestId: stale.requestId, requestStatus: { result: true, code: 100 }, responseData: rec(true, 1000) } });
    expect(h.live().size).toBe(0);
    expect(h.pushed).toHaveLength(0);
  });
  it("phát trực tiếp: obs:stream danger, kết nối lại → warn; ghi và phát cùng lúc ≤ 2 lần đẩy/giây", () => {
    const { h, ws } = ready();
    event(ws, "RecordStateChanged", true, "STARTED"); event(ws, "StreamStateChanged", true, "STARTED");
    respond(ws, "GetRecordStatus", rec(true, 0)); respond(ws, "GetStreamStatus", stream(true, 2000));
    expect(h.live().get("obs:stream")).toMatchObject({ title: "Đang phát trực tiếp", tone: "danger", subtitle: "00:00:02" });
    vi.advanceTimersByTime(1000);
    event(ws, "StreamStateChanged", true, "RECONNECTING"); respond(ws, "GetStreamStatus", stream(true, 3000, true));
    expect(h.live().get("obs:stream")).toMatchObject({ tone: "warn" });
    expect(h.live().size).toBe(2);
    vi.advanceTimersByTime(30_000);
    expect(h.maxPerSecond()).toBeLessThanOrEqual(2);
    expect(h.bad).toEqual([]);
  });
  it("vượt 2 lần/giây → hoãn rồi đẩy bù ở lần hẹn giờ kế tiếp (không mất, không vượt hạn mức)", () => {
    const { h, ws } = ready();
    event(ws, "RecordStateChanged", true, "STARTED"); event(ws, "StreamStateChanged", true, "STARTED");
    respond(ws, "GetRecordStatus", rec(true, 0)); respond(ws, "GetStreamStatus", stream(true, 0));
    event(ws, "StreamStateChanged", true, "RECONNECTING"); respond(ws, "GetStreamStatus", stream(true, 1000, true));
    expect(h.live().get("obs:stream")).toMatchObject({ tone: "danger" }); // bản mới bị hoãn
    expect(h.pushed).toHaveLength(2);
    vi.advanceTimersByTime(1000);
    expect(h.live().get("obs:stream")).toMatchObject({ tone: "warn" });
    expect(h.pushed).toHaveLength(3);
    expect(h.maxPerSecond()).toBeLessThanOrEqual(2);
  });
  it("yêu cầu trạng thái lỗi → bỏ qua, không đẩy, không vỡ", () => {
    const { h, ws } = ready();
    event(ws, "RecordStateChanged", true, "STARTED");
    respond(ws, "GetRecordStatus", {}, false);
    expect(h.pushed).toHaveLength(0);
    expect(h.fails).toEqual([]);
  });
  it("thông điệp rác không làm vỡ connector", () => {
    const { ws, h } = ready();
    ws.serverSend("không phải json"); ws.serverSend({ op: 99 }); ws.serverSend({ op: 5, d: { eventType: "InputMuteStateChanged" } });
    expect(h.fails).toEqual([]);
  });
});

describe("sai mật khẩu", () => {
  it("đóng với mã 4009 → fail('OBS: sai mật khẩu'), dừng thử lại, không còn timer", () => {
    const { h, ws } = boot();
    ws.serverClose(4009);
    expect(h.fails).toEqual(["OBS: sai mật khẩu"]);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(300_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
  it("sai mật khẩu khi đang hiện activity → gỡ activity", () => {
    const { h, ws } = ready();
    event(ws, "RecordStateChanged", true, "STARTED"); respond(ws, "GetRecordStatus", rec(true, 0));
    ws.serverClose(4009);
    expect(h.live().size).toBe(0);
  });
});

describe("mất kết nối và lùi dần", () => {
  it("OBS chưa chạy: thử lại sau 5, 10, 20, 40, 60, 60 s với MỘT timer duy nhất", () => {
    const h = makeHarness({});
    const c = createObsConnector(() => CFG);
    c.start(h.deps);
    const delays = [5000, 10_000, 20_000, 40_000, 60_000, 60_000];
    for (const d of delays) {
      const n = FakeWebSocket.instances.length;
      FakeWebSocket.last().serverClose(1006); // từ chối kết nối
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(d - 1);
      expect(FakeWebSocket.instances).toHaveLength(n);
      vi.advanceTimersByTime(1);
      expect(FakeWebSocket.instances).toHaveLength(n + 1);
    }
    c.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(h.fails).toEqual([]); // OBS chưa chạy không phải lỗi nặng
  });
  it("mất kết nối giữa chừng: gỡ activity ngay; kết nối lại thành công thì lùi dần về 5 s", () => {
    const { h, ws, c } = ready();
    event(ws, "RecordStateChanged", true, "STARTED"); respond(ws, "GetRecordStatus", rec(true, 0));
    expect(h.live().size).toBe(1);
    ws.serverClose(1006);
    expect(h.live().size).toBe(0);
    vi.advanceTimersByTime(5000);
    const ws2 = FakeWebSocket.last();
    expect(ws2).not.toBe(ws);
    ws2.serverClose(1006);
    vi.advanceTimersByTime(10_000);
    const ws3 = FakeWebSocket.last();
    ws3.open(); ws3.serverSend(HELLO_AUTH); ws3.serverSend(IDENTIFIED);
    respond(ws3, "GetRecordStatus", rec(true, 99_000)); respond(ws3, "GetStreamStatus", stream(false));
    expect(h.live().get("obs:record")?.subtitle).toBe("00:01:39");
    ws3.serverClose(1006);
    vi.advanceTimersByTime(4999);
    expect(FakeWebSocket.instances).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(4);
    c.stop();
  });
  it("sự kiện của socket cũ sau khi đã thay socket bị bỏ qua", () => {
    const { h, ws, c } = ready();
    ws.serverClose(1006);
    vi.advanceTimersByTime(5000);
    ws.serverSend({ op: 5, d: { eventType: "RecordStateChanged", eventData: { outputActive: true, outputState: "OBS_WEBSOCKET_OUTPUT_STARTED" } } });
    expect(h.pushed).toHaveLength(0);
    c.stop();
  });
});

describe("stop()", () => {
  it("không để lại timer/socket, gỡ activity, idempotent", () => {
    const { h, ws, c } = ready();
    event(ws, "RecordStateChanged", true, "STARTED"); respond(ws, "GetRecordStatus", rec(true, 0));
    event(ws, "StreamStateChanged", true, "STARTED"); respond(ws, "GetStreamStatus", stream(true, 0));
    expect(vi.getTimerCount()).toBe(1);
    c.stop();
    expect(ws.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.live().size).toBe(0);
    expect(h.removed).toEqual(expect.arrayContaining(["obs:record", "obs:stream"]));
    const rm = h.removed.length;
    c.stop();
    expect(h.removed).toHaveLength(rm);
    const pushed = h.pushed.length;
    ws.serverSend({ op: 5, d: { eventType: "RecordStateChanged", eventData: { outputActive: true, outputState: "OBS_WEBSOCKET_OUTPUT_STARTED" } } });
    vi.advanceTimersByTime(120_000);
    expect(h.pushed).toHaveLength(pushed);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
  it("stop trong lúc chờ thử lại hủy timer; sau đó start lại được", () => {
    const h = makeHarness({});
    const c = createObsConnector(() => CFG);
    c.start(h.deps);
    FakeWebSocket.last().serverClose(1006);
    expect(vi.getTimerCount()).toBe(1);
    c.stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(120_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    c.start(h.deps);
    expect(FakeWebSocket.instances).toHaveLength(2);
    c.stop();
  });
  it("stop khi đang kết nối (chưa bắt tay) hủy hạn bắt tay", () => {
    const h = makeHarness({});
    const c = createObsConnector(() => CFG);
    c.start(h.deps);
    c.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(FakeWebSocket.last().closed).toBe(true);
  });
});

describe("kiểm lại địa chỉ trong connector", () => {
  it.each([["evil.com/path"], ["user@host"], ["a b"], [""], ["[::1]"]])("host không hợp lệ %j → fail, không mở socket", (host) => {
    const h = makeHarness({});
    const c = createObsConnector(() => ({ ...CFG, host }));
    c.start(h.deps);
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(h.fails).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each([[0], [70000], [4455.5]])("cổng không hợp lệ %j → fail", (port) => {
    const h = makeHarness({});
    createObsConnector(() => ({ ...CFG, port })).start(h.deps);
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(h.fails).toHaveLength(1);
  });
  it("runtime không có WebSocket → fail", () => {
    const h = makeHarness({}, { noWs: true });
    createObsConnector(() => CFG).start(h.deps);
    expect(h.fails).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("không rò bí mật", () => {
  it("log không chứa mật khẩu hay chuỗi băm; khung gửi đi không chứa mật khẩu thô", () => {
    const { h, ws } = boot();
    ws.serverSend(IDENTIFIED);
    respond(ws, "GetRecordStatus", rec(true, 1000)); respond(ws, "GetStreamStatus", stream(false));
    ws.serverClose(1006);
    vi.advanceTimersByTime(5000);
    FakeWebSocket.last().serverClose(4009);
    const blob = h.logs.join("\n") + h.fails.join("\n") + JSON.stringify(h.pushed) + h.removed.join("\n");
    expect(h.logs.length).toBeGreaterThan(0);
    expect(blob).not.toContain(SECRET_PW);
    expect(blob).not.toContain(expectedAuth(SECRET_PW));
    expect(ws.sent.join("")).not.toContain(SECRET_PW);
  });
});

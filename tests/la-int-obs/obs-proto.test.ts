import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { backoffMs } from "../../src/core/lai-obs-retry";
import {
  OBS_ALLOWED_REQUESTS, OBS_CLOSE_AUTH_FAILED, OBS_EXPIRES_IN_SEC, OBS_OFF, OBS_SUB_OUTPUTS, applyObsEvent, applyObsStatus, buildIdentify, buildRequest, fmtHms,
  obsActivity, obsAuthString, obsHostOk, obsUrl, parseObsMessage, timecodeMs,
} from "../../src/core/lai-obs-proto";
import { nodeSha256B64 } from "../../src/main/la-int/obs/connector";
import { violations } from "./fakes";

// Vector tự tính ĐỘC LẬP (từng bước trên Buffer, không dùng chung hàm với mã nguồn).
function independentAuth(password: string, salt: string, challenge: string): string {
  const secret = createHash("sha256").update(Buffer.from(password + salt, "utf8")).digest().toString("base64");
  return createHash("sha256").update(Buffer.from(secret + challenge, "utf8")).digest().toString("base64");
}

describe("công thức xác thực obs-websocket v5", () => {
  const pw = "supersecretpassword", salt = "lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=", challenge = "+IxH4CnCiqpX1rM9scsNynZzbOe4KhTLRxoi/UBRdrE=";
  it("khớp vector tính độc lập và vector cố định", () => {
    expect(obsAuthString(pw, salt, challenge, nodeSha256B64)).toBe(independentAuth(pw, salt, challenge));
    // Vector cố định (tự tính một lần bằng node:crypto, ghim để phát hiện hồi quy)
    expect(obsAuthString(pw, salt, challenge, nodeSha256B64)).toBe("T0pD8P3fz3rTTDtfJfDBukNMNGYc1tSDZjxHLNy0nF0=");
  });
  it("thứ tự băm đúng: đổi chỗ password/salt hay secret/challenge cho kết quả khác", () => {
    const a = obsAuthString(pw, salt, challenge, nodeSha256B64);
    expect(obsAuthString(salt, pw, challenge, nodeSha256B64)).not.toBe(a);
    expect(obsAuthString(pw, salt, "x" + challenge, nodeSha256B64)).not.toBe(a);
  });
  it("mật khẩu rỗng vẫn tính được (OBS sẽ từ chối bằng 4009)", () => {
    expect(obsAuthString("", salt, challenge, nodeSha256B64)).toBe(independentAuth("", salt, challenge));
  });
});

describe("dựng thông điệp", () => {
  it("Identify: rpcVersion 1, chỉ đăng ký Outputs (1<<6), authentication tùy chọn", () => {
    expect(OBS_SUB_OUTPUTS).toBe(64);
    expect(JSON.parse(buildIdentify())).toEqual({ op: 1, d: { rpcVersion: 1, eventSubscriptions: 64 } });
    expect(JSON.parse(buildIdentify("abc"))).toEqual({ op: 1, d: { rpcVersion: 1, eventSubscriptions: 64, authentication: "abc" } });
  });
  it("Request op 6", () => {
    expect(JSON.parse(buildRequest("GetRecordStatus", "r1"))).toEqual({ op: 6, d: { requestType: "GetRecordStatus", requestId: "r1" } });
    expect([...OBS_ALLOWED_REQUESTS]).toEqual(["GetRecordStatus", "GetStreamStatus"]);
  });
});

describe("đọc thông điệp", () => {
  const msg = (o: unknown) => JSON.stringify(o);
  it("Hello có/không có authentication", () => {
    expect(parseObsMessage(msg({ op: 0, d: { rpcVersion: 1 } }))).toEqual({ kind: "hello" });
    expect(parseObsMessage(msg({ op: 0, d: { authentication: { challenge: "c", salt: "s" } } }))).toEqual({ kind: "hello", auth: { challenge: "c", salt: "s" } });
    expect(parseObsMessage(msg({ op: 0, d: { authentication: { challenge: "c" } } }))).toEqual({ kind: "hello" });
  });
  it("Identified, sự kiện Outputs, sự kiện khác bị bỏ qua", () => {
    expect(parseObsMessage(msg({ op: 2, d: { negotiatedRpcVersion: 1 } }))).toEqual({ kind: "identified" });
    expect(parseObsMessage(msg({ op: 5, d: { eventType: "RecordStateChanged", eventIntent: 64, eventData: { outputActive: true, outputState: "OBS_WEBSOCKET_OUTPUT_STARTED", outputPath: null } } })))
      .toEqual({ kind: "event", output: "record", active: true, state: "OBS_WEBSOCKET_OUTPUT_STARTED" });
    expect(parseObsMessage(msg({ op: 5, d: { eventType: "StreamStateChanged", eventData: { outputActive: false, outputState: "OBS_WEBSOCKET_OUTPUT_STOPPED" } } })))
      .toEqual({ kind: "event", output: "stream", active: false, state: "OBS_WEBSOCKET_OUTPUT_STOPPED" });
    expect(parseObsMessage(msg({ op: 5, d: { eventType: "CurrentProgramSceneChanged", eventData: {} } }))).toEqual({ kind: "ignored" });
  });
  it("RequestResponse: thành công, thất bại, dự phòng timecode", () => {
    const ok = parseObsMessage(msg({ op: 7, d: { requestType: "GetRecordStatus", requestId: "r1", requestStatus: { result: true, code: 100 }, responseData: { outputActive: true, outputPaused: true, outputTimecode: "00:00:05.250", outputDuration: 5250 } } }));
    expect(ok).toEqual({ kind: "response", requestType: "GetRecordStatus", requestId: "r1", ok: true, code: 100, data: { active: true, paused: true, reconnecting: false, durationMs: 5250 } });
    const tc = parseObsMessage(msg({ op: 7, d: { requestType: "GetStreamStatus", requestId: "r2", requestStatus: { result: true, code: 100 }, responseData: { outputActive: true, outputReconnecting: true, outputTimecode: "01:02:03.500" } } }));
    expect(tc).toMatchObject({ ok: true, data: { reconnecting: true, durationMs: 3_723_500 } });
    expect(parseObsMessage(msg({ op: 7, d: { requestType: "GetRecordStatus", requestId: "r3", requestStatus: { result: false, code: 600, comment: "x" } } }))).toEqual({ kind: "response", requestType: "GetRecordStatus", requestId: "r3", ok: false, code: 600 });
  });
  it("rác, không phải chuỗi, quá lớn → null", () => {
    expect(parseObsMessage("không phải json")).toBeNull();
    expect(parseObsMessage(Buffer.from("{}"))).toBeNull();
    expect(parseObsMessage(msg({ nop: 1 }))).toBeNull();
    expect(parseObsMessage("x".repeat(70_000))).toBeNull();
    expect(parseObsMessage(msg({ op: 7, d: {} }))).toBeNull();
  });
  it("timecodeMs", () => { expect(timecodeMs("00:12:34.567")).toBe(754_567); expect(timecodeMs("zz")).toBe(0); expect(timecodeMs(undefined)).toBe(0); });
});

describe("trạng thái đầu ra và activity", () => {
  it("applyObsEvent: bắt đầu, tạm dừng, tiếp tục, dừng", () => {
    let s = applyObsEvent(OBS_OFF, { active: true, state: "OBS_WEBSOCKET_OUTPUT_STARTED" });
    expect(s).toMatchObject({ active: true, paused: false });
    s = applyObsEvent(s, { active: true, state: "OBS_WEBSOCKET_OUTPUT_PAUSED" });
    expect(s.paused).toBe(true);
    s = applyObsEvent(s, { active: true, state: "OBS_WEBSOCKET_OUTPUT_RESUMED" });
    expect(s.paused).toBe(false);
    expect(applyObsEvent(s, { active: false, state: "OBS_WEBSOCKET_OUTPUT_STOPPED" })).toEqual(OBS_OFF);
    // STOPPING có outputActive=false → coi như không hoạt động
    expect(applyObsEvent(s, { active: false, state: "OBS_WEBSOCKET_OUTPUT_STOPPING" }).active).toBe(false);
    const r = applyObsEvent(OBS_OFF, { active: true, state: "OBS_WEBSOCKET_OUTPUT_RECONNECTING" });
    expect(r.reconnecting).toBe(true);
    expect(applyObsEvent(r, { active: true, state: "OBS_WEBSOCKET_OUTPUT_RECONNECTED" }).reconnecting).toBe(false);
  });
  it("fmtHms", () => {
    expect(fmtHms(754_000)).toBe("00:12:34");
    expect(fmtHms(0)).toBe("00:00:00");
    expect(fmtHms(NaN)).toBe("00:00:00");
    expect(fmtHms(100 * 3600 * 1000 + 999)).toBe("100:00:00");
  });
  it("obsActivity: ghi hình / tạm dừng / phát / kết nối lại / không hoạt động", () => {
    expect(obsActivity("record", OBS_OFF)).toBeNull();
    const rec = obsActivity("record", applyObsStatus({ active: true, paused: false, reconnecting: false, durationMs: 754_000 }));
    expect(rec).toMatchObject({ id: "obs:record", kind: "status", title: "Đang ghi hình", subtitle: "00:12:34", tone: "danger", expiresIn: OBS_EXPIRES_IN_SEC });
    expect(obsActivity("record", { active: true, paused: true, reconnecting: false, durationMs: 1000 })).toMatchObject({ title: "Tạm dừng ghi hình", tone: "wait" });
    expect(obsActivity("stream", { active: true, paused: false, reconnecting: false, durationMs: 0 })).toMatchObject({ id: "obs:stream", title: "Đang phát trực tiếp", tone: "danger" });
    expect(obsActivity("stream", { active: true, paused: false, reconnecting: true, durationMs: 0 })).toMatchObject({ tone: "warn" });
  });
  it("mọi activity thỏa ràng buộc la-core (id, title, expiresIn 1..86400, ≤ 4 KB, văn bản thuần)", () => {
    for (const k of ["record", "stream"] as const) for (const paused of [false, true]) for (const reconnecting of [false, true]) {
      const a = obsActivity(k, { active: true, paused, reconnecting, durationMs: 123_456_789 });
      expect(a).not.toBeNull();
      expect(violations(a!)).toEqual([]);
      expect(a!.expiresIn).toBeLessThanOrEqual(60);
    }
  });
});

describe("địa chỉ và lùi dần", () => {
  it("host/cổng", () => {
    expect(obsUrl("127.0.0.1", 4455)).toBe("ws://127.0.0.1:4455");
    expect(obsUrl("my-pc.local", 1)).toBe("ws://my-pc.local:1");
    for (const h of ["", "a b", "evil.com/x", "a@b", "[::1]", "x".repeat(254), "h:1", 5, null]) expect(obsHostOk(h)).toBe(false);
    for (const p of [0, 65536, 1.5, NaN, "4455"]) expect(obsUrl("localhost", p)).toBeNull();
  });
  it("backoff 5 → 60 s", () => {
    expect([0, 1, 2, 3, 4, 5, 20].map(backoffMs)).toEqual([5000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000]);
    expect(backoffMs(-3)).toBe(5000);
    expect(backoffMs(NaN)).toBe(5000);
    expect(OBS_CLOSE_AUTH_FAILED).toBe(4009);
  });
});

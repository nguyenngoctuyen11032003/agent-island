import { describe, expect, it } from "vitest";
import { mergeState, parseAudioLine, sanitizeId } from "../../src/main/audio/audio";
import { APP_A, APP_B, DEV_1, DEV_2, listMsg } from "./fake";

const ctx = { now: 1000, canSwitchDevice: false };

describe("sanitizeId", () => {
  it.each(["master", "chrome|92f1fec3", "{0.0.0.00000000}.{ecaf307a-7ca8-421f-a073-ccba42f156b8}", "ứng dụng|0a0b0c0d", "app (2)|ff"])("nhận %s", (id) => {
    expect(sanitizeId(id)).toBe(id);
  });
  it.each(["", "   ", "a:b", "vol:master:1", "a\nb", "a\u0000b", "x".repeat(161), "a;b", "a\"b", "a\\b", "a/b", "a$b"])("từ chối %j", (id) => {
    expect(sanitizeId(id)).toBeNull();
  });
  it("từ chối kiểu không phải chuỗi", () => {
    expect(sanitizeId(5)).toBeNull();
    expect(sanitizeId(null)).toBeNull();
    expect(sanitizeId(undefined)).toBeNull();
    expect(sanitizeId({})).toBeNull();
  });
});

describe("parseAudioLine", () => {
  it("đọc list đầy đủ", () => {
    const m = parseAudioLine(JSON.stringify(listMsg()));
    expect(m).toEqual({
      kind: "list",
      master: { volume: 0.4, muted: false, peak: 0 },
      apps: [APP_A, APP_B],
      devices: [DEV_1, DEV_2],
    });
  });
  it("dòng hỏng/không phải JSON/loại lạ trả null", () => {
    for (const l of ["", "xin chào", "{", "[1,2]", "{\"t\":\"khac\"}", "{\"x\":1}", "null", "{\"t\":\"ack\"}"]) expect(parseAudioLine(l)).toBeNull();
  });
  it("kẹp số về 0..1, bỏ NaN/chuỗi, làm tròn mức đỉnh 2 chữ số", () => {
    const m = parseAudioLine(JSON.stringify(listMsg({
      master: { volume: 7, muted: true, peak: 0.123456 },
      apps: [{ ...APP_A, volume: -3, peak: "x" }, { ...APP_B, volume: 0.5, pid: -4 }],
    })));
    expect(m?.kind).toBe("list");
    if (m?.kind !== "list") return;
    expect(m.master).toEqual({ volume: 1, muted: true, peak: 0.12 });
    expect(m.apps[0]).toMatchObject({ volume: 0, peak: 0 });
    expect(m.apps[1]).toMatchObject({ pid: 0 });
  });
  it("bỏ app/thiết bị có id không hợp lệ, giới hạn số lượng", () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ ...APP_A, id: `app${i}|0000000${i % 10}` }));
    const m = parseAudioLine(JSON.stringify(listMsg({ apps: [{ ...APP_A, id: "a:b" }, 5, null, ...many], devices: [{ ...DEV_1, id: "x:y" }, DEV_2] })));
    if (m?.kind !== "list") throw new Error("phải là list");
    expect(m.apps.length).toBe(128);
    expect(m.apps.find((a) => a.id === "a:b")).toBeUndefined();
    expect(m.devices).toEqual([DEV_2]);
  });
  it("pin: chỉ nhận số nguyên 0..100, còn lại để trống (không bịa)", () => {
    const dev = (battery: unknown) => ({ ...DEV_2, battery });
    const m = parseAudioLine(JSON.stringify(listMsg({ devices: [dev(55), dev(101), dev(-1), dev(50.5), dev("80"), dev(null), { ...DEV_2, id: "{x}", battery: undefined }] })));
    if (m?.kind !== "list") throw new Error("phải là list");
    expect(m.devices.map((d) => d.battery)).toEqual([55, undefined, undefined, undefined, undefined, undefined, undefined]);
    expect("battery" in m.devices[1]!).toBe(false);
  });
  it("tên thiếu thì lấy exe/id", () => {
    const m = parseAudioLine(JSON.stringify(listMsg({ apps: [{ ...APP_A, name: "" }], devices: [{ id: "{d}" }] })));
    if (m?.kind !== "list") throw new Error("phải là list");
    expect(m.apps[0]?.name).toBe("chrome");
    expect(m.devices[0]).toEqual({ id: "{d}", name: "{d}", isDefault: false });
  });
  it("peak, ack, err, ready", () => {
    expect(parseAudioLine("{\"t\":\"peak\",\"master\":0.5,\"apps\":{\"chrome|92f1fec3\":0.333,\"a:b\":1}}")).toEqual({ kind: "peak", master: 0.5, apps: { "chrome|92f1fec3": 0.33 } });
    expect(parseAudioLine("{\"t\":\"ack\",\"cmd\":\"device\",\"ok\":false,\"error\":\"switch-disabled\"}")).toEqual({ kind: "ack", cmd: "device", ok: false, error: "switch-disabled" });
    expect(parseAudioLine("{\"t\":\"ack\",\"cmd\":\"vol\",\"ok\":true}")).toEqual({ kind: "ack", cmd: "vol", ok: true });
    expect(parseAudioLine("{\"t\":\"err\",\"cmd\":\"x\",\"msg\":\"hỏng\"}")).toEqual({ kind: "err", cmd: "x", msg: "hỏng" });
    expect(parseAudioLine("{\"t\":\"ready\"}")).toEqual({ kind: "ready" });
  });
});

describe("mergeState", () => {
  const list = () => {
    const m = parseAudioLine(JSON.stringify(listMsg()));
    if (m?.kind !== "list") throw new Error("phải là list");
    return m;
  };
  it("list thay toàn bộ, gắn available/canSwitchDevice/at", () => {
    const s = mergeState(null, list(), { now: 5, canSwitchDevice: true });
    expect(s).toMatchObject({ available: true, canSwitchDevice: true, at: 5, apps: [APP_A, APP_B], devices: [DEV_1, DEV_2] });
    expect(s?.reason).toBeUndefined();
  });
  it("peak cập nhật mức đỉnh, app vắng về 0, id lạ bị bỏ", () => {
    const base = mergeState(null, list(), ctx);
    const s = mergeState(base, { kind: "peak", master: 0.7, apps: { [APP_A.id]: 0.9, "ma|00000000": 1 } }, { now: 2000, canSwitchDevice: false });
    expect(s?.master.peak).toBe(0.7);
    expect(s?.apps.map((a) => a.peak)).toEqual([0.9, 0]);
    expect(s?.apps.length).toBe(2);
    expect(s?.at).toBe(2000);
    expect(base?.apps[0]?.peak).toBe(0); // không đột biến bản cũ
  });
  it("peak khi chưa có list hoặc không khả dụng thì giữ nguyên", () => {
    expect(mergeState(null, { kind: "peak", master: 1, apps: {} }, ctx)).toBeNull();
    const off = { available: false, reason: "helper-failed", master: { volume: 0, muted: false, peak: 0 }, apps: [], devices: [], canSwitchDevice: false, at: 1 };
    expect(mergeState(off, { kind: "peak", master: 1, apps: {} }, ctx)).toBe(off);
  });
  it("ack/err/ready không đổi trạng thái", () => {
    const base = mergeState(null, list(), ctx);
    expect(mergeState(base, { kind: "ack", cmd: "vol", ok: true }, ctx)).toBe(base);
    expect(mergeState(base, { kind: "err", msg: "x" }, ctx)).toBe(base);
    expect(mergeState(base, { kind: "ready" }, ctx)).toBe(base);
  });
});

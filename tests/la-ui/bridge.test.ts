import { describe, expect, it } from "vitest";
import { createLaBridge, defaultRaw } from "../../src/renderer/live/bridge";
import { FAKE_TOKEN, fakeRaw } from "./helpers";

describe("bridge: an toàn khi window.island.la chưa có", () => {
  it("mọi lời gọi trả no-bridge, không ném; available=false; sự kiện trả hàm hủy rỗng", async () => {
    const b = createLaBridge(() => undefined);
    expect(b.available()).toBe(false);
    for (const r of await Promise.all([b.status(), b.plugins(), b.pluginCreate({ name: "ab", permissions: [] }), b.manifestPreview("{}"), b.pluginImport("{}"), b.pluginSetPermissions("a", []), b.pluginSetEnabled("a", true), b.pluginRevoke("a"), b.pluginRotate("a"), b.activities(), b.action("a", "b"), b.dismiss("a"), b.connectors()])) {
      expect(r).toEqual({ ok: false, code: "no-bridge" });
    }
    expect(b.onActivities(() => {})).toBeTypeOf("function");
    expect(() => b.onPlugins(() => {})()).not.toThrow();
    expect(() => b.onConnectors(() => {})()).not.toThrow();
  });
  it("defaultRaw: không có window / thiếu invoke → undefined", () => {
    expect(defaultRaw()).toBeUndefined();
    (globalThis as { window?: unknown }).window = { island: { la: { invoke: () => 1 } } };
    expect(defaultRaw()).toBeUndefined();
    (globalThis as { window?: unknown }).window = { island: { la: { invoke: async () => 1, on: () => () => {} } } };
    expect(defaultRaw()).toBeDefined();
    delete (globalThis as { window?: unknown }).window;
  });
});

describe("bridge: đúng tên kênh và tham số (LA_CHANNELS)", () => {
  it("gọi invoke(<tên>, …) theo hợp đồng", async () => {
    const f = fakeRaw({ pluginCreate: () => ({ plugin: { id: "ab", name: "ab", permissions: [] }, token: FAKE_TOKEN }), action: () => ({ delivered: true }) });
    const b = createLaBridge(() => f.raw);
    expect(b.available()).toBe(true);
    await b.status(); await b.plugins(); await b.activities(); await b.connectors();
    await b.pluginCreate({ name: "ab", permissions: ["network"], networkHosts: ["x.io"] });
    await b.manifestPreview("{\"a\":1}"); await b.pluginImport("{\"a\":1}");
    await b.pluginSetPermissions("ab", ["network"]); await b.pluginSetEnabled("ab", false); await b.pluginRevoke("ab"); await b.pluginRotate("ab");
    expect(await b.action("act", "btn")).toEqual({ ok: true, value: { delivered: true } });
    await b.dismiss("act");
    expect(f.calls).toEqual([
      ["status", []], ["plugins", []], ["activities", []], ["connectors", []],
      ["pluginCreate", [{ name: "ab", permissions: ["network"], networkHosts: ["x.io"] }]],
      ["manifestPreview", ["{\"a\":1}"]], ["pluginImport", ["{\"a\":1}"]],
      ["pluginSetPermissions", [{ id: "ab", permissions: ["network"] }]], ["pluginSetEnabled", [{ id: "ab", enabled: false }]], ["pluginRevoke", ["ab"]], ["pluginRotate", ["ab"]],
      ["action", [{ activityId: "act", actionId: "btn" }]], ["dismiss", ["act"]],
    ]);
  });
  it("token trả về nguyên vẹn; trả lời thiếu token → invalid", async () => {
    const good = createLaBridge(() => fakeRaw({ pluginRotate: () => ({ token: FAKE_TOKEN }) }).raw);
    expect(await good.pluginRotate("a")).toEqual({ ok: true, value: { token: FAKE_TOKEN } });
    const bad = createLaBridge(() => fakeRaw({ pluginRotate: () => ({}) }).raw);
    expect(await bad.pluginRotate("a")).toEqual({ ok: false, code: "invalid" });
  });
  it("trả lời sai kiểu → invalid; void thành công dù main trả undefined", async () => {
    const b = createLaBridge(() => fakeRaw({ plugins: () => "x", status: () => 5, activities: () => null, pluginRevoke: () => undefined, pluginSetEnabled: () => undefined }).raw);
    expect(await b.plugins()).toEqual({ ok: false, code: "invalid" });
    expect(await b.status()).toEqual({ ok: false, code: "invalid" });
    expect(await b.activities()).toEqual({ ok: false, code: "invalid" });
    expect(await b.pluginRevoke("a")).toEqual({ ok: true, value: null });
    expect(await b.pluginSetEnabled("a", true)).toEqual({ ok: true, value: null });
  });
  it("lỗi IPC → code failed, KHÔNG chép thông điệp thô (có thể chứa token)", async () => {
    const b = createLaBridge(() => fakeRaw({ pluginRotate: () => { throw new Error(`Error invoking 'la:pluginRotate' with ${FAKE_TOKEN}`); } }).raw);
    const r = await b.pluginRotate("a");
    expect(r).toEqual({ ok: false, code: "failed" });
    expect(JSON.stringify(r)).not.toContain(FAKE_TOKEN);
  });
  it("manifestPreview: ok → manifest đã kẹp; lỗi lõi → invalid + lý do; ném → failed", async () => {
    const okB = createLaBridge(() => fakeRaw({ manifestPreview: () => ({ ok: true, value: { name: "bot", version: "1.0.0", author: "An", description: "d", permissions: ["network", "zzz", "liveActivity.write"], network: ["a.io"] } }) }).raw);
    const r = await okB.manifestPreview("x");
    expect(r).toEqual({ ok: true, value: { name: "bot", version: "1.0.0", author: "An", description: "d", permissions: ["liveActivity.write", "network"], network: ["a.io"] } });
    const bad = createLaBridge(() => fakeRaw({ manifestPreview: () => ({ ok: false, error: { code: "bad_schema", message: "thiếu author", field: "author" } }) }).raw);
    expect(await bad.manifestPreview("x")).toEqual({ ok: false, code: "invalid", detail: "thiếu author" });
    const thrown = createLaBridge(() => fakeRaw({ manifestPreview: () => { throw new Error("boom"); } }).raw);
    expect(await thrown.manifestPreview("x")).toEqual({ ok: false, code: "failed" });
  });
  it("sự kiện: parse dữ liệu, hủy đăng ký được; on ném thì không vỡ", () => {
    const f = fakeRaw();
    const b = createLaBridge(() => f.raw);
    const got: unknown[] = [];
    const off = b.onActivities((l) => got.push(l));
    f.emit("activities", [{ id: "x", kind: "status", title: "t", source: "p" }, "rác"]);
    expect(got).toHaveLength(1);
    expect((got[0] as Array<{ id: string }>).map((a) => a.id)).toEqual(["x"]);
    expect(f.listenerCount("activities")).toBe(1);
    off();
    expect(f.listenerCount("activities")).toBe(0);
    const throwing = createLaBridge(() => ({ invoke: async () => 1, on: () => { throw new Error("x"); } }));
    expect(() => throwing.onPlugins(() => {})()).not.toThrow();
  });
});

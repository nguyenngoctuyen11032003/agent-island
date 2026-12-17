import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LA_SETTINGS, type LaConnector, type LaConnectorDeps, type LaConnectorId, type LaSettings } from "../../src/core/m9-types";
import { createLaRegistry } from "../../src/main/la/registry";
import { createLaSecretStore } from "../../src/main/la/secrets";
import { createLaService } from "../../src/main/la/service";
import { createSupervisor } from "../../src/main/la/supervisor";
import { act } from "./helpers";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
afterEach(() => { vi.useRealTimers(); });

const cfg = (over: Partial<Record<LaConnectorId, boolean>> = {}, enabled = true): LaSettings => ({
  ...DEFAULT_LA_SETTINGS, enabled,
  integrations: Object.fromEntries(Object.entries(DEFAULT_LA_SETTINGS.integrations).map(([k, v]) => [k, { ...v, enabled: over[k as LaConnectorId] === true }])) as LaSettings["integrations"],
});

interface Fake extends LaConnector { starts: number; stops: number; deps?: LaConnectorDeps; startImpl?: (d: LaConnectorDeps) => void | Promise<void> }
const fake = (id: LaConnectorId, impl?: Fake["startImpl"]): Fake => {
  const f: Fake = {
    id, starts: 0, stops: 0, startImpl: impl,
    start(d) { f.starts++; f.deps = d; return f.startImpl?.(d); },
    stop() { f.stops++; },
  };
  return f;
};
function mk(list: LaConnector[], extra: { log?: string[] } = {}) {
  const registry = createLaRegistry();
  const service = createLaService({ registry });
  const secrets = createLaSecretStore({ available: () => true, encrypt: (s) => s, decrypt: (s) => String(s) });
  const logs = extra.log ?? [];
  const sup = createSupervisor({ service, secrets, WebSocket: globalThis.WebSocket, fetch: (() => Promise.reject(new Error("no net"))) as never, now: () => Date.now(), log: (m) => logs.push(m), backoffBaseMs: 100 });
  sup.setConnectors(list);
  return { sup, service, logs };
}
const view = (sup: ReturnType<typeof mk>["sup"], id: LaConnectorId) => sup.views().find((v) => v.id === id)!;

describe("supervisor", () => {
  it("connector tắt thì không chạy gì; cổng tắt thì mọi connector dừng", async () => {
    const c = fake("jira");
    const { sup } = mk([c]);
    await sup.apply(cfg({}));
    expect(c.starts).toBe(0);
    expect(view(sup, "jira")).toMatchObject({ enabled: false, status: "off" });
    await sup.apply(cfg({ jira: true }, false)); // cổng tắt
    expect(c.starts).toBe(0);
    await sup.apply(cfg({ jira: true }));
    expect(c.starts).toBe(1);
    expect(view(sup, "jira").status).toBe("running");
    await sup.apply(cfg({ jira: true }, false));
    expect(c.stops).toBe(1);
    expect(view(sup, "jira").status).toBe("off");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("apply lặp lại không khởi động lại connector đang chạy", async () => {
    const c = fake("obs");
    const { sup } = mk([c]);
    await sup.apply(cfg({ obs: true }));
    await sup.apply(cfg({ obs: true }));
    expect(c.starts).toBe(1);
  });
  it("deps: push đi qua dịch vụ với source builtin:<id>; log che token; stop → push bị từ chối + gỡ activity", async () => {
    const c = fake("ha", (d) => { d.push(act({ id: "e1" })); d.log("token ail_" + "Z".repeat(43) + " Bearer abcdefgh12345"); });
    const { sup, service, logs } = mk([c]);
    await sup.apply(cfg({ ha: true }));
    expect(service.store.get("builtin:ha", "e1")).toBeDefined();
    expect(logs.join("\n")).not.toContain("ZZZZ");
    expect(logs.join("\n")).not.toContain("abcdefgh12345");
    const deps = c.deps!;
    expect(typeof deps.WebSocket).toBe("function");
    expect(deps.secrets.available()).toBe(true);
    await sup.apply(cfg({}));
    expect(service.store.size()).toBe(0);
    const r = deps.push(act({ id: "late" }));
    expect(r.ok === false && r.error.code).toBe("disabled");
    expect(service.store.size()).toBe(0);
  });
  it("ném lỗi trong start → khởi động lại ≤ 3 lần với lùi dần → tắt + lý do", async () => {
    const c = fake("jira", () => { throw new Error("hỏng token ail_" + "Q".repeat(43)); });
    const other = fake("linear");
    const { sup } = mk([c, other]);
    await sup.apply(cfg({ jira: true, linear: true }));
    expect(view(sup, "jira").status).toBe("retrying");
    expect(view(sup, "linear").status).toBe("running"); // không bị kéo theo
    await vi.advanceTimersByTimeAsync(100);
    expect(c.starts).toBe(2);
    await vi.advanceTimersByTimeAsync(200);
    expect(c.starts).toBe(3);
    await vi.advanceTimersByTimeAsync(400);
    expect(c.starts).toBe(4); // 1 lần đầu + 3 lần khởi động lại
    const v = view(sup, "jira");
    expect(v.status).toBe("stopped");
    expect(v.restarts).toBe(3);
    expect(v.reason).toContain("hỏng token");
    expect(v.reason).not.toContain("QQQQ");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(c.starts).toBe(4); // không thử thêm
    expect(vi.getTimerCount()).toBe(0);
    expect(c.stops).toBeGreaterThanOrEqual(4);
    await sup.apply(cfg({ jira: true, linear: true })); // apply lại không làm sống lại
    expect(c.starts).toBe(4);
    await sup.apply(cfg({ linear: true })); // người dùng tắt rồi bật lại → thử lại
    expect(view(sup, "jira").status).toBe("off");
    await sup.apply(cfg({ jira: true, linear: true }));
    expect(c.starts).toBe(5);
  });
  it("deps.fail (bất đồng bộ, sau khi đã chạy) → stop, gỡ activity, khởi động lại; start reject cũng tính", async () => {
    let n = 0;
    const c = fake("obs", async (d) => { n++; d.push(act({ id: "o" })); if (n === 1) setTimeout(() => d.fail("sai mật khẩu"), 10); });
    const { sup, service } = mk([c]);
    await sup.apply(cfg({ obs: true }));
    expect(service.store.size()).toBe(1);
    await vi.advanceTimersByTimeAsync(10);
    expect(c.stops).toBe(1);
    expect(view(sup, "obs")).toMatchObject({ status: "retrying", restarts: 1, reason: "sai mật khẩu" });
    expect(service.store.size()).toBe(0); // activity gỡ khi lỗi
    await vi.advanceTimersByTimeAsync(100);
    expect(view(sup, "obs").status).toBe("running");
    expect(view(sup, "obs").reason).toBeUndefined();
    expect(service.store.size()).toBe(1);
    const rej = fake("linear", async () => { throw new Error("reject"); });
    const m = mk([rej]);
    await m.sup.apply(cfg({ linear: true }));
    expect(view(m.sup, "linear").status).toBe("retrying");
  });
  it("fail trùng lặp/muộn của phiên cũ bị bỏ qua", async () => {
    const c = fake("ci");
    const { sup } = mk([c]);
    await sup.apply(cfg({ ci: true }));
    const old = c.deps!;
    old.fail("lần 1");
    old.fail("lần 1 lặp");
    await vi.advanceTimersByTimeAsync(0);
    expect(view(sup, "ci").restarts).toBe(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(c.starts).toBe(2);
    old.fail("phiên cũ báo muộn");
    await vi.advanceTimersByTimeAsync(0);
    expect(view(sup, "ci").status).toBe("running");
  });
  it("stop() ném lỗi hoặc treo không làm sập supervisor", async () => {
    const c = fake("downloads");
    c.stop = () => { c.stops++; throw new Error("stop nổ"); };
    const hang = fake("linear");
    hang.stop = () => new Promise<void>(() => {});
    const { sup } = mk([c, hang]);
    await sup.apply(cfg({ downloads: true, linear: true }));
    await sup.apply(cfg({ linear: true }));
    expect(view(sup, "downloads").status).toBe("off");
    const p = sup.stopAll();
    await vi.advanceTimersByTimeAsync(6000);
    await p;
    expect(view(sup, "linear").status).toBe("off");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("stopAll dừng sạch và không còn timer; đang retrying thì hủy timer", async () => {
    const c = fake("jira", () => { throw new Error("x"); });
    const { sup } = mk([c]);
    await sup.apply(cfg({ jira: true }));
    expect(vi.getTimerCount()).toBe(1);
    await sup.stopAll();
    expect(vi.getTimerCount()).toBe(0);
    expect(view(sup, "jira").status).toBe("off");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(c.starts).toBe(1);
  });
  it("webhook: chỉ connector đang chạy; không lộ thuộc tính prototype", async () => {
    const handler = () => ({ ok: true as const, value: null });
    const c: Fake = { ...fake("ci"), webhooks: { github: handler } };
    const { sup } = mk([c]);
    expect(sup.findWebhook("github")).toBeUndefined();
    await sup.apply(cfg({ ci: true }));
    expect(sup.findWebhook("github")?.connector).toBe("ci");
    expect(sup.findWebhook("gitlab")).toBeUndefined();
    expect(sup.findWebhook("toString")).toBeUndefined();
    expect(sup.findWebhook("__proto__")).toBeUndefined();
  });
  it("views luôn đủ 6 connector (kể cả chưa đăng ký) và connector id lạ bị bỏ", () => {
    const { sup } = mk([fake("ci"), { ...fake("ci"), id: "evil" as never }]);
    expect(sup.views().map((v) => v.id)).toEqual(["ci", "downloads", "obs", "ha", "jira", "linear"]);
  });
  it("retry() cho connector đã stopped", async () => {
    let ok = false;
    const c = fake("jira", () => { if (!ok) throw new Error("x"); });
    const { sup } = mk([c]);
    await sup.apply(cfg({ jira: true }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(view(sup, "jira").status).toBe("stopped");
    ok = true;
    await sup.retry("jira");
    expect(view(sup, "jira")).toMatchObject({ status: "running", restarts: 0 });
  });
});

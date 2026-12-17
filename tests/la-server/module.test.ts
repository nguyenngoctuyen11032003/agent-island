import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_LA_SETTINGS, type LaActivityView, type LaConnector, type LaSettings } from "../../src/core/m9-types";
import { ModuleHost } from "../../src/main/modules/host";
import { createLaRuntime, type LaRuntime } from "../../src/main/la/runtime";
import { DEFAULTS, type Settings } from "../../src/main/settings";
import { loadFeatures } from "../../src/main/settings-fragments";
import { act, request, post, sleep } from "./helpers";

const dirs: string[] = [];
let rt: LaRuntime | undefined;
afterEach(async () => { await rt?.dispose(); rt = undefined; for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

const la = (over: Partial<LaSettings> = {}): LaSettings => ({ ...structuredClone(DEFAULT_LA_SETTINGS), port: 0, ...over });
const settingsOf = (cfg: LaSettings): Settings => ({ ...structuredClone(DEFAULTS), features: { ...loadFeatures(undefined), la: cfg } });

function setup(cfg: LaSettings, connectors: LaConnector[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "la-mod-")); dirs.push(dir);
  const logs: string[] = [];
  rt = createLaRuntime({ pluginsFile: join(dir, "p.json"), secretsFile: join(dir, "s.json"), connectors, log: (m) => logs.push(m) });
  let settings = settingsOf(cfg);
  const host = new ModuleHost(() => settings);
  host.register(rt.module);
  return { host, rt, logs, set: (c: LaSettings) => { settings = settingsOf(c); return rt!.reconfigure(c); } };
}
const keyOf = (src: string, id: string): string => `liveactivity|la:${src}:${id}`;

describe("module liveactivity", () => {
  it("cổng tắt → không nghe, không timer, không connector", async () => {
    let started = 0;
    const c: LaConnector = { id: "obs", start: () => { started++; }, stop: () => {} };
    const { host, rt } = setup(la({ enabled: false, integrations: { ...DEFAULT_LA_SETTINGS.integrations, obs: { ...DEFAULT_LA_SETTINGS.integrations.obs, enabled: true } } }), [c]);
    await host.startModule("liveactivity");
    expect(rt.module.server()).toBeUndefined();
    expect(rt.status()).toMatchObject({ enabled: false, listening: false });
    expect(started).toBe(0);
    expect(rt.service.timerArmed()).toBe(false);
    expect(host.status().liveactivity?.status).toBe("running");
  });

  it("bật → nghe 127.0.0.1; push → host có activity đúng khóa/ưu tiên; xóa → host gỡ; tắt → đóng", async () => {
    const { host, rt, set } = setup(la({ enabled: true }));
    await host.startModule("liveactivity");
    const st = rt.status();
    expect(st.listening).toBe(true);
    const port = st.port!;
    const c = rt.registry.create({ name: "demo", permissions: ["liveActivity.write", "priority.high"] });
    if (!c.ok) throw new Error("x");
    const res = await post(port, c.value.token, act({ id: "b1", priority: "high", progress: 0.25, title: "Build" }));
    expect(res.status).toBe(200);
    const a = host.allActivities().find((x) => x.key === "la:demo:b1")!;
    expect(a).toBeDefined();
    expect(a.moduleId).toBe("liveactivity");
    expect(a.priority).toBe(3);
    expect(a.persistent).toBe(false);
    expect(a.class).toBe("normal");
    expect(a.summary).toMatchObject({ text: "Build", progress: 0.25, tone: "run" });
    expect(a.expiresAt).toBeGreaterThan(Date.now());
    const data = host.dataOf("liveactivity") as { activities: LaActivityView[] };
    expect(data.activities.map((x) => x.id)).toEqual(["b1"]);
    expect(data.activities[0]?.sourceName).toBe("demo");
    // cập nhật: giữ createdAt, đổi nội dung
    await sleep(1100);
    await post(port, c.value.token, act({ id: "b1", progress: 0.75, title: "Build 2" }));
    const a2 = host.allActivities().find((x) => x.key === "la:demo:b1")!;
    expect(a2.summary.text).toBe("Build 2");
    expect(a2.createdAt).toBe(a.createdAt);
    expect(host.allActivities().filter((x) => x.moduleId === "liveactivity")).toHaveLength(1);
    // xóa
    await request(port, { method: "DELETE", path: "/v1/activities/b1", token: c.value.token });
    expect(host.allActivities().filter((x) => x.moduleId === "liveactivity")).toHaveLength(0);
    expect((host.dataOf("liveactivity") as { activities: unknown[] }).activities).toEqual([]);
    // tắt qua cài đặt → đóng cổng
    await set(la({ enabled: false }));
    await expect(request(port, { path: "/v1/health" })).rejects.toBeDefined();
    expect(rt.status().listening).toBe(false);
    // bật lại
    await set(la({ enabled: true }));
    expect(rt.status().listening).toBe(true);
    expect((await request(rt.status().port!, { path: "/v1/health" })).status).toBe(200);
    await host.stopModule("liveactivity");
    expect(rt.status().listening).toBe(false);
  });

  it("thu hồi token → host gỡ activity ngay; tắt cổng xóa mọi activity", async () => {
    const { host, rt, set } = setup(la({ enabled: true }));
    await host.startModule("liveactivity");
    const c = rt.registry.create({ name: "demo", permissions: ["liveActivity.write"] });
    if (!c.ok) throw new Error("x");
    await post(rt.status().port!, c.value.token, act());
    expect(host.allActivities().some((x) => x.moduleId === "liveactivity")).toBe(true);
    rt.registry.revoke("demo");
    expect(host.allActivities().some((x) => x.moduleId === "liveactivity")).toBe(false);
    rt.registry.create({ name: "demo2", permissions: ["liveActivity.write"] });
    rt.service.push("demo2", act());
    expect(host.allActivities().some((x) => x.moduleId === "liveactivity")).toBe(true);
    await set(la({ enabled: false }));
    expect(host.allActivities().some((x) => x.moduleId === "liveactivity")).toBe(false);
    expect(rt.service.store.size()).toBe(0);
  });

  it("activity private vẫn được emit và đánh dấu privacy trong data", async () => {
    const { host, rt } = setup(la({ enabled: true }));
    await host.startModule("liveactivity");
    const c = rt.registry.create({ name: "demo", permissions: ["liveActivity.write"] });
    if (!c.ok) throw new Error("x");
    await post(rt.status().port!, c.value.token, act({ privacy: "private", title: "Bí mật" }));
    const a = host.allActivities().find((x) => x.moduleId === "liveactivity")!;
    expect((a.data as { privacy: string }).privacy).toBe("private");
  });

  it("đổi cổng → mở lại; cổng bận → báo lỗi, không sập", async () => {
    const { host, rt, set } = setup(la({ enabled: true }));
    await host.startModule("liveactivity");
    const first = rt.status().port!;
    const blocker = net.createServer();
    await new Promise<void>((res) => blocker.listen(0, "127.0.0.1", () => res()));
    const busy = (blocker.address() as net.AddressInfo).port;
    await set(la({ enabled: true, port: busy }));
    expect(rt.status().listening).toBe(false);
    expect(rt.status().error).toBeDefined();
    await expect(request(first, { path: "/v1/health" })).rejects.toBeDefined();
    await new Promise<void>((res) => blocker.close(() => res()));
    await set(la({ enabled: true, port: 0 }));
    expect(rt.status().listening).toBe(true);
    expect(rt.status().error).toBeUndefined();
  });

  it("connector chỉ chạy khi cổng bật VÀ connector bật; bật/tắt nhanh liên tiếp không để lại cổng mồ côi", async () => {
    let starts = 0, stops = 0;
    const c: LaConnector = { id: "linear", start: () => { starts++; }, stop: () => { stops++; } };
    const on = la({ enabled: true, integrations: { ...DEFAULT_LA_SETTINGS.integrations, linear: { ...DEFAULT_LA_SETTINGS.integrations.linear, enabled: true } } });
    const { host, rt, set } = setup(la({ enabled: true }), [c]);
    await host.startModule("liveactivity");
    expect(starts).toBe(0);
    await set(on);
    expect(starts).toBe(1);
    expect(rt.supervisor.views().find((v) => v.id === "linear")?.status).toBe("running");
    const ps: Promise<void>[] = [];
    for (let i = 0; i < 6; i++) ps.push(set(i % 2 === 0 ? la({ enabled: false }) : on));
    await Promise.all(ps);
    expect(rt.status().listening).toBe(true); // trạng thái cuối = bật
    await set(la({ enabled: false }));
    expect(rt.status().listening).toBe(false);
    expect(stops).toBeGreaterThanOrEqual(1);
    expect(rt.supervisor.views().every((v) => v.status === "off")).toBe(true);
    await host.stopModule("liveactivity");
  });

  it("stop() sạch: đóng cổng, dừng connector, không còn timer của dịch vụ", async () => {
    const { host, rt } = setup(la({ enabled: true }));
    await host.startModule("liveactivity");
    const c = rt.registry.create({ name: "demo", permissions: ["liveActivity.write"] });
    if (!c.ok) throw new Error("x");
    await post(rt.status().port!, c.value.token, act());
    expect(rt.service.timerArmed()).toBe(true);
    await host.stopModule("liveactivity");
    expect(rt.service.timerArmed()).toBe(false);
    expect(rt.module.server()).toBeUndefined();
  });
});

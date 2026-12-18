// Cache lịch (calendar-accounts-cache.json): ghi nguyên tử qua safe-fs, mất điện giữa chừng vẫn còn cache cũ nguyên vẹn; KHÔNG .bak/.corrupt.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createAccountEngine, type EngineDeps } from "../../src/main/calendar/engine";
import { googleHandler, newGWorld } from "../calendar-providers/fixtures";
import { fakeBox, nosleep, rawRequest, startServer, T0, tmpDir, type FakeServer } from "../calendar-providers/helpers";
import { crashAt } from "./crash-fs";

function rig(s: FakeServer, dir: string, box = fakeBox(), deps: Partial<EngineDeps> = {}) {
  const clock = { t: T0 };
  const eng = createAccountEngine({
    dataDir: dir, box, now: () => clock.t, sleep: nosleep, random: () => 0.5,
    clients: () => ({ googleClientId: "gid.test", googleClientSecret: "gsecret-test", msClientId: "msid.test" }),
    openExternal: (url) => { const q = new URL(url).searchParams; setTimeout(() => void rawRequest(`${q.get("redirect_uri")}?code=CODE&state=${q.get("state")}`).catch(() => {}), 5); },
    endpoints: { googleAuthOrigin: s.origin, googleTokenOrigin: s.origin, google: { calendarBase: s.origin + "/calendar/v3", tasksBase: s.origin + "/tasks/v1" }, msOrigin: s.origin, graph: { base: s.origin + "/v1.0" } },
    allowLoopbackForTests: true, ...deps,
  });
  return { eng, clock, box };
}
const CACHE = "calendar-accounts-cache.json";

describe("cache lịch + safe-fs", () => {
  it("ghi cache chết giữa chừng (mọi điểm): lần mở sau vẫn đọc được cache cũ (offline-cache), không .bak/.corrupt", async () => {
    // ghi tmp (1), đổi tên (2): không có .bak nên chỉ hai thao tác ghi
    for (const k of [1, 2]) {
      for (const tear of [false, true]) {
        const s = await startServer(googleHandler(newGWorld()));
        const dir = tmpDir();
        const r = rig(s, dir);
        const c = await r.eng.connect("google", {});
        if (!c.ok) throw new Error(c.error);
        await r.eng.syncAccount(c.accountId); // cache hợp lệ đầu tiên (fs thật)
        const before = readFileSync(join(dir, CACHE), "utf8");
        // khởi động lại với fs chết ở thao tác k, đồng bộ lại (ghi cache mới) rồi "mất điện"
        const crash = crashAt(k, tear);
        const r2 = rig(s, dir, r.box, { fs: crash.ops });
        r2.clock.t += 60_000;
        await r2.eng.syncAccount(c.accountId, { force: true });
        expect(crash.crashed(), `k=${k}`).toBe(true);
        const after = readFileSync(join(dir, CACHE), "utf8");
        expect(() => JSON.parse(after), `k=${k} tear=${tear}: cache phải còn là JSON hợp lệ`).not.toThrow();
        if (after !== before) expect(JSON.parse(after).accounts).toBeTruthy();
        // mất mạng + khởi động lại sau khi chết: dùng cache còn lại
        await s.close();
        const r3 = rig(s, dir, r.box);
        const out = await r3.eng.syncAccount(c.accountId, { force: true });
        expect(out.summary.status, `k=${k} tear=${tear}`).toBe("offline-cache");
        expect(Object.values(out.calendars)[0]!.items.length).toBeGreaterThan(0);
        expect(readdirSync(dir).filter((f) => f.startsWith(CACHE) && f !== CACHE && !f.endsWith(".tmp"))).toEqual([]);
      }
    }
  });
  it("cache cụt/hỏng: không ném, không tạo .corrupt/.bak, đồng bộ lại dựng cache mới", async () => {
    const s = await startServer(googleHandler(newGWorld()));
    const dir = tmpDir();
    const r = rig(s, dir);
    const c = await r.eng.connect("google", {});
    if (!c.ok) throw new Error(c.error);
    await r.eng.syncAccount(c.accountId);
    const f = join(dir, CACHE);
    const full = readFileSync(f, "utf8");
    writeFileSync(f, full.slice(0, 20));
    const r2 = rig(s, dir, r.box);
    r2.clock.t += 60_000;
    const out = await r2.eng.syncAccount(c.accountId, { force: true });
    expect(["ok", "offline-cache"]).toContain(out.summary.status);
    expect(existsSync(`${f}.bak`)).toBe(false);
    expect(existsSync(`${f}.corrupt`)).toBe(false);
    expect(() => JSON.parse(readFileSync(f, "utf8"))).not.toThrow();
  });
});

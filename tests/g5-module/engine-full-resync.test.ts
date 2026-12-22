import { afterEach, describe, expect, it } from "vitest";
import { createAccountEngine } from "../../src/main/calendar/engine";
import { gEvent, googleHandler, newGWorld } from "../calendar-providers/fixtures";
import { fakeBox, nosleep, rawRequest, startServer, T0, tmpDir, type FakeServer } from "../calendar-providers/helpers";

// E-C2: đồng bộ delta (syncToken/deltaLink) đóng băng cửa sổ −7/+14 ngày. Phải full resync định kỳ để cửa sổ trượt theo thời gian.
const HOUR = 3_600_000;
const servers: FakeServer[] = [];
afterEach(async () => { while (servers.length) await servers.pop()!.close(); });

async function rig() {
  const w = newGWorld();
  const s = await startServer(googleHandler(w));
  servers.push(s);
  const clock = { t: T0 };
  const eng = createAccountEngine({
    dataDir: tmpDir(), box: fakeBox(), now: () => clock.t, sleep: nosleep, random: () => 0.5, log: () => {},
    clients: () => ({ googleClientId: "gid.test", googleClientSecret: "gsecret-test", msClientId: "msid.test" }),
    openExternal: (url) => { const q = new URL(url).searchParams; setTimeout(() => void rawRequest(`${q.get("redirect_uri")}?code=CODE&state=${q.get("state")}`).catch(() => {}), 5); },
    endpoints: { googleAuthOrigin: s.origin, googleTokenOrigin: s.origin, google: { calendarBase: s.origin + "/calendar/v3", tasksBase: s.origin + "/tasks/v1" }, msOrigin: s.origin, graph: { base: s.origin + "/v1.0" } },
    allowLoopbackForTests: true,
  });
  const c = await eng.connect("google", {});
  if (!c.ok) throw new Error("connect failed");
  const eventsReqs = () => s.seen.filter((x) => x.path.endsWith("/events"));
  return { w, s, eng, clock, id: c.accountId, eventsReqs };
}

describe("E-C2: full resync định kỳ cho đồng bộ delta", () => {
  it("trong 24 giờ dùng syncToken; sau 24 giờ lấy lại toàn bộ với cửa sổ mới (timeMin dịch theo)", async () => {
    const r = await rig();
    await r.eng.syncAccount(r.id);
    r.clock.t += 2 * HOUR; await r.eng.syncAccount(r.id, { force: true });
    expect(r.eventsReqs().at(-1)!.query.get("syncToken")).toBe("S1"); // còn mới: dùng delta
    r.clock.t += 24 * HOUR; await r.eng.syncAccount(r.id, { force: true });
    const last = r.eventsReqs().at(-1)!.query;
    expect(last.has("syncToken")).toBe(false); // quá 24 giờ: full
    expect(last.get("timeMin")).toBe(new Date(r.clock.t - 7 * 86_400_000).toISOString());
  });

  it("full resync thay thế cache: sự kiện bị xóa lặng lẽ phía máy chủ không còn nằm lại", async () => {
    const r = await rig();
    await r.eng.syncAccount(r.id);
    r.w.events["me@example.test"] = [gEvent("a", "Chỉ còn A")];
    r.clock.t += 30 * HOUR;
    const out = await r.eng.syncAccount(r.id, { force: true });
    expect(Object.values(out.calendars)[0]!.items.map((i) => i.title)).toEqual(["Chỉ còn A"]);
  });

  it("sau full resync lần kế vẫn quay lại delta", async () => {
    const r = await rig();
    await r.eng.syncAccount(r.id);
    r.clock.t += 30 * HOUR; await r.eng.syncAccount(r.id, { force: true });
    r.clock.t += HOUR; await r.eng.syncAccount(r.id, { force: true });
    expect(r.eventsReqs().at(-1)!.query.get("syncToken")).toBe("S1");
  });
});

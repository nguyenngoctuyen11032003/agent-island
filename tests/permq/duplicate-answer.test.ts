import { afterEach, describe, expect, it } from "vitest";
import { PhoneLink } from "../../src/main/phone";
import { behavior, Rig, sleep, until } from "./helpers";

/**
 * Prompt 10.1 "Trả lời trùng" + 10.7, đầu-cuối: hook thật + server thật + broker thật + trang điện thoại thật (HTTP).
 * Người dùng có thể trả lời ở terminal, island hoặc điện thoại; chỉ một nơi thắng, nơi khác thấy "đã trả lời/hết hạn", không ai ghi muộn.
 */
let rig: Rig;
let link: PhoneLink | null = null;
afterEach(async () => { link?.stop(); link = null; await rig.close(); });

async function setup(opts: ConstructorParameters<typeof Rig>[0] = {}) {
  rig = new Rig(opts);
  const decided: Array<[number, string, string]> = [];
  const closed: Array<[number, string]> = [];
  rig.broker.onDecided = (v, result, _o, by) => decided.push([v.id, result, by]);
  rig.broker.onClosed = (v, reason) => closed.push([v.id, reason]);
  await rig.boot();
  link = new PhoneLink(rig.broker, () => true, () => "127.0.0.1");
  const { url } = await link.start();
  const post = (route: string, body: unknown) => fetch(url + route, { method: "POST", body: JSON.stringify(body) });
  const list = async () => (await (await fetch(url + "/list")).json()) as Array<{ id: number; ttl?: number; pc: boolean }>;
  return { decided, closed, post, list, url };
}

describe("người dùng trả lời ở terminal trước", () => {
  it("hook bị hủy: thẻ island và điện thoại cùng biến mất; island/điện thoại quyết muộn đều thất bại và KHÔNG ghi", async () => {
    const { decided, closed, post, list } = await setup();
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    const id = rig.broker.list()[0]!.id;
    expect((await list()).map((x) => x.id)).toEqual([id]); // điện thoại đang thấy thẻ
    h.proc.kill(); // terminal trả lời => Claude Code hủy hook
    await h.done;
    await until(() => rig.broker.list().length === 0);
    expect(await list()).toEqual([]);
    expect(rig.broker.decide(id, "allow")).toBe(false);
    expect((await post("/decide", { id, decision: "allow" })).status).toBe(409);
    expect((await post("/decide", { id, decision: "deny" })).status).toBe(409);
    expect(decided).toEqual([]);
    expect(closed).toEqual([[id, "closed"]]);
  }, 30_000);

  it("điện thoại bấm đúng lúc hook vừa chết nhưng island chưa kịp nhận 'close': 409 và không có quyết định nào được ghi", async () => {
    const { decided, closed, post } = await setup();
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    const id = rig.broker.list()[0]!.id;
    h.proc.kill();
    await h.done;
    const r = await post("/decide", { id, decision: "allow" });
    expect(r.status).toBe(409);
    expect(decided).toEqual([]);
    await until(() => closed.length === 1);
    expect(closed).toHaveLength(1);
  }, 30_000);
});

describe("island và điện thoại cùng trả lời", () => {
  it("đồng thời: đúng MỘT bên thắng, hook in đúng một quyết định, bên kia thất bại, nhật ký có một dòng", async () => {
    const { decided, post } = await setup();
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    const id = rig.broker.list()[0]!.id;
    const [phoneRes, islandOk] = await Promise.all([post("/decide", { id, decision: "deny" }), Promise.resolve(rig.broker.decide(id, "allow"))]);
    const phoneOk = phoneRes.status === 200;
    expect([phoneOk, islandOk].filter(Boolean)).toHaveLength(1);
    expect(phoneRes.status).toBe(phoneOk ? 200 : 409);
    const out = (await h.done).out;
    expect(behavior(out)).toBe(phoneOk ? "deny" : "allow");
    expect(decided).toHaveLength(1);
    expect(decided[0]![2]).toBe(phoneOk ? "phone" : "island");
  }, 30_000);

  it("điện thoại bấm đúp: lần hai 409; hook chỉ nhận một quyết định", async () => {
    const { decided, post } = await setup();
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    const id = rig.broker.list()[0]!.id;
    const rs = await Promise.all([post("/decide", { id, decision: "allow" }), post("/decide", { id, decision: "allow" })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(behavior((await h.done).out)).toBe("allow");
    expect(decided).toEqual([[id, "allow", "phone"]]);
  }, 30_000);
});

describe("lệnh nguy hiểm từ điện thoại, đầu-cuối", () => {
  it("một chạm không đủ; hai bước (nonce) thì hook nhận allow, nhật ký ghi by=phone; phát lại nonce bị từ chối", async () => {
    const { decided, post, list } = await setup();
    const h = rig.hook("rm -rf build");
    await until(() => rig.broker.list().length === 1);
    const view = rig.broker.list()[0]!;
    expect(view.danger).toBe(true);
    expect((await list())[0]).toMatchObject({ id: view.id, danger: true, pc: false });
    expect((await post("/decide", { id: view.id, decision: "allow" })).status).toBe(403);
    expect(rig.broker.list()).toHaveLength(1);
    const { nonce } = await (await post("/confirm", { id: view.id })).json();
    expect((await post("/decide", { id: view.id, decision: "allow", nonce })).status).toBe(200);
    expect(behavior((await h.done).out)).toBe("allow");
    expect(decided).toEqual([[view.id, "allow", "phone"]]);
    expect((await post("/decide", { id: view.id, decision: "allow", nonce })).status).toBe(409); // đã trả lời
  }, 30_000);
});

describe("hết hạn thì điện thoại không còn thấy", () => {
  it("quá expiresAt: /list rỗng và /decide 409 ngay, dù hook chưa đóng; island chưa quyết gì", async () => {
    const { decided, post, list } = await setup({ holdMs: 400 });
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    const id = rig.broker.list()[0]!.id;
    expect((await list())[0]!.ttl).toBeGreaterThan(0);
    await sleep(500);
    expect(await list()).toEqual([]);
    expect((await post("/decide", { id, decision: "allow" })).status).toBe(409);
    expect(decided).toEqual([]);
    h.proc.kill();
    await h.done;
  }, 30_000);
});

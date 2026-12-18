import { afterEach, describe, expect, it } from "vitest";
import { behavior, Rig, until } from "./helpers";

/**
 * Prompt 10.1 "Trả lời trùng", đầu-cuối ở tầng broker: hook thật + server thật + broker thật.
 * Người dùng có thể trả lời ở terminal, island hoặc điện thoại (`decide(..., { by: "phone" })`, đúng đường mà máy chủ ghép đôi HTTPS
 * `src/main/phone/server.ts` gọi); chỉ một nơi thắng, nơi khác thất bại, không ai ghi muộn.
 * (Phần HTTP của điện thoại cũ đã xóa cùng PhoneLink; HTTPS hiện hành được kiểm ở tests/pair-net/**.)
 */
let rig: Rig;
afterEach(async () => { await rig.close(); });

async function setup(opts: ConstructorParameters<typeof Rig>[0] = {}) {
  rig = new Rig(opts);
  const decided: Array<[number, string, string]> = [];
  const closed: Array<[number, string]> = [];
  rig.broker.onDecided = (v, result, _o, by) => decided.push([v.id, result, by]);
  rig.broker.onClosed = (v, reason) => closed.push([v.id, reason]);
  await rig.boot();
  return { decided, closed };
}

describe("người dùng trả lời ở terminal trước", () => {
  it("hook bị hủy: thẻ biến mất; island/điện thoại quyết muộn đều thất bại và KHÔNG ghi", async () => {
    const { decided, closed } = await setup();
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    const id = rig.broker.list()[0]!.id;
    h.proc.kill(); // terminal trả lời => Claude Code hủy hook
    await h.done;
    await until(() => rig.broker.list().length === 0);
    expect(rig.broker.decide(id, "allow")).toBe(false);
    expect(rig.broker.decide(id, "allow", { by: "phone" })).toBe(false);
    expect(rig.broker.decide(id, "deny", { by: "phone" })).toBe(false);
    expect(decided).toEqual([]);
    expect(closed).toEqual([[id, "closed"]]);
  }, 30_000);
});

describe("island và điện thoại cùng trả lời", () => {
  it("đồng thời: đúng MỘT bên thắng, hook in đúng một quyết định, nhật ký có một dòng", async () => {
    const { decided } = await setup();
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    const id = rig.broker.list()[0]!.id;
    const [phoneOk, islandOk] = await Promise.all([
      Promise.resolve(rig.broker.decide(id, "deny", { by: "phone" })),
      Promise.resolve(rig.broker.decide(id, "allow")),
    ]);
    expect([phoneOk, islandOk].filter(Boolean)).toHaveLength(1);
    expect(behavior((await h.done).out)).toBe(phoneOk ? "deny" : "allow");
    expect(decided).toHaveLength(1);
    expect(decided[0]![2]).toBe(phoneOk ? "phone" : "island");
  }, 30_000);

  it("điện thoại trả lời hai lần: lần hai thất bại; hook chỉ nhận một quyết định", async () => {
    const { decided } = await setup();
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    const id = rig.broker.list()[0]!.id;
    const rs = [rig.broker.decide(id, "allow", { by: "phone" }), rig.broker.decide(id, "allow", { by: "phone" })];
    expect(rs.sort()).toEqual([false, true]);
    expect(behavior((await h.done).out)).toBe("allow");
    expect(decided).toEqual([[id, "allow", "phone"]]);
  }, 30_000);
});

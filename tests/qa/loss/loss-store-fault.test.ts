// "Mất tin = 0" khi KHO tạm thời không ghi được (đĩa đầy, SQLITE_BUSY do sao lưu, antivirus giữ tệp…): tin nguồn đã giao
// không được rơi mất âm thầm. Toast còn trong Action Center → dịch vụ tự kéo lại (catch-up) ở nhịp tick; hook của agent
// và nhắc lịch KHÔNG có nơi để đọc lại nên nguồn phải tự giữ rồi gửi lại. Source Health phải phản ánh việc "không ghi được".
import { afterEach, describe, expect, it } from "vitest";
import { MIN, makeRig, reminderAt, toastAt, type Rig } from "./svc-harness";

const rigs: Rig[] = [];
afterEach(() => { for (const r of rigs.splice(0)) r.close(); });
const rig = async (o: Parameters<typeof makeRig>[0] = {}) => { const r = await makeRig(o); rigs.push(r); return r; };
const breakStore = (r: Rig) => r.store.debugSetBeforeCommit(() => { throw new Error("SQLITE_FULL: database or disk is full"); });
const healStore = (r: Rig) => r.store.debugSetBeforeCommit(undefined);
const health = (r: Rig, id: string) => r.svc.health().find((v) => v.sourceId === id)!;

describe("mất tin = 0 — kho lỗi tạm thời rồi hồi phục", () => {
  it("toast đến lúc kho lỗi: không mất (nằm lại Action Center), nguồn báo degraded, nhịp tick kế tiếp kéo lại đủ, mỗi tin một lần", async () => {
    const r = await rig();
    r.hooks().access("Allowed");
    breakStore(r);
    for (let i = 1; i <= 10; i++) r.toast(toastAt(i, r.clock.now() + i));
    expect(r.store.exportAll(), "kho lỗi: chưa ghi được").toHaveLength(0);
    expect(health(r, "windows-toast").status, "nguồn phải báo không ghi được, không im lặng").not.toBe("ok");
    healStore(r);
    r.clock.advance(MIN); r.svc.tick();
    expect(r.store.exportAll(), "tự kéo lại sau khi kho hồi phục").toHaveLength(10);
    expect(r.store.verifyInvariants()).toEqual([]);
    r.clock.advance(MIN); r.svc.tick();
    expect(r.store.exportAll(), "tick sau không nhân đôi").toHaveLength(10);
    expect(health(r, "windows-toast").status).toBe("ok");
  });

  it("hook agent + nhắc lịch đến lúc kho lỗi: nguồn tự giữ và gửi lại sau khi kho hồi phục (không có nơi nào đọc lại)", async () => {
    const r = await rig();
    breakStore(r);
    for (let i = 0; i < 20; i++) r.agent.push({ type: "done", sessionId: `s${i}`, project: "p", at: r.clock.now() + i });
    r.agent.push({ type: "permission", sessionId: "perm", project: "p", agent: "claude", tool: "Bash", at: r.clock.now(), requestId: 7 });
    for (let i = 0; i < 3; i++) r.cal.push(reminderAt(i, r.clock.now(), r.clock.now() + 5 * MIN));
    expect(r.store.exportAll()).toHaveLength(0);
    await new Promise<void>((res) => setImmediate(res)); // emit là bất đồng bộ: nguồn nhận ack "transient" rồi tự giữ lại
    healStore(r);
    r.clock.advance(MIN); r.svc.tick();
    const recs = r.store.exportAll();
    expect(recs.filter((x) => x.logicalSource === "agent")).toHaveLength(21);
    expect(recs.filter((x) => x.logicalSource === "calendar")).toHaveLength(3);
    r.clock.advance(MIN); r.svc.tick(); r.clock.advance(MIN); r.svc.tick();
    expect(r.store.exportAll(), "không nhân đôi qua các lần thử lại").toHaveLength(24);
    expect(r.store.verifyInvariants()).toEqual([]);
  });

  it("kho lỗi kéo dài nhiều nhịp rồi mới hồi phục: vẫn đủ; mỗi nhịp lỗi không ném, không làm sập dịch vụ", async () => {
    const r = await rig();
    r.hooks().access("Allowed");
    breakStore(r);
    for (let i = 1; i <= 5; i++) r.toast(toastAt(i, r.clock.now() + i));
    r.agent.push({ type: "waiting", sessionId: "w1", project: "p", at: r.clock.now() });
    await new Promise<void>((res) => setImmediate(res));
    for (let m = 0; m < 5; m++) { r.clock.advance(MIN); expect(() => r.svc.tick()).not.toThrow(); await new Promise<void>((res) => setImmediate(res)); }
    expect(r.store.exportAll()).toHaveLength(0);
    healStore(r);
    r.clock.advance(MIN); r.svc.tick();
    expect(r.store.exportAll()).toHaveLength(6);
  });

  it("agent: 600 sự kiện dồn lại trước khi nguồn start (khởi động chậm): không rơi tin nào (trần cũ 200 làm mất 400)", async () => {
    const r = await rig({ noStart: true });
    for (let i = 0; i < 600; i++) r.agent.push({ type: "done", sessionId: `s${i}`, project: "p", at: r.clock.now() + i });
    await r.svc.start();
    expect(r.store.exportAll().filter((x) => x.logicalSource === "agent")).toHaveLength(600);
  });
});

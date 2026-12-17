import { afterEach, describe, expect, it } from "vitest";
import { startServer } from "../../src/main/server";
import { behavior, CODEX_HOOK, Rig, until } from "./helpers";

/**
 * Prompt 10.1: island không chạy / đang khởi động / vừa sập giữa chừng / cổng bị chiếm / hết giờ.
 * Quy tắc: mọi lỗi => hook thoát 0, KHÔNG in gì (terminal tự hỏi), không bao giờ allow/deny từ lỗi.
 * Đã có test ở tests/hardening/permission-hook-resilience.test.ts (cổng đóng, server đóng ngay, đóng sau 300 ms, reset giữa thân,
 * mã 401/403/429/500/503, treo + hạn ngắn, thân rác/sai sự kiện, hạn không kéo dài quá 590 s) và permission-concurrency.test.ts
 * (12 hook đồng thời, app thoát/sập với nhiều hook). File này bổ sung các ca còn thiếu, dùng server THẬT + broker THẬT.
 */
let rig: Rig;
afterEach(async () => { await rig.close(); });
const NONE = { code: 0, out: "", err: "" };

describe("island đang khởi động", () => {
  it("cổng chưa mở: hook thoát ngay (không thử lại, không kẹt); mở cổng xong thì hook mới được xử lý bình thường", async () => {
    rig = new Rig();
    rig.writeToken(); rig.writeConfig();
    const early = await rig.hook("npm test").done;
    expect(early).toMatchObject(NONE);
    expect(early.ms).toBeLessThan(5000);
    await rig.boot();
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    expect(rig.broker.decide(rig.broker.list()[0]!.id, "allow")).toBe(true);
    expect(behavior((await h.done).out)).toBe("allow");
  }, 30_000);

  it("chưa có file token (lần chạy đầu) → server từ chối 401 → hook thoát 0 không in gì, broker không nhận gì", async () => {
    rig = new Rig();
    rig.writeConfig();
    await rig.boot();
    rig.writeToken("sai-token");
    const r = await rig.hook("npm test").done;
    expect(r).toMatchObject(NONE);
    expect(rig.broker.list()).toHaveLength(0);
  }, 20_000);

  it("cổng mở nhưng app đang dựng (xử lý ném lỗi → 500): hook thoát 0 không in gì", async () => {
    rig = new Rig();
    rig.writeToken(); rig.writeConfig();
    rig.server = await startServer(rig.port, "q".repeat(48), { onEvent: () => {}, onStatus: () => {}, onPermission: () => { throw new Error("chưa sẵn sàng"); } });
    expect(await rig.hook("npm test").done).toMatchObject(NONE);
  }, 20_000);
});

describe("island sập giữa chừng khi hook đang chờ (server thật + broker thật)", () => {
  it("kết nối đứt: hook thoát 0 không in gì, thẻ biến mất, onClosed báo, quyết định muộn trả false và không ghi", async () => {
    rig = new Rig();
    const closed: string[] = [];
    rig.broker.onClosed = (v, reason) => closed.push(`${v.id}:${reason}`);
    const decided: string[] = [];
    rig.broker.onDecided = (v, result) => decided.push(`${v.id}:${result}`);
    await rig.boot();
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    const id = rig.broker.list()[0]!.id;
    rig.server!.closeAllConnections(); // "sập": socket bị cắt, broker vẫn còn sống trong bộ nhớ
    expect(await h.done).toMatchObject(NONE);
    await until(() => rig.broker.list().length === 0);
    expect(closed).toEqual([`${id}:closed`]);
    expect(rig.broker.decide(id, "allow")).toBe(false);
    expect(decided).toEqual([]);
  }, 20_000);

  it("sập rồi khởi động lại trên cùng cổng: hook mới hoạt động, hook cũ không bị 'sống lại'", async () => {
    rig = new Rig();
    await rig.boot();
    const old = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    rig.server!.closeAllConnections();
    await new Promise((r) => rig.server!.close(r));
    expect(await old.done).toMatchObject(NONE);
    await rig.boot();
    const fresh = rig.hook("npm run build");
    await until(() => rig.broker.list().length === 1);
    rig.broker.decide(rig.broker.list()[0]!.id, "deny");
    expect(behavior((await fresh.done).out)).toBe("deny");
  }, 30_000);
});

describe("cổng bị tiến trình lạ chiếm", () => {
  it("lạ trả byte rác không phải HTTP → hook thoát 0 không in gì", async () => {
    rig = new Rig();
    rig.writeToken(); rig.writeConfig();
    await rig.occupy((s) => { s.end("allow\r\n\r\n\x00\x01{\"behavior\":\"allow\"}"); });
    expect(await rig.hook("npm test").done).toMatchObject(NONE);
  }, 20_000);

  it("lạ nhận kết nối nhưng im lặng mãi: hook chờ đúng hạn rồi thoát 0 không in gì (hạn rút ngắn để thử)", async () => {
    rig = new Rig();
    rig.writeToken(); rig.writeConfig();
    await rig.occupy(() => { /* treo */ });
    const r = await rig.hook("npm test", { env: { AGENT_ISLAND_DECISION_TIMEOUT_MS: "500" } }).done;
    expect(r).toMatchObject(NONE);
    expect(r.ms).toBeGreaterThanOrEqual(450);
    expect(r.ms).toBeLessThan(8000);
  }, 20_000);

  it("lạ trả 200 kèm thân khổng lồ giống quyết định lẫn rác → không in gì", async () => {
    rig = new Rig();
    rig.writeToken(); rig.writeConfig();
    await rig.occupy((s) => { s.on("data", () => { s.write(`HTTP/1.1 200 OK\r\ncontent-type: application/json\r\nconnection: close\r\n\r\n{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}${"x".repeat(2_000_000)}`); s.end(); }); });
    expect(await rig.hook("npm test").done).toMatchObject(NONE);
  }, 20_000);

  it("island mở sau mà cổng đã bị chiếm: startServer báo lỗi EADDRINUSE (không im lặng)", async () => {
    rig = new Rig();
    await rig.occupy(() => {});
    await expect(startServer(rig.port, "q".repeat(48), { onEvent() {}, onStatus() {}, onPermission() {} })).rejects.toMatchObject({ code: "EADDRINUSE" });
  }, 20_000);

  it("Codex: cùng quy tắc với tiến trình lạ (rác / treo)", async () => {
    rig = new Rig();
    rig.writeToken(); rig.writeConfig();
    await rig.occupy((s) => { s.end("garbage"); });
    expect(await rig.hook("npm test", { file: CODEX_HOOK, args: ["--source", "codex"] }).done).toMatchObject(NONE);
  }, 20_000);
});

describe("hết giờ => trả về terminal (không allow, không deny)", () => {
  it("hook hết hạn trước island: hook thoát 0 không in gì; broker báo onClosed, thẻ biến mất; quyết định muộn là false", async () => {
    rig = new Rig();
    const closed: string[] = [];
    rig.broker.onClosed = (v, r) => closed.push(`${v.id}:${r}`);
    await rig.boot();
    const h = rig.hook("npm test", { env: { AGENT_ISLAND_DECISION_TIMEOUT_MS: "600" } });
    await until(() => rig.broker.list().length === 1);
    const id = rig.broker.list()[0]!.id;
    expect(await h.done).toMatchObject(NONE);
    await until(() => rig.broker.list().length === 0);
    expect(closed).toEqual([`${id}:closed`]);
    expect(rig.broker.decide(id, "allow")).toBe(false);
  }, 20_000);

  it("island tự hết hạn trước (hook không đóng): trả '{}' => hook thoát 0 không in gì; onClosed 'expired'", async () => {
    rig = new Rig({ holdMs: 200 }); // + 5 s dự phòng của broker
    const closed: string[] = [];
    rig.broker.onClosed = (v, r) => closed.push(r);
    await rig.boot();
    const h = rig.hook("npm test");
    await until(() => rig.broker.list().length === 1);
    const r = await h.done;
    expect(r).toMatchObject(NONE);
    expect(r.ms).toBeGreaterThanOrEqual(4000);
    expect(closed).toEqual(["expired"]);
    expect(rig.broker.list()).toHaveLength(0);
  }, 20_000);
});

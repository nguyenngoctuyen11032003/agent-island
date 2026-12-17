import { afterEach, describe, expect, it } from "vitest";
import type { PermissionView } from "../../src/core/types";
import { PermissionBroker } from "../../src/main/permissions";
import { phoneAnswerable, PhoneLink, phoneView } from "../../src/main/phone";
import { EventEmitter } from "node:events";

const perm = (o: Partial<PermissionView> = {}): PermissionView => ({ id: 1, sessionId: "s", tool: "Bash", target: "npm test", detail: "npm test", danger: false, createdAt: 0, ...o });

describe("điện thoại: chỉ trả lời được thứ nhìn thấy đủ", () => {
  it("lệnh bị cắt (>400 ký tự, phần đuôi bị ẩn) KHÔNG được duyệt từ điện thoại", () => {
    expect(phoneAnswerable(perm({ truncated: true }))).toBe(false);
    expect(phoneView([perm({ truncated: true })])[0]!.pc).toBe(true);
  });

  it("broker thật: lệnh dài bị cắt được đánh dấu và điện thoại bắt buộc trả lời trên PC", () => {
    const b = new PermissionBroker();
    const res = Object.assign(new EventEmitter(), { writeHead() {}, end() {} });
    const q = b.add("s", { tool_name: "Bash", tool_input: { command: "echo " + "a".repeat(600) + " && echo tail" } }, res as never);
    expect(q.truncated).toBe(true);
    expect(phoneAnswerable(q)).toBe(false);
  });
});

describe("PhoneLink: các trường hợp biên", () => {
  let link: PhoneLink | null = null;
  afterEach(() => { link?.stop(); link = null; });

  class Broker {
    items: PermissionView[] = [perm()];
    decided: Array<[number, string]> = [];
    list() { return this.items; }
    decide(id: number, d: "allow" | "deny") { this.decided.push([id, d]); this.items = this.items.filter((p) => p.id !== id); return true; }
  }
  const post = (url: string, body: unknown) => fetch(url + "/decide", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });

  it("đã tắt 'duyệt từ island' giữa chừng: /decide không còn quyết định được gì", async () => {
    let enabled = true;
    const broker = new Broker();
    link = new PhoneLink(broker, () => enabled, () => "127.0.0.1");
    const { url } = await link.start();
    enabled = false;
    expect((await post(url, { id: 1, decision: "allow" })).status).toBe(409);
    expect(broker.decided).toEqual([]);
  });

  it("lệnh bị cắt: /decide trả 409 và không gọi broker", async () => {
    const broker = new Broker();
    broker.items = [perm({ truncated: true })];
    link = new PhoneLink(broker, () => true, () => "127.0.0.1");
    const { url } = await link.start();
    expect((await post(url, { id: 1, decision: "allow" })).status).toBe(409);
    expect(broker.decided).toEqual([]);
  });

  it("trả lời trùng (bấm đúp): lần hai 409, broker chỉ nhận một lần", async () => {
    const broker = new Broker();
    link = new PhoneLink(broker, () => true, () => "127.0.0.1");
    const { url } = await link.start();
    const rs = await Promise.all([post(url, { id: 1, decision: "allow" }), post(url, { id: 1, decision: "deny" })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(broker.decided).toHaveLength(1);
  });

  it("broker từ chối (decide=false, ví dụ island đã trả lời trước): 409", async () => {
    const broker = new Broker();
    broker.decide = () => false;
    link = new PhoneLink(broker, () => true, () => "127.0.0.1");
    const { url } = await link.start();
    expect((await post(url, { id: 1, decision: "allow" })).status).toBe(409);
  });

  it("đầu vào xấu: id chuỗi/âm/NaN, decision lạ, thân rỗng/mảng → không bao giờ gọi broker", async () => {
    const broker = new Broker();
    link = new PhoneLink(broker, () => true, () => "127.0.0.1");
    const { url } = await link.start();
    for (const b of [{ id: "1abc", decision: "allow" }, { id: -1, decision: "allow" }, { id: null, decision: "allow" }, { id: 1, decision: "terminal" }, { id: 1, decision: "ALLOW" }, { id: 1 }, "", "[]", "null", "42"]) {
      expect([400, 409], JSON.stringify(b)).toContain((await post(url, b)).status);
    }
    expect(broker.decided).toEqual([]);
  });

  it("gọi start() hai lần liên tiếp: chỉ còn một cổng mở, liên kết cũ vô hiệu", async () => {
    const broker = new Broker();
    link = new PhoneLink(broker, () => true, () => "127.0.0.1");
    const rs = await Promise.allSettled([link.start(), link.start()]);
    const ok = rs.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<PhoneLink["start"]>>> => r.status === "fulfilled");
    expect(ok).toHaveLength(1); // bản bị thay thế bị từ chối và đã đóng cổng của nó
    const alive = async (u: string) => { try { return (await fetch(u + "/list")).status === 200; } catch { return false; } };
    expect(await alive(ok[0]!.value.url)).toBe(true);
    link.stop();
    expect(await alive(ok[0]!.value.url)).toBe(false);
  });
});

import { afterEach, describe, expect, it } from "vitest";
import type { PermissionView } from "../src/core/types";
import { isLocalPeer, lanAddress, phoneAnswerable, PhoneLink, qrSvg } from "../src/main/phone";

const perm = (o: Partial<PermissionView> = {}): PermissionView => ({ id: 1, sessionId: "s", tool: "Bash", target: "npm test", detail: "npm test", danger: false, createdAt: 0, ...o });

class FakeBroker {
  items: PermissionView[] = [perm()];
  decided: Array<[number, string]> = [];
  list() { return this.items; }
  decide(id: number, d: "allow" | "deny") { this.decided.push([id, d]); this.items = this.items.filter((p) => p.id !== id); return true; }
}

describe("điều kiện trả lời từ điện thoại", () => {
  it("chỉ cho yêu cầu thường", () => {
    expect(phoneAnswerable(perm())).toBe(true);
    expect(phoneAnswerable(perm({ danger: true }))).toBe(false);
    expect(phoneAnswerable(perm({ tool: "ExitPlanMode" }))).toBe(false);
    expect(phoneAnswerable(perm({ tool: "AskUserQuestion", questions: [{ question: "q", multiSelect: false, options: [{ label: "a" }] }] }))).toBe(false);
  });
  it("chỉ nhận ngang hàng mạng nội bộ", () => {
    for (const a of ["192.168.1.5", "10.0.0.2", "172.16.4.4", "172.31.255.1", "::ffff:192.168.1.9", "127.0.0.1", "fd12::1"]) expect(isLocalPeer(a)).toBe(true);
    for (const a of ["8.8.8.8", "172.32.0.1", "1.2.3.4", "::ffff:8.8.8.8", "2001:db8::1", undefined, ""]) expect(isLocalPeer(a)).toBe(false);
  });
  it("chọn IP mạng nội bộ, bỏ loopback/APIPA/công cộng", () => {
    const f = (address: string, internal = false) => ({ family: "IPv4" as const, address, internal, netmask: "", mac: "", cidr: null });
    expect(lanAddress({ a: [f("169.254.1.1")], b: [f("10.1.1.1")], c: [f("192.168.0.7")], d: [f("127.0.0.1", true)], e: [f("8.8.8.8")] })).toBe("192.168.0.7");
    expect(lanAddress({ a: [f("169.254.1.1")] })).toBeNull();
  });
  it("QR là SVG hợp lệ", () => {
    const svg = qrSvg("http://192.168.1.5:50000/p/abcDEF123_-xyzABCDEF12");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("<path");
  });
});

describe("PhoneLink (HTTP thật)", () => {
  let link: PhoneLink | null = null;
  afterEach(() => { link?.stop(); link = null; });
  const open = async (broker = new FakeBroker(), enabled = true) => {
    link = new PhoneLink(broker, () => enabled, () => "127.0.0.1");
    const info = await link.start();
    return { broker, info, base: info.url };
  };

  it("từ chối khi chưa bật duyệt từ island", async () => {
    link = new PhoneLink(new FakeBroker(), () => false, () => "127.0.0.1");
    await expect(link.start()).rejects.toThrow();
  });
  it("trang + danh sách + trả lời bằng đúng token", async () => {
    const { broker, base } = await open();
    const html = await (await fetch(base)).text();
    expect(html).toContain("Agent Island");
    expect(html).not.toContain("innerHTML");
    const list = await (await fetch(base + "/list")).json();
    expect(list).toEqual([{ id: 1, tool: "Bash", what: "npm test", pc: false }]);
    const r = await fetch(base + "/decide", { method: "POST", body: JSON.stringify({ id: 1, decision: "allow" }) });
    expect(r.status).toBe(200);
    expect(broker.decided).toEqual([[1, "allow"]]);
  });
  it("sai token, sai đường dẫn, sai phương thức đều bị từ chối", async () => {
    const { base } = await open();
    const origin = new URL(base).origin;
    expect((await fetch(origin + "/p/wrongtoken00000000")).status).toBe(404);
    expect((await fetch(origin + "/")).status).toBe(404);
    expect((await fetch(base + "/list", { method: "POST" })).status).toBe(405);
    expect((await fetch(base + "/nope")).status).toBe(404);
  });
  it("không bao giờ cho phép lệnh nguy hiểm bằng một chạm / kế hoạch từ điện thoại, kể cả khi gọi thẳng", async () => {
    const broker = new FakeBroker();
    broker.items = [perm({ id: 5, danger: true, detail: "rm -rf x" }), perm({ id: 6, tool: "ExitPlanMode" })];
    const { base } = await open(broker);
    const list = await (await fetch(base + "/list")).json();
    // Lệnh nguy hiểm: có nút nhưng allow cần xác nhận hai bước (xem tests/permq/phone.test.ts); kế hoạch: chỉ trả lời trên PC.
    expect(list.map((x: { pc: boolean }) => x.pc)).toEqual([false, true]);
    expect((await fetch(base + "/decide", { method: "POST", body: JSON.stringify({ id: 5, decision: "allow" }) })).status).toBe(403);
    expect((await fetch(base + "/decide", { method: "POST", body: JSON.stringify({ id: 6, decision: "allow" }) })).status).toBe(409);
    expect(broker.decided).toEqual([]);
  });
  it("quyết định lạ hoặc JSON hỏng bị từ chối; sau stop() liên kết chết ngay", async () => {
    const { broker, base } = await open();
    expect((await fetch(base + "/decide", { method: "POST", body: JSON.stringify({ id: 1, decision: "terminal" }) })).status).toBe(409);
    expect((await fetch(base + "/decide", { method: "POST", body: "{bad" })).status).toBe(400);
    expect(broker.decided).toEqual([]);
    link!.stop();
    await expect(fetch(base + "/list")).rejects.toThrow();
  });
  it("tắt duyệt từ island thì danh sách rỗng", async () => {
    let on = true;
    link = new PhoneLink(new FakeBroker(), () => on, () => "127.0.0.1");
    const { url } = await link.start();
    on = false;
    expect(await (await fetch(url + "/list")).json()).toEqual([]);
  });
});

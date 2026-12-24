// Mục "agent" trong hộp thư: mở = đưa PHIÊN lên trước (không bao giờ mở liên kết/explorer), hàng phân biệt được giữa các tab,
// và khóa icon của tin chưa đọc mới nhất cho viên thuốc.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInboxService, type ServiceDeps } from "../../src/main/inbox/service";
import { InboxStore, type IngestInput } from "../../src/main/inbox/store";
import { agentEventToRaw, createAgentSource } from "../../src/main/inbox/sources/agent";
import { normalize } from "../../src/core/inbox-normalize";
import { DEFAULT_INBOX_SETTINGS } from "../../src/core/inbox-ipc";
import { builtinIconKey } from "../../src/core/app-identity";

const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.close(); });

async function setup(over: Partial<ServiceDeps> = {}) {
  let t = 1_700_000_000_000;
  const store = await InboxStore.open({ persist: false, now: () => t });
  stores.push(store);
  const agent = createAgentSource();
  const openLink = vi.fn(() => true), openAgent = vi.fn((_: string) => true), onChanged = vi.fn();
  const svc = createInboxService({
    store, sources: [agent], now: () => t, rand: () => 0.5, log: () => {},
    settings: () => DEFAULT_INBOX_SETTINGS, saveSettings: () => DEFAULT_INBOX_SETTINGS,
    context: () => ({ dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false }),
    onChanged, remind: () => {}, openLink, openAgent, openFix: () => {}, ...over,
  });
  await svc.start();
  const tick = () => (t += 1000);
  const list = () => svc.list({ filter: "all", limit: 20 }).items;
  const settle = () => new Promise((r) => setTimeout(r, 20));
  return { svc, store, agent, openLink, openAgent, onChanged, tick, list, settle };
}

describe("mở mục agent", () => {
  it("normalize: mục agent không mang liên kết mở app, dù routeHint là tên nơi chạy", () => {
    for (const where of ["cli", "vscode", "desktop"]) {
      const r = normalize(agentEventToRaw({ type: "permission", sessionId: "s", project: "p", agent: "claude", tool: "Bash", at: 1, where }), { now: 10 });
      expect(r.ok && r.item.deepLink).toEqual({ kind: "none" });
      expect(r.ok && r.item.aumid).toBe(where); // vẫn còn để chọn icon
    }
  });
  it("open() đưa đúng phiên lên trước, không gọi openLink, đánh dấu đã đọc", async () => {
    const x = await setup();
    x.agent.push({ type: "waiting", sessionId: "sess-a", project: "web", at: x.tick() });
    await x.settle();
    const [it0] = x.list();
    expect(x.svc.open(it0!.id)).toBe(true);
    expect(x.openAgent).toHaveBeenCalledWith("sess-a");
    expect(x.openLink).not.toHaveBeenCalled();
    expect(x.list()[0]!.state).toBe("read");
  });
  it("mục ĐÃ LƯU từ bản cũ (deepLink aumid 'cli') cũng không mở liên kết; phiên không còn thì báo thất bại, giữ chưa đọc", async () => {
    const x = await setup({ openAgent: () => false });
    const old: IngestInput = {
      sourceId: "agent", channel: "hook", reliability: "high", logicalSource: "agent", kind: "agent", receivedAt: 1_700_000_000_000,
      matchText: "Claude đã xong việc", title: "Claude đã xong việc", preview: "web", deepLink: { kind: "aumid", aumid: "cli" }, actions: ["open"], priority: 2,
      sensitivity: "none", externalId: "done|gone|5", routeHint: "cli",
    };
    const id = x.store.ingest(old).itemId!;
    expect(x.svc.open(id)).toBe(false);
    expect(x.openLink).not.toHaveBeenCalled();
    expect(x.store.get(id)!.state).toBe("new");
  });
});

describe("hàng hộp thư phân biệt được", () => {
  it("tiêu đề cuộc = tên hiển thị của phiên, dòng dưới = chi tiết; đổi tên giữa chừng thì theo tên mới", async () => {
    const x = await setup();
    x.agent.push({ type: "permission", sessionId: "a", project: "web-app", agent: "claude", tool: "Bash", at: x.tick(), requestId: 1, detail: "npm test" });
    x.agent.push({ type: "waiting", sessionId: "b", project: "web-app #2", at: x.tick(), detail: "Chọn cơ sở dữ liệu nào?" });
    await x.settle();
    expect(Object.fromEntries(x.list().map((i) => [i.conversationTitle, i.preview]))).toEqual({ "web-app": "npm test", "web-app #2": "Chọn cơ sở dữ liệu nào?" });
    x.agent.push({ type: "done", sessionId: "a", project: "Sửa đăng nhập", at: x.tick() });
    await x.settle();
    expect(x.list().filter((i) => i.preview !== "Chọn cơ sở dữ liệu nào?").map((i) => i.conversationTitle)).toEqual(["Sửa đăng nhập", "Sửa đăng nhập"]);
  });
  it("chi tiết có bí mật thì bỏ chi tiết, hàng KHÔNG bị xóa trắng", async () => {
    const x = await setup();
    x.agent.push({ type: "permission", sessionId: "a", project: "web", agent: "claude", tool: "Bash", at: x.tick(), requestId: 1, detail: "export API_KEY=sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789" });
    await x.settle();
    const [it0] = x.list();
    expect(it0!.sensitive).toBe(false);
    expect(it0!.title).toBe("Claude xin quyền: Bash");
    expect(it0!.preview).toBe("");
  });
});

describe("latestIconKey", () => {
  it("icon của tin chưa đọc mới nhất; đọc hết thì không còn", async () => {
    const x = await setup();
    const last = () => x.onChanged.mock.calls.at(-1)![2] as string | undefined;
    x.agent.push({ type: "permission", sessionId: "a", project: "p", agent: "claude", tool: "Bash", at: x.tick(), requestId: 1, where: "vscode" });
    await x.settle();
    expect(last()).toBe(builtinIconKey("vscode"));
    x.agent.push({ type: "permission", sessionId: "b", project: "p", agent: "claude", tool: "Bash", at: x.tick(), requestId: 2, where: "cli" });
    await x.settle();
    expect(last()).toBe(builtinIconKey("cli"));
    x.svc.markAgent("b", ["perm"], "read");
    expect(last()).toBe(builtinIconKey("vscode"));
    x.svc.markAll("read");
    expect(last()).toBeUndefined();
  });
});

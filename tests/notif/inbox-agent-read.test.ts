import { afterEach, describe, expect, it, vi } from "vitest";
import { createInboxService, type ServiceDeps } from "../../src/main/inbox/service";
import { InboxStore } from "../../src/main/inbox/store";
import { agentEventToRaw, createAgentSource } from "../../src/main/inbox/sources/agent";
import { DEFAULT_INBOX_SETTINGS } from "../../src/core/inbox-ipc";

const stores: InboxStore[] = [];
afterEach(() => { for (const s of stores.splice(0)) s.close(); });

async function setup() {
  let t = 1_700_000_000_000;
  const store = await InboxStore.open({ persist: false, now: () => t });
  stores.push(store);
  const agent = createAgentSource();
  const changed = vi.fn();
  const deps: ServiceDeps = {
    store, sources: [agent], now: () => t, rand: () => 0.5, log: () => {},
    settings: () => DEFAULT_INBOX_SETTINGS, saveSettings: () => DEFAULT_INBOX_SETTINGS,
    context: () => ({ dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false }),
    onChanged: changed, remind: () => {}, openLink: () => true, openFix: () => {},
  };
  const svc = createInboxService(deps);
  await svc.start();
  const tick = (ms = 1000) => { t += ms; return t; };
  const unread = () => svc.counts().unread;
  return { svc, agent, store, changed, tick, unread, now: () => t };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

describe("agentEventToRaw: loại 'ask', ngôn ngữ vi/en, nhãn agent con", () => {
  it("ask kèm câu trích, vi và en; mức gợi ý 3", () => {
    const vi = agentEventToRaw({ type: "ask", sessionId: "s", project: "p", agent: "claude", at: 5, excerpt: "Bạn có muốn tôi commit không?", lang: "vi" });
    const en = agentEventToRaw({ type: "ask", sessionId: "s", project: "p", agent: "claude", at: 5, excerpt: "Shall I commit?", lang: "en" });
    expect(vi.title).toBe("Claude đang hỏi bạn: Bạn có muốn tôi commit không?");
    expect(en.title).toBe("Claude is asking you: Shall I commit?");
    expect(vi.hintPriority).toBe(3);
    expect(vi.externalId).toBe("ask|s|5");
  });
  it("lượt lỗi", () => {
    expect(agentEventToRaw({ type: "ask", sessionId: "s", project: "p", at: 5, failure: true, lang: "en" }).title).toBe("Claude hit an error");
    expect(agentEventToRaw({ type: "ask", sessionId: "s", project: "p", at: 5, failure: true }).title).toBe("Claude gặp lỗi");
  });
  it("quyền của agent con gắn nhãn; của agent chính thì không (tên cũ giữ nguyên)", () => {
    expect(agentEventToRaw({ type: "permission", sessionId: "s", project: "p", agent: "claude", tool: "Bash", at: 1, sub: "Explore" }).title).toBe("Claude (agent con Explore) xin quyền: Bash");
    expect(agentEventToRaw({ type: "permission", sessionId: "s", project: "p", agent: "claude", tool: "Bash", at: 1, sub: "Explore", lang: "en" }).title).toBe("Claude (subagent Explore) asks permission: Bash");
    expect(agentEventToRaw({ type: "permission", sessionId: "s", project: "p", agent: "claude", tool: "Bash", at: 1 }).title).toBe("Claude xin quyền: Bash");
  });
});

describe("markAgent: nhấp = đã đọc, tình huống đã qua = handled; huy hiệu khớp", () => {
  it("nhấp (read) thông báo chờ: huy hiệu giảm đúng 1, mục vẫn còn trong hộp thư (đã đọc)", async () => {
    const x = await setup();
    x.agent.push({ type: "waiting", sessionId: "s1", project: "p", at: x.tick() });
    x.agent.push({ type: "ask", sessionId: "s2", project: "p", at: x.tick(), excerpt: "Tiếp tục chứ?" });
    await settle();
    expect(x.unread()).toBe(2);
    expect(x.svc.markAgent("s1", ["perm", "waiting"], "read")).toBe(1);
    expect(x.unread()).toBe(1);
    const all = x.svc.list({ filter: "all", limit: 10 });
    expect(all.items).toHaveLength(2);
    expect(all.items.find((i) => i.title.includes("chờ"))?.state).toBe("read");
    expect(x.changed).toHaveBeenCalled();
  });
  it("chỉ đổi mục của ĐÚNG phiên và đúng loại; gọi lại lần hai = 0", async () => {
    const x = await setup();
    x.agent.push({ type: "ask", sessionId: "s1", project: "p", at: x.tick(), excerpt: "?" });
    x.agent.push({ type: "done", sessionId: "s1", project: "p", at: x.tick() });
    x.agent.push({ type: "ask", sessionId: "s2", project: "p", at: x.tick(), excerpt: "?" });
    await settle();
    expect(x.svc.markAgent("s1", ["ask"], "read")).toBe(1);
    expect(x.unread()).toBe(2); // done của s1 và ask của s2 vẫn chưa đọc
    expect(x.svc.markAgent("s1", ["ask"], "read")).toBe(0);
  });
  it("quyền: đánh dấu đúng yêu cầu (id 7 không khớp 70); handled gỡ cả mục đã đọc", async () => {
    const x = await setup();
    x.agent.push({ type: "permission", sessionId: "s1", project: "p", agent: "claude", tool: "Bash", at: x.tick(), requestId: 7 });
    x.agent.push({ type: "permission", sessionId: "s1", project: "p", agent: "claude", tool: "Bash", at: x.tick(), requestId: 70 });
    await settle();
    expect(x.svc.markAgent("s1", ["perm"], "handled", 7)).toBe(1);
    expect(x.unread()).toBe(1);
    expect(x.svc.markAgent("s1", ["perm"], "read")).toBe(1); // mục 70
    expect(x.unread()).toBe(0);
    expect(x.svc.markAgent("s1", ["perm", "waiting"], "handled")).toBe(1); // mục 70 đã đọc → đã xử lý
    expect(x.svc.counts().total).toBe(0);
  });
  it("id phiên chứa ký tự LIKE (% _) không khớp lan sang phiên khác", async () => {
    const x = await setup();
    x.agent.push({ type: "ask", sessionId: "a_b", project: "p", at: x.tick(), excerpt: "?" });
    x.agent.push({ type: "ask", sessionId: "axb", project: "p", at: x.tick(), excerpt: "?" });
    await settle();
    expect(x.svc.markAgent("a_b", ["ask"], "read")).toBe(1);
    expect(x.unread()).toBe(1);
  });
  it("markExternal (nhắc họp): đánh dấu đã đọc theo external_id của nguồn", async () => {
    const x = await setup();
    x.agent.push({ type: "done", sessionId: "s9", project: "p", at: x.tick() });
    await settle();
    expect(x.svc.markExternal("agent", [`done|s9|${x.now()}`])).toBe(1);
    expect(x.unread()).toBe(0);
  });
  it("sessionId rỗng/quá dài bị bỏ qua", async () => {
    const x = await setup();
    expect(x.svc.markAgent("", ["ask"], "read")).toBe(0);
    expect(x.svc.markAgent("x".repeat(300), ["ask"], "read")).toBe(0);
  });
});

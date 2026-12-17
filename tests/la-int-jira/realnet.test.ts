import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createPollConnector } from "../../src/core/lai-jira-poll";
import { mapJiraIssues } from "../../src/core/lai-jira-map";
import { JIRA_DUE_ID, JIRA_LIST_ID } from "../../src/core/lai-jira-map";
import { JIRA_SAMPLE, makeDeps } from "./helpers";

/** Đường mạng THẬT (fetch của Node + máy chủ HTTP giả trên 127.0.0.1, cổng ngẫu nhiên). Baseurl của connector thật phải là https nên ở đây dùng lõi poll trực tiếp. */
let server: Server | null = null;
afterEach(async () => { await new Promise<void>((r) => (server ? server.close(() => r()) : r())); server = null; });

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<string> {
  server = createServer(handler);
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const spec = (url: string) => createPollConnector({
  id: "jira", label: "Jira", ids: [JIRA_LIST_ID, JIRA_DUE_ID], getPollMin: () => 5,
  prepare: () => ({ ok: true, request: { url, init: { headers: { Authorization: "Basic dGVzdA==" } } } }),
  map: (j, now, tz, ex) => { const r = mapJiraIssues(j, now, tz, ex); return { [JIRA_LIST_ID]: r.list, [JIRA_DUE_ID]: r.due }; },
});
const until = async (f: () => boolean, ms = 3000): Promise<void> => { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 10)); };

describe("đường mạng thật trên 127.0.0.1", () => {
  it("200 JSON → đẩy activity; header xác thực tới máy chủ; stop() gỡ", async () => {
    let auth = "";
    const url = await listen((req, res) => { auth = String(req.headers.authorization); res.setHeader("content-type", "application/json"); res.end(JSON.stringify(JIRA_SAMPLE)); });
    const h = makeDeps((u, i) => fetch(u, i), {});
    const c = spec(url);
    c.start(h.deps);
    await until(() => h.pushed.length >= 1);
    expect(auth).toBe("Basic dGVzdA==");
    expect(h.pushed.some((p) => p.id === "jira:assigned")).toBe(true);
    c.stop();
    expect(h.removed).toContain("jira:assigned");
  });
  it("máy chủ trả luồng vô hạn → bị cắt ở 1 MB, không đẩy gì", async () => {
    const url = await listen((_req, res) => { res.setHeader("content-type", "application/json"); const t = setInterval(() => { if (!res.write(Buffer.alloc(64 * 1024, 120))) return; }, 1); res.on("close", () => clearInterval(t)); });
    const h = makeDeps((u, i) => fetch(u, i), {});
    const c = spec(url);
    c.start(h.deps);
    await until(() => h.logs.some((l) => l.includes("quá lớn")), 5000);
    expect(h.logs.some((l) => l.includes("quá lớn"))).toBe(true);
    expect(h.pushed).toHaveLength(0);
    c.stop();
  });
  it("stop() hủy yêu cầu đang treo: máy chủ thấy kết nối đóng", async () => {
    let closed = false;
    const url = await listen((req) => { req.on("close", () => { closed = true; }); });
    const h = makeDeps((u, i) => fetch(u, i), {});
    const c = spec(url);
    c.start(h.deps);
    await new Promise((r) => setTimeout(r, 150));
    c.stop();
    await until(() => closed);
    expect(closed).toBe(true);
  });
  it("401 thật → deps.fail và ngừng", async () => {
    let hits = 0;
    const url = await listen((_req, res) => { hits++; res.statusCode = 401; res.end("{}"); });
    const h = makeDeps((u, i) => fetch(u, i), {});
    const c = spec(url);
    c.start(h.deps);
    await until(() => h.fails.length > 0);
    expect(h.fails).toEqual(["Jira: token/quyền không hợp lệ"]);
    expect(hits).toBe(1);
    c.stop();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LA_SETTINGS, LA_POLL_MAX, LA_POLL_MIN, type LaJiraSettings, type LaLinearSettings } from "../../src/core/m9-types";
import { backoffMs, parseRetryAfter, POLL_BACKOFF_BASE_MS, POLL_MAX_BYTES, readLimited } from "../../src/core/lai-jira-poll";
import { createJiraConnector } from "../../src/main/la-int/jira";
import { createLinearConnector } from "../../src/main/la-int/linear";
import { hang, JIRA_SAMPLE, jsonRes, makeDeps, violations } from "./helpers";
import { INLINE_LINEAR_SAMPLE } from "./linear-sample";

const TOKEN = "tok-SECRET-1234567890";
const EMAIL = "me@example.com";
const BASIC = "Basic " + Buffer.from(`${EMAIL}:${TOKEN}`).toString("base64");
const jiraCfg = (over: Partial<LaJiraSettings> = {}): LaJiraSettings => ({ ...DEFAULT_LA_SETTINGS.integrations.jira, enabled: true, baseUrl: "https://team.atlassian.net", email: EMAIL, pollMin: 5, ...over });
const linCfg = (over: Partial<LaLinearSettings> = {}): LaLinearSettings => ({ enabled: true, pollMin: 5, ...over });
const MIN = 60_000;
const flush = (): Promise<void> => vi.advanceTimersByTimeAsync(0);

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-10T02:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });

describe("Jira: yêu cầu và hiển thị", () => {
  it("poll ngay khi start; đúng URL/endpoint mới/header; đẩy hai activity hợp lệ", async () => {
    const h = makeDeps(async () => jsonRes(JIRA_SAMPLE), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await flush();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = h.fetch.mock.calls[0] as [string, RequestInit];
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://team.atlassian.net/rest/api/3/search/jql");
    expect(u.searchParams.get("fields")).toBe("summary,duedate,status,priority");
    expect(Number(u.searchParams.get("maxResults"))).toBeLessThanOrEqual(20);
    expect(u.searchParams.get("jql")).toBe(DEFAULT_LA_SETTINGS.integrations.jira.jql);
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).Authorization).toBe(BASIC);
    expect(init.redirect).toBe("manual");
    // token/email KHÔNG nằm trong URL
    expect(url).not.toContain(TOKEN);
    expect(url).not.toContain(EMAIL);
    expect(h.pushed.map((p) => p.id).sort()).toEqual(["jira:assigned", "jira:due"]);
    for (const p of h.pushed) { expect(violations(p)).toEqual([]); expect(p.privacy).toBe("private"); expect(p.expiresIn).toBe(2 * 5 * 60); }
    expect(h.fails).toEqual([]);
    c.stop();
  });

  it("token/URL không xuất hiện trong log, fail hay activity", async () => {
    let n = 0;
    const seq = [() => jsonRes({}, 500), () => { throw new TypeError(`fetch failed https://team.atlassian.net ${TOKEN}`); }, () => jsonRes("không phải json {", 200), () => jsonRes(JIRA_SAMPLE)];
    const h = makeDeps(async () => seq[Math.min(n++, seq.length - 1)]!(), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await vi.advanceTimersByTimeAsync(10 * MIN);
    const all = JSON.stringify([h.logs, h.fails, h.pushed]);
    expect(h.logs.length).toBeGreaterThan(0);
    expect(all).not.toContain(TOKEN);
    expect(all).not.toContain("atlassian.net");
    expect(all).not.toContain(Buffer.from(`${EMAIL}:${TOKEN}`).toString("base64"));
    c.stop();
  });

  it("danh sách rỗng → không đẩy gì; sau đó có việc → đẩy; rồi hết việc → gỡ", async () => {
    let body: unknown = { issues: [] };
    const h = makeDeps(async () => jsonRes(body), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await flush();
    expect(h.pushed).toHaveLength(0);
    body = JIRA_SAMPLE;
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(h.pushed.map((p) => p.id).sort()).toEqual(["jira:assigned", "jira:due"]);
    body = { issues: [{ key: "A-1", fields: { summary: "x", duedate: "2026-12-31" } }] };
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(h.removed).toEqual(["jira:due"]);
    c.stop();
  });

  it("push bị từ chối → chỉ log mã lỗi, không ném, không ngừng poll", async () => {
    const h = makeDeps(async () => jsonRes(JIRA_SAMPLE), { secret: { "la.jira.token": TOKEN }, pushResult: () => ({ ok: false, error: { code: "bad_schema", message: "nội dung nhạy cảm" } }) });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(h.fetch.mock.calls.length).toBe(2);
    expect(h.logs.some((l) => l.includes("bad_schema"))).toBe(true);
    expect(h.logs.join("\n")).not.toContain("nhạy cảm");
    c.stop();
  });
});

describe("Jira: cấu hình độc bị từ chối (không gọi mạng)", () => {
  it.each([
    ["http:", "http://team.atlassian.net"],
    ["file:", "file:///C:/Windows/win.ini"],
    ["user:pass@", "https://user:pass@team.atlassian.net"],
    ["rỗng", ""],
  ])("baseUrl %s", async (_n, baseUrl) => {
    const h = makeDeps(async () => jsonRes(JIRA_SAMPLE), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg({ baseUrl }));
    c.start(h.deps);
    await flush();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.fails).toHaveLength(1);
    expect(h.fails[0]).not.toContain(TOKEN);
    expect(vi.getTimerCount()).toBe(0);
    c.stop();
  });
  it("thiếu token / thiếu email / email có ký tự tiêm header → fail, không gọi mạng", async () => {
    for (const [secret, email] of [[{}, EMAIL], [{ "la.jira.token": TOKEN }, ""], [{ "la.jira.token": TOKEN }, "a@b.c\r\nX: y"], [{ "la.jira.token": TOKEN }, "a:b@c.d"]] as const) {
      const h = makeDeps(async () => jsonRes(JIRA_SAMPLE), { secret: { ...secret } });
      const c = createJiraConnector(() => jiraCfg({ email }));
      c.start(h.deps);
      await flush();
      expect(h.fetch).not.toHaveBeenCalled();
      expect(h.fails).toHaveLength(1);
      c.stop();
    }
  });
  it("redirect (3xx) → fail, không đi theo", async () => {
    const h = makeDeps(async () => new Response(null, { status: 302, headers: { location: "https://evil.example/" } }), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await flush();
    expect(h.fails).toHaveLength(1);
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    c.stop();
  });
});

describe("Jira: lỗi HTTP/mạng", () => {
  it.each([401, 403])("%i → deps.fail đúng câu và NGỪNG poll", async (status) => {
    const h = makeDeps(async () => jsonRes({ message: "x" }, status), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await vi.advanceTimersByTimeAsync(60 * MIN);
    expect(h.fails).toEqual(["Jira: token/quyền không hợp lệ"]);
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    c.stop();
  });
  it("401 sau khi đã có activity → gỡ activity", async () => {
    let n = 0;
    const h = makeDeps(async () => (n++ === 0 ? jsonRes(JIRA_SAMPLE) : jsonRes({}, 401)), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(h.fails).toHaveLength(1);
    expect([...h.removed].sort()).toEqual(["jira:assigned", "jira:due"]);
    c.stop();
  });
  it("429 + Retry-After: chờ đúng số giây rồi thử lại", async () => {
    let n = 0;
    const h = makeDeps(async () => (n++ === 0 ? jsonRes({}, 429, { "retry-after": "90" }) : jsonRes(JIRA_SAMPLE)), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await flush();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(89_000);
    expect(h.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(h.fails).toEqual([]);
    c.stop();
  });
  it("500 lùi dần 15s, 30s, 60s… rồi về bình thường khi thành công", async () => {
    let n = 0;
    const h = makeDeps(async () => (n++ < 3 ? jsonRes({}, 500) : jsonRes(JIRA_SAMPLE)), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await flush();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(14_000); expect(h.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_500); expect(h.fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(29_000); expect(h.fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_500); expect(h.fetch).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_500); expect(h.fetch).toHaveBeenCalledTimes(4);
    expect(h.pushed.length).toBe(2);
    expect(h.fails).toEqual([]);
    await vi.advanceTimersByTimeAsync(5 * MIN); expect(h.fetch).toHaveBeenCalledTimes(5);
    c.stop();
  });
  it("lỗi mạng và JSON hỏng đều lùi dần, không ném ra ngoài", async () => {
    let n = 0;
    const h = makeDeps(async () => { n++; if (n === 1) throw new TypeError("fetch failed"); if (n === 2) return jsonRes("{hỏng", 200); return jsonRes(JIRA_SAMPLE); }, { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.fetch).toHaveBeenCalledTimes(3);
    expect(h.pushed.length).toBe(2);
    c.stop();
  });
  it("400 (JQL sai) → fail có mã HTTP, ngừng", async () => {
    const h = makeDeps(async () => jsonRes({ errorMessages: ["bad jql"] }, 400), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(h.fails).toHaveLength(1);
    expect(h.fails[0]).toContain("400");
    expect(h.fails[0]).not.toContain("bad jql");
    expect(h.fetch).toHaveBeenCalledTimes(1);
    c.stop();
  });
  it("treo → timeout 15 s (kể cả fetch không nghe tín hiệu hủy), rồi lùi dần", async () => {
    for (const honor of [true, false]) {
      const h = makeDeps(hang(honor), { secret: { "la.jira.token": TOKEN } });
      const c = createJiraConnector(() => jiraCfg());
      c.start(h.deps);
      await vi.advanceTimersByTimeAsync(14_900);
      expect(h.logs).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      expect(h.logs.some((l) => l.includes("hết thời gian"))).toBe(true);
      expect(h.fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(POLL_BACKOFF_BASE_MS + 100);
      expect(h.fetch).toHaveBeenCalledTimes(2);
      c.stop();
    }
  });
  it("phản hồi khổng lồ (>1 MB) bị bỏ, không đẩy gì", async () => {
    const big = JSON.stringify({ issues: [], pad: "x".repeat(POLL_MAX_BYTES + 10) });
    const h = makeDeps(async () => new Response(big, { status: 200 }), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await flush();
    expect(h.pushed).toHaveLength(0);
    expect(h.logs.some((l) => l.includes("quá lớn"))).toBe(true);
    c.stop();
  });
  it("luồng khổng lồ không có content-length cũng bị cắt giữa chừng", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({ pull(ctrl) { pulled++; ctrl.enqueue(new Uint8Array(256 * 1024)); } });
    const r = await readLimited(new Response(stream), POLL_MAX_BYTES);
    expect(r).toBeNull();
    expect(pulled).toBeLessThan(10);
  });
});

describe("Poll: một timer, không chồng yêu cầu, chu kỳ, stop sạch", () => {
  it("giữa các lần poll chỉ có đúng MỘT timer; chu kỳ = pollMin", async () => {
    const h = makeDeps(async () => jsonRes(JIRA_SAMPLE), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg({ pollMin: 3 }));
    c.start(h.deps);
    await flush();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(3 * MIN - 1_000); expect(h.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_500); expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1);
    expect(h.pushed.at(-1)!.expiresIn).toBe(2 * 3 * 60);
    c.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("pollMin ngoài khoảng bị kẹp LA_POLL_MIN..MAX; rác → mặc định 5", async () => {
    for (const [pollMin, ms] of [[0, LA_POLL_MIN * MIN], [-5, LA_POLL_MIN * MIN], [9999, LA_POLL_MAX * MIN], [Number.NaN, 5 * MIN]] as const) {
      const h = makeDeps(async () => jsonRes(JIRA_SAMPLE), { secret: { "la.jira.token": TOKEN } });
      const c = createJiraConnector(() => jiraCfg({ pollMin }));
      c.start(h.deps);
      await flush();
      await vi.advanceTimersByTimeAsync(ms - 1_000); expect(h.fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_500); expect(h.fetch).toHaveBeenCalledTimes(2);
      c.stop();
    }
  });
  it("không chồng yêu cầu: yêu cầu chưa xong thì không có yêu cầu thứ hai; start lại không nhân đôi", async () => {
    let resolve!: (r: Response) => void;
    const h = makeDeps(() => new Promise<Response>((r) => { resolve = r; }), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg({ pollMin: 1 }));
    c.start(h.deps);
    await vi.advanceTimersByTimeAsync(14_000);
    expect(h.fetch).toHaveBeenCalledTimes(1);
    resolve(jsonRes(JIRA_SAMPLE));
    await flush();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    c.start(h.deps); // start lần hai: dừng bản cũ, chạy bản mới, vẫn một timer sau khi xong
    await flush();
    resolve(jsonRes(JIRA_SAMPLE));
    await flush();
    expect(vi.getTimerCount()).toBe(1);
    c.stop();
  });
  it("stop(): hủy yêu cầu đang bay, không timer, gỡ activity, idempotent; kết quả muộn bị bỏ", async () => {
    let signal: AbortSignal | undefined; let resolve!: (r: Response) => void;
    let n = 0;
    const h = makeDeps((_u, init) => (n++ === 0 ? Promise.resolve(jsonRes(JIRA_SAMPLE)) : new Promise<Response>((r) => { signal = init.signal ?? undefined; resolve = r; })), { secret: { "la.jira.token": TOKEN } });
    const c = createJiraConnector(() => jiraCfg());
    c.start(h.deps);
    await vi.advanceTimersByTimeAsync(5 * MIN + 10);
    expect(signal).toBeDefined();
    const pushedBefore = h.pushed.length;
    c.stop();
    expect(signal!.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect([...h.removed].sort()).toEqual(["jira:assigned", "jira:due"]);
    c.stop();
    resolve(jsonRes(JIRA_SAMPLE));
    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(h.pushed.length).toBe(pushedBefore);
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("stop() trước start() và không bao giờ start: không làm gì", () => {
    const c = createJiraConnector(() => jiraCfg());
    expect(() => c.stop()).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("hàm thuần: backoffMs, parseRetryAfter", () => {
    expect(backoffMs(1, 5 * MIN)).toBe(15_000);
    expect(backoffMs(2, 5 * MIN)).toBe(30_000);
    expect(backoffMs(50, MIN)).toBe(5 * MIN);
    expect(backoffMs(50, 30 * MIN)).toBe(30 * MIN);
    expect(parseRetryAfter("30", 0)).toBe(30_000);
    expect(parseRetryAfter("0", 0)).toBe(1_000);
    expect(parseRetryAfter("999999999", 0)).toBe(3_600_000);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 0)).toBe(10_000);
    expect(parseRetryAfter("lạ", 0)).toBeUndefined();
    expect(parseRetryAfter(null, 0)).toBeUndefined();
  });
});

describe("Linear", () => {
  it("POST đúng endpoint GraphQL, Authorization KHÔNG có Bearer, truy vấn chỉ-đọc, đẩy activity", async () => {
    const h = makeDeps(async () => jsonRes(INLINE_LINEAR_SAMPLE), { secret: { "la.linear.token": "lin_api_ABC123" } });
    const c = createLinearConnector(() => linCfg());
    c.start(h.deps);
    await flush();
    const [url, init] = h.fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.linear.app/graphql");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("lin_api_ABC123");
    expect(url).not.toContain("lin_api");
    const body = JSON.parse(String(init.body)) as { query: string };
    expect(body.query.trimStart().startsWith("query")).toBe(true);
    expect(body.query).not.toMatch(/mutation|subscription/i);
    expect(body.query).toContain('nin: ["completed", "canceled"]');
    expect(body.query).toContain("first: 20");
    expect(body.query).toContain("orderBy: updatedAt");
    expect(h.pushed.map((p) => p.id).sort()).toEqual(["linear:assigned", "linear:due"]);
    for (const p of h.pushed) { expect(violations(p)).toEqual([]); expect(p.privacy).toBe("private"); }
    expect(JSON.stringify([h.logs, h.fails, h.pushed])).not.toContain("lin_api");
    c.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("401/403 và lỗi xác thực trong thân (HTTP 200) → fail + ngừng; 429 theo Retry-After; 5xx lùi dần", async () => {
    for (const mk of [() => jsonRes({}, 401), () => jsonRes({}, 403), () => jsonRes({ errors: [{ message: "x", extensions: { type: "authentication error" } }] }, 200)]) {
      const h = makeDeps(async () => mk(), { secret: { "la.linear.token": "k" } });
      const c = createLinearConnector(() => linCfg());
      c.start(h.deps);
      await vi.advanceTimersByTimeAsync(30 * MIN);
      expect(h.fails).toEqual(["Linear: token/quyền không hợp lệ"]);
      expect(h.fetch).toHaveBeenCalledTimes(1);
      c.stop();
    }
    let n = 0;
    const h = makeDeps(async () => { n++; if (n === 1) return jsonRes({ errors: [{ extensions: { code: "RATELIMITED" } }] }, 429, { "retry-after": "20" }); if (n === 2) return jsonRes({}, 503); return jsonRes(INLINE_LINEAR_SAMPLE); }, { secret: { "la.linear.token": "k" } });
    const c = createLinearConnector(() => linCfg());
    c.start(h.deps);
    await flush();
    await vi.advanceTimersByTimeAsync(19_000); expect(h.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_500); expect(h.fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(31_000); expect(h.fetch).toHaveBeenCalledTimes(3);
    expect(h.pushed.length).toBe(2);
    c.stop();
  });
  it("thiếu khóa → fail, không gọi mạng; treo → timeout; stop dọn sạch", async () => {
    const a = makeDeps(async () => jsonRes({}));
    const c1 = createLinearConnector(() => linCfg());
    c1.start(a.deps);
    await flush();
    expect(a.fetch).not.toHaveBeenCalled();
    expect(a.fails).toHaveLength(1);
    c1.stop();
    const b = makeDeps(hang(false), { secret: { "la.linear.token": "k" } });
    const c2 = createLinearConnector(() => linCfg());
    c2.start(b.deps);
    await vi.advanceTimersByTimeAsync(15_100);
    expect(b.logs.some((l) => l.includes("hết thời gian"))).toBe(true);
    c2.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});

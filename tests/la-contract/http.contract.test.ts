/**
 * Kịch bản HTTP tương đương các ví dụ curl của tài liệu (bằng `fetch`), chạy trên:
 *  1) máy chủ THAM CHIẾU dựng từ lõi thật (ref-server.ts) — luôn chạy, để kịch bản và các câu khẳng định trong tài liệu được thử;
 *  2) máy chủ THẬT `src/main/la/server.ts` — chỉ khi tệp tồn tại VÀ `adaptRealServer` (bên dưới) trả được harness; ngược lại bị bỏ qua.
 * Người tích hợp: khi la-server đã nối, hoàn thiện `adaptRealServer` (xem NOTES/la-docs.md, mục YÊU CẦU CHO NGƯỜI TÍCH HỢP).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LA_ERROR_HTTP, LA_LIMITS, type LaErrorCode, type LaPermission } from "../../src/core/m9-types";
import { DOC_API, GRANTS_ALL, GRANTS_WRITE, ROOT, extractBlocks, read } from "./helpers";
import { startReferenceServer, type Harness } from "./ref-server";

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Reply { status: number; body: unknown; error?: { code?: string; field?: string; retryAfterSec?: number; message?: string } }

async function call(h: Harness, method: string, path: string, opts: { token?: string; body?: string | object; headers?: Record<string, string> } = {}): Promise<Reply> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.token) headers["Authorization"] = `Bearer ${opts.token}`;
  let body: string | undefined;
  if (typeof opts.body === "string") { body = opts.body; headers["Content-Type"] ??= "application/json"; }
  else if (opts.body !== undefined) { body = JSON.stringify(opts.body); headers["Content-Type"] = "application/json"; }
  const res = await fetch(h.base + path, { method, headers, body });
  const text = await res.text();
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* thân không phải JSON */ }
  const obj = parsed as { error?: Reply["error"]; code?: string } | null;
  const error = obj && typeof obj === "object" ? (obj.error ?? (typeof obj.code === "string" ? (obj as Reply["error"]) : undefined)) : undefined;
  return { status: res.status, body: parsed, ...(error ? { error } : {}) };
}

const activity = (o: Record<string, unknown> = {}): Record<string, unknown> => ({ id: "build-42", kind: "progress", title: "Build #42", progress: 0.4, expiresIn: 120, ...o });
const expectErr = (r: Reply, code: LaErrorCode): void => {
  expect(r.error?.code, JSON.stringify(r.body)).toBe(code);
  expect(r.status).toBe(LA_ERROR_HTTP[code]);
};

function scenarios(getHarness: () => Harness): void {
  const h = (): Harness => getHarness();

  it("GET /v1/health: 2xx", async () => {
    const r = await call(h(), "GET", "/v1/health");
    expect(r.status).toBeGreaterThanOrEqual(200);
    expect(r.status).toBeLessThan(300);
  });

  it("xác thực: thiếu token và token sai → 401 unauthorized; thân lỗi không chứa token", async () => {
    const a = await call(h(), "POST", "/v1/activities", { body: activity() });
    expectErr(a, "unauthorized");
    const fake = "ail_" + "A".repeat(43);
    const b = await call(h(), "POST", "/v1/activities", { token: fake, body: activity() });
    expectErr(b, "unauthorized");
    expect(JSON.stringify(b.body)).not.toContain(fake);
  });

  it("token trong URL KHÔNG được chấp nhận", async () => {
    const t = h().makeToken(GRANTS_WRITE);
    const r = await call(h(), "POST", `/v1/activities?token=${t}`, { body: activity() });
    expectErr(r, "unauthorized");
  });

  it("curl #1: POST → 2xx, GET liệt kê thấy id, DELETE gỡ, DELETE lần hai vẫn 2xx (idempotent)", async () => {
    const t = h().makeToken(GRANTS_WRITE);
    const post = await call(h(), "POST", "/v1/activities", { token: t, body: activity() });
    expect(post.status).toBe(200);
    const list = await call(h(), "GET", "/v1/activities", { token: t });
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).toContain("build-42");
    expect((await call(h(), "DELETE", "/v1/activities/build-42", { token: t })).status).toBeLessThan(300);
    expect((await call(h(), "DELETE", "/v1/activities/build-42", { token: t })).status).toBeLessThan(300);
  });

  it("cập nhật cùng id không tạo thêm (không tính vào hạn mức)", async () => {
    const t = h().makeToken(GRANTS_WRITE);
    expect((await call(h(), "POST", "/v1/activities", { token: t, body: activity({ progress: 0.1 }) })).status).toBe(200);
    await sleep(550);
    expect((await call(h(), "POST", "/v1/activities", { token: t, body: activity({ progress: 0.9 }) })).status).toBe(200);
    const list = await call(h(), "GET", "/v1/activities", { token: t });
    const n = (JSON.stringify(list.body).match(/build-42/g) ?? []).length;
    expect(n).toBe(1);
  });

  it("mọi ví dụ hợp lệ trong tài liệu được máy chủ nhận (2xx)", async () => {
    const examples = extractBlocks(read(DOC_API)).filter((b) => b.tag === "valid");
    expect(examples.length).toBeGreaterThanOrEqual(5);
    for (const ex of examples) {
      const t = h().makeToken(GRANTS_ALL); // mỗi ví dụ một plugin để không đụng giới hạn tần suất
      const r = await call(h(), "POST", "/v1/activities", { token: t, body: ex.json });
      expect(r.status, `ví dụ dòng ${ex.line}: ${JSON.stringify(r.body)}`).toBe(200);
    }
  });

  it("mọi ví dụ KHÔNG hợp lệ trong tài liệu bị từ chối với đúng mã và HTTP", async () => {
    const bad = extractBlocks(read(DOC_API)).filter((b) => b.tag.startsWith("invalid:"));
    for (const ex of bad) {
      const [, code, field] = ex.tag.split(":");
      const t = h().makeToken(GRANTS_ALL);
      const r = await call(h(), "POST", "/v1/activities", { token: t, body: ex.json });
      expectErr(r, code as LaErrorCode);
      if (field) expect(r.error?.field).toBe(field);
    }
  });

  it("bad_json → 400; schema sai → 422 kèm field; 405 sai phương thức; 404 route lạ", async () => {
    const t = h().makeToken(GRANTS_WRITE);
    expectErr(await call(h(), "POST", "/v1/activities", { token: t, body: "{not json", headers: { "Content-Type": "application/json" } }), "bad_json");
    const s = await call(h(), "POST", "/v1/activities", { token: t, body: { id: "x", kind: "status", title: "t" } });
    expectErr(s, "bad_schema");
    expect(s.error?.field).toBe("expiresIn");
    expectErr(await call(h(), "PUT", "/v1/activities", { token: t, body: activity() }), "method_not_allowed");
    expectErr(await call(h(), "GET", "/v1/khong-co", { token: t }), "not_found");
  });

  it("thân > 16384 byte → 413 too_large; activity > 4096 byte → 413 too_large", async () => {
    const t = h().makeToken(GRANTS_WRITE);
    expectErr(await call(h(), "POST", "/v1/activities", { token: t, body: JSON.stringify(activity({ title: "a".repeat(LA_LIMITS.maxBodyBytes + 10) })) }), "too_large");
    await sleep(550);
    expectErr(await call(h(), "POST", "/v1/activities", { token: t, body: activity({ title: "a".repeat(LA_LIMITS.maxActivityBytes + 10) }) }), "too_large");
  });

  it("thiếu quyền liveActivity.write → 403 forbidden", async () => {
    const t = h().makeToken(["actions.callback"] as LaPermission[]);
    expectErr(await call(h(), "POST", "/v1/activities", { token: t, body: activity() }), "forbidden");
  });

  it("quá 2 lần/giây → 429 rate_limited kèm retryAfterSec ≥ 1", async () => {
    const t = h().makeToken(GRANTS_WRITE);
    const rs: Reply[] = [];
    for (let i = 0; i < 4; i++) rs.push(await call(h(), "POST", "/v1/activities", { token: t, body: activity({ progress: i / 10 }) }));
    const limited = rs.find((r) => r.status === 429);
    expect(limited, JSON.stringify(rs.map((r) => r.status))).toBeDefined();
    expectErr(limited as Reply, "rate_limited");
    expect(limited?.error?.retryAfterSec).toBeGreaterThanOrEqual(1);
    expect(rs[0]?.status).toBe(200);
  });

  it("quá 5 activity sống → 429 quota_exceeded; cập nhật activity sẵn có vẫn được; gỡ bớt thì gửi tiếp được", async () => {
    const t = h().makeToken(GRANTS_WRITE);
    for (let i = 0; i < LA_LIMITS.maxPerPlugin; i++) {
      expect((await call(h(), "POST", "/v1/activities", { token: t, body: activity({ id: `q${i}` }) })).status).toBe(200);
      await sleep(520);
    }
    expectErr(await call(h(), "POST", "/v1/activities", { token: t, body: activity({ id: "q-extra" }) }), "quota_exceeded");
    await sleep(520);
    expect((await call(h(), "POST", "/v1/activities", { token: t, body: activity({ id: "q0", progress: 0.9 }) })).status).toBe(200);
    await sleep(520);
    expect((await call(h(), "DELETE", "/v1/activities/q1", { token: t })).status).toBeLessThan(300);
    await sleep(520);
    expect((await call(h(), "POST", "/v1/activities", { token: t, body: activity({ id: "q-extra" }) })).status).toBe(200);
  }, 20_000);
}

describe("HTTP contract — máy chủ tham chiếu (dựng từ lõi thật)", () => {
  let harness: Harness;
  beforeAll(async () => { harness = await startReferenceServer(); });
  afterAll(async () => { await harness.stop(); });
  scenarios(() => harness);
  it("thu hồi token → 401 revoked ngay", async () => {
    const t = harness.makeToken(GRANTS_WRITE);
    expect((await call(harness, "POST", "/v1/activities", { token: t, body: activity() })).status).toBe(200);
    harness.revoke(t);
    expectErr(await call(harness, "POST", "/v1/activities", { token: t, body: activity() }), "revoked");
  });
});

// ───────────────────────── Máy chủ thật (khi đã có) ─────────────────────────
const SERVER_FILE = join(ROOT, "src", "main", "la", "server.ts");
const hasServer = existsSync(SERVER_FILE);

/**
 * TODO người tích hợp: nối máy chủ thật vào `Harness`. Cần: khởi động trên 127.0.0.1 cổng 0, đăng ký plugin (token + quyền) mà KHÔNG chạm
 * thư mục dữ liệu thật (dùng thư mục tạm/AGENT_ISLAND_HOME tạm), trả `{ base, makeToken, revoke, stop }`. Trả undefined nếu chưa nối.
 */
async function adaptRealServer(): Promise<Harness | undefined> {
  // Máy chủ THẬT (cổng 0, thư mục tạm riêng) dựng bằng bộ tiện ích của la-server; token thật do registry thật phát.
  const { rig } = await import("../la-server/helpers");
  const r = await rig();
  let n = 0;
  return {
    base: `http://127.0.0.1:${r.port}`,
    makeToken: (grants: LaPermission[]) => r.plugin(`contract${++n}`, grants).token,
    revoke: (token: string) => {
      const a = r.registry.authenticate(token);
      if (a.ok) r.registry.revoke(a.value.id);
    },
    stop: () => r.close(),
  };
}

describe.skipIf(!hasServer)("HTTP contract — máy chủ thật (src/main/la/server.ts)", () => {
  let harness: Harness | undefined;
  beforeAll(async () => { harness = await adaptRealServer(); });
  afterAll(async () => { await harness?.stop(); });
  it("adaptRealServer đã được nối (nếu không: bỏ qua, xem NOTES/la-docs.md)", (ctx) => {
    if (!harness) ctx.skip();
  });
  describe("kịch bản", () => {
    // Chưa có harness (adaptRealServer trả undefined) thì từng kịch bản được bỏ qua, không thất bại.
    beforeEach((ctx) => { if (!harness) ctx.skip(); });
    scenarios(() => {
      if (!harness) throw new Error("harness chưa nối");
      return harness;
    });
  });
});

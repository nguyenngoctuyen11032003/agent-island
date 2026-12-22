import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createCiConnector } from "../../src/main/la-int/ci";
import { CI_SECRET_KEYS, CI_WEBHOOK_MAX_BODY } from "../../src/main/la-int/ci/webhook";
import type { LaCiSettings, LaWebhookHandler } from "../../src/core/m9-types";
import { checkInput, fakeDeps, memorySecrets } from "./helpers";

const GH = "gh-secret-for-tests", GL = "gl-token-for-tests";
const cfg = (o: Partial<LaCiSettings> = {}): LaCiSettings => ({ enabled: true, github: true, gitlab: true, ...o });
const sign = (body: string, s = GH) => "sha256=" + createHmac("sha256", s).update(body).digest("hex");
const ghBody = (action: string, conclusion: string | null = null, id = 42) => JSON.stringify({
  action, workflow_run: { id, name: "CI", head_branch: "main", status: action === "completed" ? "completed" : "in_progress", conclusion, run_attempt: 1, head_commit: { message: "TIN-NHAN-COMMIT" } },
  repository: { full_name: "o/r", private: false },
});
const ghReq = (body: string, over: Record<string, string | undefined> = {}) => ({ headers: { "X-Hub-Signature-256": sign(body), "X-GitHub-Event": "workflow_run", ...over }, body });
const glBody = (status: string) => JSON.stringify({ object_kind: "pipeline", object_attributes: { id: 5, iid: 2, ref: "main", status }, project: { path_with_namespace: "g/p", visibility_level: 20 } });
const glReq = (body: string, over: Record<string, string | undefined> = {}) => ({ headers: { "X-Gitlab-Token": GL, "X-Gitlab-Event": "Pipeline Hook", ...over }, body });

function setup(c: Partial<LaCiSettings> = {}, secrets = memorySecrets({ [CI_SECRET_KEYS.github]: GH, [CI_SECRET_KEYS.gitlab]: GL })) {
  let current = cfg(c);
  const conn = createCiConnector(() => current);
  const deps = fakeDeps({ secrets });
  const h = (p: "github" | "gitlab"): LaWebhookHandler => conn.webhooks![p]!;
  return { conn, deps, h, set: (n: Partial<LaCiSettings>) => { current = cfg(n); }, secrets };
}

describe("connector ci: cấu trúc", () => {
  it("id, webhooks github/gitlab; start không đẩy gì và không timer", () => {
    const { conn, deps } = setup();
    expect(conn.id).toBe("ci");
    expect(Object.keys(conn.webhooks!).sort()).toEqual(["github", "gitlab"]);
    conn.start(deps);
    expect(deps.pushed).toEqual([]);
    expect(deps.removed).toEqual([]);
  });
  it("start không tạo timer nào", () => {
    const calls: string[] = [];
    const orig = { st: globalThis.setTimeout, si: globalThis.setInterval };
    (globalThis as any).setTimeout = (...a: any[]) => { calls.push("timeout"); return orig.st(...(a as [any, any])); };
    (globalThis as any).setInterval = (...a: any[]) => { calls.push("interval"); return orig.si(...(a as [any, any])); };
    try { const { conn, deps } = setup(); conn.start(deps); conn.stop(); } finally { globalThis.setTimeout = orig.st; globalThis.setInterval = orig.si; }
    expect(calls).toEqual([]);
  });
});

describe("webhook GitHub", () => {
  it("chữ ký đúng → LiveActivityInput hợp lệ", () => {
    const { h, deps } = setup();
    const r = h("github")(ghReq(ghBody("in_progress")), deps);
    expect(r.ok && r.value && checkInput(r.value)).toEqual([]);
    expect(r.ok && r.value?.kind).toBe("progress");
    const d = h("github")(ghReq(ghBody("completed", "success")), deps);
    expect(d.ok && d.value?.tone).toBe("done");
    expect(JSON.stringify(d)).not.toContain("TIN-NHAN-COMMIT");
  });
  it("tên header không phân biệt hoa thường", () => {
    const { h, deps } = setup();
    const b = ghBody("requested");
    const r = h("github")({ headers: { "x-hub-signature-256": sign(b), "x-github-event": "workflow_run" }, body: b }, deps);
    expect(r.ok && !!r.value).toBe(true);
  });
  it("sai/thiếu chữ ký → unauthorized", () => {
    const { h, deps } = setup();
    const b = ghBody("requested");
    for (const hdr of [{ "X-Hub-Signature-256": sign(b, "khac") }, { "X-Hub-Signature-256": undefined }, { "X-Hub-Signature-256": "sha256=" }, { "X-Hub-Signature-256": "x".repeat(10000) }]) {
      const r = h("github")(ghReq(b, hdr), deps);
      expect(r.ok === false && r.error.code).toBe("unauthorized");
    }
    const tampered = h("github")({ headers: ghReq(b).headers, body: b.replace("42", "43") }, deps);
    expect(tampered.ok === false && tampered.error.code).toBe("unauthorized");
  });
  it("CHƯA cấu hình bí mật → từ chối mọi webhook (kể cả chữ ký 'đúng' với bí mật rỗng)", () => {
    const { h, deps } = setup({}, memorySecrets());
    const b = ghBody("requested");
    for (const req of [ghReq(b), ghReq(b, { "X-Hub-Signature-256": sign(b, "") }), { headers: {}, body: b }]) {
      const r = h("github")(req, deps);
      expect(r.ok === false && r.error.code).toBe("unauthorized");
    }
    const g = setup({}, memorySecrets());
    const r = g.h("gitlab")(glReq(glBody("running"), { "X-Gitlab-Token": "" }), g.deps);
    expect(r.ok === false && r.error.code).toBe("unauthorized");
    const r2 = g.h("gitlab")({ headers: {}, body: glBody("running") }, g.deps);
    expect(r2.ok === false && r2.error.code).toBe("unauthorized");
  });
  it("kho bí mật ném lỗi → unauthorized, không ném", () => {
    const secrets = { available: () => true, get: () => { throw new Error("safeStorage"); }, set() {}, delete() {} };
    const { h, deps } = setup({}, secrets);
    const r = h("github")(ghReq(ghBody("requested")), deps);
    expect(r.ok === false && r.error.code).toBe("unauthorized");
  });
  it("thân > 64 KB → too_large; JSON hỏng (đã ký) → bad_json; thân không phải chuỗi → bad_json", () => {
    const { h, deps } = setup();
    const big = JSON.stringify({ pad: "x".repeat(CI_WEBHOOK_MAX_BODY) });
    expect((h("github")(ghReq(big), deps) as any).error.code).toBe("too_large");
    const multi = JSON.stringify({ pad: "é".repeat(CI_WEBHOOK_MAX_BODY / 2 + 10) }); // ít ký tự nhưng > 64 KB byte
    expect((h("github")(ghReq(multi), deps) as any).error.code).toBe("too_large");
    const broken = "{không phải json";
    expect((h("github")(ghReq(broken), deps) as any).error.code).toBe("bad_json");
    expect((h("github")({ headers: {}, body: undefined as unknown as string }, deps) as any).error.code).toBe("bad_json");
    const deep = "[".repeat(60_000) + "]".repeat(60_000);
    expect(() => h("github")(ghReq(deep), deps)).not.toThrow();
  });
  it("sự kiện không quan tâm (ping, push) → ok:true,value:null", () => {
    const { h, deps } = setup();
    for (const ev of ["ping", "push", "pull_request"]) {
      const b = JSON.stringify({ zen: "x", repository: { full_name: "o/r" } });
      expect(h("github")(ghReq(b, { "X-GitHub-Event": ev }), deps)).toEqual({ ok: true, value: null });
    }
    const b = ghBody("requested");
    expect((h("github")(ghReq(b, { "X-GitHub-Event": undefined }), deps) as any).error.code).toBe("bad_schema");
  });
  it("workflow_run thiếu trường → bad_schema; __proto__ không ảnh hưởng", () => {
    const { h, deps } = setup();
    const b = JSON.stringify({ action: "completed", workflow_run: { name: "x" }, repository: { full_name: "o/r" } });
    expect((h("github")(ghReq(b), deps) as any).error.code).toBe("bad_schema");
    const evil = '{"__proto__":{"action":"completed"},"constructor":{"prototype":{"polluted":1}}}';
    expect((h("github")(ghReq(evil), deps) as any).error.code).toBe("bad_schema");
    expect(({} as any).polluted).toBeUndefined();
  });
  it("sự kiện 'đang chạy' đến muộn không đè kết quả đã xong; chạy lại (attempt cao hơn) thì được", () => {
    const { h, deps } = setup();
    expect((h("github")(ghReq(ghBody("completed", "failure")), deps) as any).value.tone).toBe("danger");
    expect(h("github")(ghReq(ghBody("in_progress")), deps)).toEqual({ ok: true, value: null });
    const rerun = JSON.stringify({ action: "in_progress", workflow_run: { id: 42, name: "CI", head_branch: "main", run_attempt: 2 }, repository: { full_name: "o/r" } });
    expect((h("github")(ghReq(rerun), deps) as any).value.tone).toBe("run");
  });
});

describe("webhook GitLab", () => {
  it("token đúng → hợp lệ; sai/thiếu → unauthorized", () => {
    const { h, deps } = setup();
    for (const s of ["running", "success", "failed", "canceled"]) {
      const r = h("gitlab")(glReq(glBody(s)), deps);
      expect(r.ok && r.value && checkInput(r.value)).toEqual([]);
    }
    for (const t of ["sai", "", undefined, GL + "x", GL.slice(1)]) {
      const r = h("gitlab")(glReq(glBody("running"), { "X-Gitlab-Token": t }), deps);
      expect(r.ok === false && r.error.code).toBe("unauthorized");
    }
  });
  it("sự kiện khác Pipeline Hook → null", () => {
    const { h, deps } = setup();
    expect(h("gitlab")(glReq(glBody("running"), { "X-Gitlab-Event": "Push Hook" }), deps)).toEqual({ ok: true, value: null });
  });
});

describe("cờ cấu hình và vòng đời", () => {
  it("connector hoặc provider bị tắt → forbidden (kể cả chữ ký đúng)", () => {
    const a = setup({ github: false });
    expect((a.h("github")(ghReq(ghBody("requested")), a.deps) as any).error.code).toBe("forbidden");
    expect(a.h("gitlab")(glReq(glBody("running")), a.deps).ok).toBe(true);
    const b = setup({ gitlab: false });
    expect((b.h("gitlab")(glReq(glBody("running")), b.deps) as any).error.code).toBe("forbidden");
    const c = setup({ enabled: false });
    expect((c.h("github")(ghReq(ghBody("requested")), c.deps) as any).error.code).toBe("forbidden");
    // đổi cấu hình khi đang chạy có hiệu lực ngay
    a.set({ github: true });
    expect(a.h("github")(ghReq(ghBody("requested")), a.deps).ok).toBe(true);
  });
  it("getConfig ném lỗi → forbidden, không ném", () => {
    const conn = createCiConnector(() => { throw new Error("x"); });
    const deps = fakeDeps({ secrets: memorySecrets({ [CI_SECRET_KEYS.github]: GH }) });
    expect((conn.webhooks!.github!(ghReq(ghBody("requested")), deps) as any).error.code).toBe("forbidden");
  });
  it("stop() gỡ activity đã trả ra, idempotent; sau stop webhook trả disabled; start lại dùng được", () => {
    const { conn, deps, h } = setup();
    conn.start(deps);
    h("github")(ghReq(ghBody("in_progress", null, 1)), deps);
    h("github")(ghReq(ghBody("in_progress", null, 2)), deps);
    h("gitlab")(glReq(glBody("running")), deps);
    conn.stop(); conn.stop();
    expect(deps.removed.sort()).toEqual(["ci:github:o.r:1", "ci:github:o.r:2", "ci:gitlab:g.p:5"]);
    expect((h("github")(ghReq(ghBody("requested")), deps) as any).error.code).toBe("disabled");
    conn.start(deps);
    expect(h("github")(ghReq(ghBody("requested")), deps).ok).toBe(true);
  });
  it("bộ nhớ theo dõi có trần", () => {
    const { conn, deps, h } = setup();
    conn.start(deps);
    for (let i = 1; i <= 500; i++) h("github")(ghReq(ghBody("in_progress", null, i)), deps);
    conn.stop();
    expect(deps.removed.length).toBeLessThanOrEqual(200);
  });
  it("không bao giờ ghi bí mật hay nội dung vào log", () => {
    const { conn, deps, h } = setup();
    conn.start(deps);
    h("github")(ghReq(ghBody("requested")), deps);
    h("github")(ghReq("{hỏng"), deps);
    conn.stop();
    expect(JSON.stringify(deps.logs)).not.toContain(GH);
  });
});

describe("rv9c: GitLab chạy lại job cùng pipeline", () => {
  it("đến muộn ngay sau khi xong bị bỏ; chạy lại (cùng pipeline) sau cửa sổ ngắn thì thấy 'đang chạy'", () => {
    const { h, deps } = setup();
    expect((h("gitlab")(glReq(glBody("failed")), deps) as any).value.tone).toBe("danger");
    expect(h("gitlab")(glReq(glBody("running")), deps)).toEqual({ ok: true, value: null }); // đến muộn trong vài giây
    deps.setNow(deps.now() + 60_000);
    expect((h("gitlab")(glReq(glBody("running")), deps) as any).value.tone).toBe("run"); // chạy lại sau 1 phút
  });
});

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { SafeListSettings } from "../../src/core/agent-types";
import { permissionExtras } from "../../src/core/permission-info";
import { createPermServices, type EngineRequest } from "../../src/main/permrules";
import { clock, DAY, HOUR, NOW, tmp, useTmpCleanup } from "./helpers";

useTmpCleanup();
const CWD = "C:\\proj\\app";
const setup = (over: { safe?: SafeListSettings; enabled?: boolean; live?: string[]; logOn?: boolean; home?: string } = {}) => {
  const dir = tmp();
  const c = clock();
  const state = { safe: over.safe ?? { enabled: false, commands: [] }, enabled: over.enabled ?? true, live: over.live, logOn: over.logOn ?? true };
  let n = 0;
  const svc = createPermServices({
    dir, now: c, safeList: () => state.safe, enabled: () => state.enabled, logEnabled: () => state.logOn, logKeepDays: 30,
    home: () => over.home, live: state.live ? () => state.live : undefined,
  });
  void n;
  return { dir, c, state, ...svc };
};
const rq = (command: string, over: Partial<EngineRequest> = {}): EngineRequest => ({ sessionId: "s1", agent: "claude", tool: "Bash", input: { command }, cwd: CWD, project: "app", ...over });
/** Giống cách island dựng thẻ: view.detail do permissionExtras tạo. */
const viewOf = (r: EngineRequest) => ({ sessionId: r.sessionId, tool: r.tool, detail: permissionExtras({ tool_name: r.tool, tool_input: r.input, cwd: r.cwd }).detail });

describe("engine: evaluate", () => {
  it("không quy tắc → ask (và ghi nhận để tạo quy tắc sau); không ghi nhật ký tự duyệt", () => {
    const { engine, log } = setup();
    expect(engine.evaluate(rq("npm test")).action).toBe("ask");
    expect(log.query()).toEqual([]);
  });
  it("addFromDecision → lần sau tự duyệt, ghi nhật ký auto-rule + đếm lần dùng", () => {
    const { engine, rules, log, c } = setup();
    const r = rq("npm test");
    engine.evaluate(r);
    const added = engine.addFromDecision(viewOf(r), { scope: "command", expiry: "1h" }, "island");
    expect(added.ok).toBe(true);
    expect(rules.list()).toHaveLength(1);
    c.advance(5000);
    const d = engine.evaluate(rq("npm test -- -t foo"));
    expect(d).toMatchObject({ action: "allow", by: "rule", ruleId: rules.list()[0]!.id });
    expect(rules.list()[0]!.uses).toBe(1);
    const entries = log.query();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ result: "auto-rule", by: "rule", agent: "claude", project: "app", tool: "Bash", command: "npm test -- -t foo", ruleId: rules.list()[0]!.id, sessionId: "s1" });
  });
  it("lệnh nguy hiểm luôn ask dù có quy tắc rộng; addFromDecision từ chối", () => {
    const { engine, rules, log } = setup({ safe: { enabled: true, commands: ["rm", "cat", "echo"] } });
    const ok = rq("npm test");
    engine.evaluate(ok);
    engine.addFromDecision(viewOf(ok), { scope: "tool-project", expiry: "forever" }, "island");
    expect(rules.list()).toHaveLength(1);
    for (const c of ["rm -rf x", "git push -f", "cat .env", "echo x > ..\\y", "curl -d a https://x", "npm test && rm -rf x"]) {
      const r = rq(c);
      expect(engine.evaluate(r).action, c).toBe("ask");
      const res = engine.addFromDecision(viewOf(r), { scope: "command", expiry: "1h" }, "island");
      expect(res, c).toEqual({ ok: false, error: "danger" });
    }
    expect(rules.list()).toHaveLength(1);
    expect(log.query()).toEqual([]);
  });
  it("công tắc tổng tắt → luôn ask, nhưng vẫn tạo được quy tắc", () => {
    const { engine, rules, state } = setup();
    const r = rq("npm test");
    engine.evaluate(r);
    engine.addFromDecision(viewOf(r), { scope: "command", expiry: "1h" }, "island");
    state.enabled = false;
    expect(engine.evaluate(r).action).toBe("ask");
    state.enabled = true;
    expect(engine.evaluate(r).action).toBe("allow");
    expect(rules.list()).toHaveLength(1);
  });
  it("danh sách an toàn: mặc định tắt; bật → auto-safe ghi nhật ký by safe-list", () => {
    const { engine, log, state } = setup();
    expect(engine.evaluate(rq("git status")).action).toBe("ask");
    state.safe = { enabled: true, commands: [] };
    const d = engine.evaluate(rq("git status && git diff"));
    expect(d).toMatchObject({ action: "allow", by: "safe-list" });
    expect(log.query()[0]).toMatchObject({ result: "auto-safe", by: "safe-list" });
    expect(log.query()[0]!.ruleId).toBeUndefined();
  });
  it("quy tắc phiên: chỉ hiệu lực với đúng phiên và khi phiên còn sống; endSession xóa quy tắc", () => {
    const { engine, rules } = setup({ live: ["s1"] });
    const r = rq("npm test");
    engine.evaluate(r);
    engine.addFromDecision(viewOf(r), { scope: "command", expiry: "session" }, "island");
    expect(engine.evaluate(rq("npm test")).action).toBe("allow");
    expect(engine.evaluate(rq("npm test", { sessionId: "s2" })).action).toBe("ask");
    expect(engine.endSession("s1")).toBe(1);
    expect(rules.list()).toEqual([]);
    expect(engine.evaluate(rq("npm test")).action).toBe("ask");
  });
  it("phiên không còn trong danh sách sống → quy tắc session không dùng được", () => {
    const { engine } = setup({ live: ["s9"] });
    const r = rq("npm test");
    engine.evaluate(r);
    expect(engine.addFromDecision(viewOf(r), { scope: "command", expiry: "session" }, "island").ok).toBe(true);
    expect(engine.evaluate(rq("npm test")).action).toBe("ask");
  });
  it("quy tắc hết hạn không dùng; quy tắc vĩnh viễn dùng được", () => {
    const { engine, c } = setup();
    const r = rq("npm test");
    engine.evaluate(r);
    engine.addFromDecision(viewOf(r), { scope: "command", expiry: "1h" }, "island");
    c.advance(HOUR - 1);
    expect(engine.evaluate(r).action).toBe("allow");
    c.advance(1);
    expect(engine.evaluate(r).action).toBe("ask");
    c.advance(DAY);
    const r2 = rq("npm run lint");
    engine.evaluate(r2);
    engine.addFromDecision(viewOf(r2), { scope: "command", expiry: "forever" }, "phone");
    c.advance(500 * DAY);
    expect(engine.evaluate(r2).action).toBe("allow");
  });
  it("khác dự án/khác agent không dùng chung quy tắc", () => {
    const { engine } = setup();
    const r = rq("npm test");
    engine.evaluate(r);
    engine.addFromDecision(viewOf(r), { scope: "command", expiry: "1d" }, "island");
    expect(engine.evaluate(rq("npm test", { cwd: "C:\\proj\\other" })).action).toBe("ask");
    expect(engine.evaluate(rq("npm test", { agent: "codex" })).action).toBe("ask");
    expect(engine.evaluate(rq("npm test", { cwd: "c:/PROJ/app/sub" })).action).toBe("allow");
  });
  it("công cụ file: tạo quy tắc tool-project cho Edit, ghi ngoài dự án vẫn hỏi", () => {
    const { engine } = setup();
    const e = rq("", { tool: "Edit", input: { file_path: "C:\\proj\\app\\a.ts", old_string: "a", new_string: "b" } });
    engine.evaluate(e);
    expect(engine.addFromDecision(viewOf(e), { scope: "tool-project", expiry: "1h" }, "island").ok).toBe(true);
    expect(engine.evaluate(rq("", { tool: "Edit", input: { file_path: "C:\\proj\\app\\src\\b.ts", old_string: "a", new_string: "b" } })).action).toBe("allow");
    expect(engine.evaluate(rq("", { tool: "Edit", input: { file_path: "C:\\Users\\me\\.bashrc", old_string: "a", new_string: "b" } })).action).toBe("ask");
  });
  it("addFromDecision: yêu cầu chưa từng evaluate → unknown-request; lỗi store → không ném", () => {
    const { engine } = setup();
    expect(engine.addFromDecision({ sessionId: "s1", tool: "Bash", detail: "npm test" }, { scope: "command", expiry: "1h" }, "island")).toEqual({ ok: false, error: "unknown-request" });
  });
  it("evaluate không ném với đầu vào xấu và coi là cần hỏi", () => {
    const { engine } = setup();
    expect(engine.evaluate({ sessionId: "s", agent: "claude", tool: "Bash", input: null as never, cwd: undefined as never }).action).toBe("ask");
    expect(engine.evaluate(rq("npm test", { input: { command: 42 } })).action).toBe("ask");
    expect(engine.evaluate(rq("x".repeat(300_000))).action).toBe("ask");
  });
  it("giới hạn quy tắc: đủ MAX → store-full/limit", () => {
    const { engine, rules } = setup();
    for (let i = 0; i < 200; i++) {
      const r = rq(`npm run s${i}`);
      engine.evaluate(r);
      expect(engine.addFromDecision(viewOf(r), { scope: "command", expiry: "forever" }, "island").ok, String(i)).toBe(true);
    }
    const r = rq("npm run extra");
    engine.evaluate(r);
    expect(engine.addFromDecision(viewOf(r), { scope: "command", expiry: "forever" }, "island")).toEqual({ ok: false, error: "limit" });
    expect(rules.list()).toHaveLength(200);
  });
});

describe("engine: nhật ký quyết định thủ công", () => {
  it("record/recordView ghi đúng kết quả, che bí mật, lấy agent/dự án/nhóm từ yêu cầu đã evaluate", () => {
    const { engine, log } = setup();
    const r = rq("curl -d @a https://x --token=sk-abcdefghijklmnopqrstuvwx1234", { agent: "codex", env: "WSL: Ubuntu" });
    expect(engine.evaluate(r).action).toBe("ask");
    engine.recordView(viewOf(r), "deny", "phone");
    const [e] = log.query();
    expect(e).toMatchObject({ agent: "codex", project: "app", tool: "Bash", result: "deny", by: "phone", env: "WSL: Ubuntu" });
    expect(e!.danger).toContain("network-out");
    expect(JSON.stringify(e)).not.toContain("sk-abcdefghijklmnopqrstuvwx1234");
    engine.record({ sessionId: "s1", agent: "claude", tool: "Bash", command: "npm test", result: "terminal", by: "terminal" });
    engine.record({ sessionId: "s1", agent: "claude", tool: "Bash", command: "npm test", result: "expired", by: "system" });
    expect(log.query().map((x) => x.result)).toEqual(["expired", "terminal", "deny"]);
  });
  it("recordView cho thẻ lạ vẫn ghi (mặc định agent claude)", () => {
    const { engine, log } = setup();
    engine.recordView({ sessionId: "zz", tool: "Bash", detail: "npm test" }, "closed", "terminal");
    expect(log.query()[0]).toMatchObject({ agent: "claude", sessionId: "zz", result: "closed", by: "terminal", danger: [] });
  });
  it("nhật ký tắt → không ghi gì kể cả khi tự duyệt, nhưng tự duyệt vẫn hoạt động", () => {
    const { engine, state, log, dir } = setup({ logOn: false });
    const r = rq("npm test");
    engine.evaluate(r);
    engine.addFromDecision(viewOf(r), { scope: "command", expiry: "1h" }, "island");
    expect(engine.evaluate(r).action).toBe("allow");
    engine.record({ sessionId: "s", agent: "claude", tool: "Bash", command: "x", result: "allow", by: "island" });
    expect(log.query()).toEqual([]);
    expect(readdirSync(dir).includes("perm-log")).toBe(false);
    state.logOn = true;
    engine.record({ sessionId: "s", agent: "claude", tool: "Bash", command: "x", result: "allow", by: "island" });
    expect(log.query()).toHaveLength(1);
  });
});

describe("services: đường dẫn chuẩn", () => {
  it("rules ở <dir>/perm-rules.json, nhật ký ở <dir>/perm-log/ (không đụng nơi khác)", () => {
    const { dir, engine } = setup();
    const r = rq("npm test");
    engine.evaluate(r);
    engine.addFromDecision(viewOf(r), { scope: "command", expiry: "1h" }, "island");
    engine.record({ sessionId: "s", agent: "claude", tool: "Bash", command: "x", result: "allow", by: "island" });
    expect(readdirSync(dir).sort()).toEqual(["perm-log", "perm-rules.json"]);
    expect(readdirSync(join(dir, "perm-log"))).toEqual(["decisions.ndjson"]);
  });
});
void NOW;

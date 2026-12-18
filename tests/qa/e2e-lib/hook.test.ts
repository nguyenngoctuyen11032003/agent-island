import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeHook } from "../../../src/adapters/hooks";
import { makeRng as makePbtRng } from "../_pbt";
// @ts-expect-error script .mjs không có khai báo kiểu
import { ev, envelope, runRealHook, turnScript } from "../../../scripts/e2e/lib/hook.mjs";
// @ts-expect-error script .mjs không có khai báo kiểu
import { makeRng } from "../../../scripts/e2e/lib/rng.mjs";

const ROOT = join(__dirname, "..", "..", "..");
const CWD = "C:\\work\\p";

describe("sự kiện giả đúng định dạng thật (đi qua normalizeHook của app)", () => {
  const cases: Array<[string, Record<string, unknown>, string]> = [
    ["sessionStart", ev.sessionStart("s1", CWD), "session_start"],
    ["prompt", ev.prompt("s1", CWD, "xin chào"), "prompt"],
    ["preTool", ev.preTool("s1", CWD, "Bash", { command: "ls" }, "t1"), "tool_start"],
    ["postTool", ev.postTool("s1", CWD, "Bash", "t1"), "tool_end"],
    ["notification", ev.notification("s1", CWD, "chờ bạn"), "notification"],
    ["stop", ev.stop("s1", CWD, "xong", [{ id: "a1", type: "subagent" }]), "turn_stop"],
    ["subagentStart", ev.subagentStart("s1", CWD, "a1"), "subagent_start"],
    ["subagentStop", ev.subagentStop("s1", CWD, "a1"), "subagent_stop"],
    ["sessionEnd", ev.sessionEnd("s1", CWD), "session_end"],
  ];
  for (const [name, payload, type] of cases) {
    it(`${name} ⇒ ${type}`, () => {
      const e = normalizeHook(envelope(payload));
      expect(e).not.toBeNull();
      expect(e!.type).toBe(type);
      expect(e!.sessionId).toBe("s1");
      expect(e!.cwd).toBe(CWD);
    });
  }
  it("yêu cầu quyền là PermissionRequest hợp lệ (đi đường /permission, tên công cụ + đầu vào giữ nguyên)", () => {
    const p = ev.permission("s1", CWD, "Bash", { command: "npm test" });
    expect(p).toMatchObject({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "npm test" }, session_id: "s1" });
  });
  it("kịch bản một lượt: luôn mở đầu bằng prompt, kết thúc bằng Stop, mọi bước đều chuẩn hóa được; cặp Pre/Post cùng tool_use_id", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const r = makeRng(seed);
      const steps = turnScript("s9", CWD, seed, r.next);
      expect(steps[0].hook_event_name).toBe("UserPromptSubmit");
      expect(steps.at(-1).hook_event_name).toBe("Stop");
      const pre = steps.filter((s: { hook_event_name: string }) => s.hook_event_name === "PreToolUse").map((s: { tool_use_id: string }) => s.tool_use_id);
      const post = steps.filter((s: { hook_event_name: string }) => s.hook_event_name === "PostToolUse").map((s: { tool_use_id: string }) => s.tool_use_id);
      expect(post).toEqual(pre);
      for (const s of steps) expect(normalizeHook(envelope(s))).not.toBeNull();
    }
  });
  it("xác định: cùng hạt ⇒ cùng kịch bản", () => {
    const a = turnScript("s", CWD, 3, makeRng(42).next), b = turnScript("s", CWD, 3, makeRng(42).next);
    expect(a).toEqual(b);
  });
  it("makeRng của script trùng thuật toán với _pbt (cùng hạt ⇒ cùng dãy)", () => {
    const a = makeRng(777), b = makePbtRng(777);
    for (let i = 0; i < 50; i++) expect(a.next()).toBe(b.next());
  });
});

describe("phong bì giả khớp phong bì do hook/hook.js THẬT gửi", () => {
  it("cùng tập khóa + giá trị cố định; token qua đầu đề x-agent-island-token", async () => {
    const home = mkdtempSync(join(tmpdir(), "ai-e2e-unit-hook-"));
    const got: { headers: IncomingMessage["headers"]; body: Record<string, unknown>; path: string }[] = [];
    const srv = createServer((req, res) => {
      let b = ""; req.on("data", (c) => (b += c));
      req.on("end", () => { got.push({ headers: req.headers, body: JSON.parse(b), path: req.url ?? "" }); res.statusCode = 200; res.end("{}"); });
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const port = (srv.address() as { port: number }).port;
    try {
      writeFileSync(join(home, "config.json"), JSON.stringify({ port }));
      writeFileSync(join(home, "token"), "tok-thu-nghiem-khong-phai-khoa-that");
      const payload = ev.prompt("s1", CWD, "hi");
      const r = await runRealHook({ root: ROOT, home, payload });
      expect(r.code).toBe(0);
      expect(got).toHaveLength(1);
      expect(got[0].path).toBe("/event");
      expect(got[0].headers["x-agent-island-token"]).toBe("tok-thu-nghiem-khong-phai-khoa-that");
      const real = got[0].body, fake = envelope(payload) as Record<string, unknown>;
      expect(real.v).toBe(fake.v);
      expect(real.payload).toEqual(fake.payload);
      // hook thật có thể bỏ khóa undefined (claudePid khi không có CLAUDE_PID): mọi khóa của hook thật phải có trong bản giả.
      for (const k of Object.keys(real)) expect(Object.keys(fake), `khóa ${k}`).toContain(k);
      // env: hook thật bỏ khóa không có giá trị (entrypoint/termProgram khi biến môi trường vắng).
      for (const k of Object.keys(real.env as object)) expect(Object.keys(fake.env as object), `env.${k}`).toContain(k);
    } finally { srv.close(); rmSync(home, { recursive: true, force: true }); }
  }, 20000);
});

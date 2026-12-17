import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { StreamEvent } from "../../src/core/provider-types";
import type { Resolved } from "../../src/main/providers/binary";
import type { CliDeps, ExecResult } from "../../src/main/providers/cli-base";
import { createClaudeProvider, type ProviderCtx } from "../../src/main/providers/claude-cli";
import { ASSISTANT_DEFAULTS } from "../../src/main/settings-fragments/assistant";

/**
 * Phản hồi nhanh: sau khi im lặng quá 60 s, lượt hỏi kế tiếp KHÔNG phải chờ dò lại CLI (hai lần chạy `--version` / trạng thái đăng nhập);
 * kết quả cũ (đã cài, đã đăng nhập) được dùng ngay và làm mới ở nền. Cache xấu (chưa cài / chưa đăng nhập) vẫn dò lại ngay.
 */
const tmp = mkdtempSync(join(tmpdir(), "prov-fast-"));
const ctx: ProviderCtx = { settings: () => ({ ...ASSISTANT_DEFAULTS, web: false }), cwd: () => tmp };
const bin: Resolved = { exe: process.execPath, prefixArgs: [join(__dirname, "fake-cli.cjs")], env: { FAKE_FIXTURE: join(__dirname, "fixtures", "claude-ok.ndjson") }, via: "custom" };
const req = () => ({ convId: "c", messages: [{ role: "user" as const, content: "hi" }], model: "haiku", system: "S", signal: new AbortController().signal });
async function collect(it: AsyncIterable<StreamEvent>) { const out: StreamEvent[] = []; for await (const e of it) out.push(e); return out; }

describe("Detector.getFast (stale-while-revalidate)", () => {
  it("quá hạn 60 s nhưng bản dò tốt → chạy ngay, dò lại ở nền", async () => {
    let now = 1_000_000;
    const probes: Array<() => void> = [];
    const execs: string[] = [];
    const exec = (_e: string, a: string[]): Promise<ExecResult> => {
      execs.push(a.includes("--version") ? "version" : "login");
      if (probes.length === 0 && execs.length <= 2) return Promise.resolve(a.includes("--version") ? { code: 0, out: "2.1.348" } : { code: 0, out: '{"loggedIn":true}' });
      return new Promise((res) => probes.push(() => res(a.includes("--version") ? { code: 0, out: "2.1.349" } : { code: 0, out: '{"loggedIn":true}' })));
    };
    const deps: CliDeps = { find: async () => bin, exec, now: () => now };
    const p = createClaudeProvider(ctx, deps);

    expect((await collect(p.run(req()))).at(-1)).toMatchObject({ t: "done" });
    expect(execs).toHaveLength(2);                 // lần đầu: dò (version + login)

    now += 61_000;                                  // cache quá hạn
    const evs = await collect(p.run(req()));       // dò lại bị TREO (chưa giải phóng) mà lượt hỏi vẫn xong
    expect(evs.at(-1)).toMatchObject({ t: "done" });
    expect(execs.length).toBeGreaterThanOrEqual(3); // đã bắt đầu dò lại ở nền
    probes.forEach((f) => f());
    await new Promise((r) => setTimeout(r, 20));
    expect((await p.detect()).version).toBe("2.1.349"); // kết quả làm mới đã vào cache
  });
  it("bản dò xấu (chưa đăng nhập) quá hạn → dò lại ĐỒNG BỘ (không dùng cache xấu)", async () => {
    let now = 5_000_000, loggedIn = false;
    const deps: CliDeps = { find: async () => bin, exec: async (_e, a) => (a.includes("--version") ? { code: 0, out: "1.0.0" } : { code: loggedIn ? 0 : 1, out: `{"loggedIn": ${loggedIn}}` }), now: () => now };
    const p = createClaudeProvider(ctx, deps);
    expect((await collect(p.run(req())))[0]).toMatchObject({ t: "error", code: "not_logged_in" });
    loggedIn = true; now += 61_000;
    expect((await collect(p.run(req()))).at(-1)).toMatchObject({ t: "done" });
  });
  it("trong 60 s dùng cache, không dò thêm", async () => {
    let n = 0;
    const deps: CliDeps = { find: async () => bin, exec: async (_e, a) => { n++; return a.includes("--version") ? { code: 0, out: "1.0.0" } : { code: 0, out: '{"loggedIn":true}' }; }, now: () => 10 };
    const p = createClaudeProvider(ctx, deps);
    await collect(p.run(req())); await collect(p.run(req()));
    expect(n).toBe(2);
  });
});

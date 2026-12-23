#!/usr/bin/env node
// Đo thời gian từ lúc GỬI tới CHỮ ĐẦU TIÊN của trợ lý, qua đúng provider của app nhưng với CLI GIẢ có độ trễ cố định (không gọi mô hình, không tốn token).
// Số đo là phần app gây ra (khởi động lại, chờ nối tiếp), so được trước/sau vì độ trễ của CLI giả không đổi.
//
//   node scripts/assistant-latency.mjs [--runs 5] [--startup 1500] [--first 300] [--thread 700] [--typing 2500] [--json <tệp>]
import { build } from "esbuild";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const RUNS = Number(arg("runs", 5)), STARTUP = arg("startup", "1500"), FIRST = arg("first", "300"), THREAD = arg("thread", "700"), TYPING = Number(arg("typing", 2500));
const dir = mkdtempSync(join(tmpdir(), "ai-lat-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

const out = join(dir, "providers.mjs");
await build({ stdin: { contents: `export * from "./src/main/providers/claude-cli"; export * from "./src/main/providers/codex-cli";`, resolveDir: ROOT, loader: "ts" }, bundle: true, platform: "node", format: "esm", outfile: out, logLevel: "error", external: ["electron"], banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` } });
const { createClaudeProvider, createCodexProvider } = await import(pathToFileURL(out).href);

const settings = () => ({ timeoutSec: 60, web: false, claudePath: "", codexPath: "", models: {}, modelOverrides: { claude: [], codex: [] }, customModels: [] });
const ctx = { settings, cwd: () => dir };
const fake = (file, env) => async () => ({ exe: process.execPath, prefixArgs: [join(ROOT, "tests", "providers", file)], env });
const make = {
  claude: () => createClaudeProvider(ctx, { find: fake("fake-live-cli.cjs", { FAKE_STARTUP_MS: STARTUP, FAKE_FIRST_TOKEN_MS: FIRST }), exec: async (_e, a) => (a.includes("--version") ? { code: 0, out: "2.1.354" } : { code: 0, out: '{"loggedIn":true}' }) }),
  codex: () => createCodexProvider(ctx, { find: fake("fake-codex-server.cjs", { FAKE_SLOW: STARTUP, FAKE_THREAD_MS: THREAD, FAKE_FIRST_TOKEN_MS: FIRST }), exec: async (_e, a) => ({ code: 0, out: a.includes("--version") ? "codex-cli 0.166.0" : "Logged in using ChatGPT" }), readCache: () => [], hasRules: () => false }),
};
const CASES = ["câu đầu, vừa gõ vừa khởi động trước", "câu tiếp theo trong cùng cuộc", "cuộc trò chuyện MỚI sau cuộc cũ", "quay lại cuộc trò chuyện cũ"];

async function once(id) {
  const p = make[id]();
  const talk = { a: [], b: [] };
  const ask = async (conv, q, typing = TYPING) => {
    const old = talk[conv];
    // Người dùng bắt đầu gõ → app khởi động trước; gõ xong mới gửi.
    void p.warm({ live: "text", system: "S", ...(old.length ? { convId: conv } : {}) });
    await sleep(typing);
    const messages = [...old, { role: "user", content: q }], t0 = performance.now();
    let first = 0, text = "";
    for await (const e of p.run({ convId: conv, model: "", system: "S", live: "text", signal: new AbortController().signal, messages })) {
      if (e.t === "delta") { first ||= performance.now() - t0; text += e.text; }
      if (e.t === "error") throw new Error(`${id}: ${e.code} ${e.message}`);
    }
    talk[conv] = [...messages, { role: "assistant", content: text }];
    return first;
  };
  try { return [await ask("a", "một"), await ask("a", "hai", 300), await ask("b", "ba"), await ask("a", "bốn")]; } finally { p.endLive?.(true); }
}

const result = {};
for (const id of ["claude", "codex"]) {
  const rows = [];
  for (let i = 0; i < RUNS; i++) rows.push(await once(id));
  result[id] = CASES.map((name, i) => ({ name, p50: Math.round(mid(rows.map((r) => r[i]))), max: Math.round(Math.max(...rows.map((r) => r[i]))) }));
  console.log(`\n${id} (CLI giả: khởi động ${STARTUP} ms, chữ đầu ${FIRST} ms${id === "codex" ? `, mở thread ${THREAD} ms` : ""}; gõ ${TYPING} ms; ${RUNS} lần)`);
  for (const r of result[id]) console.log(`  ${r.name.padEnd(40)} p50 ${String(r.p50).padStart(5)} ms   lớn nhất ${String(r.max).padStart(5)} ms`);
}
if (arg("json", "")) writeFileSync(arg("json", ""), JSON.stringify(result, null, 2));
await sleep(200);
try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows còn giữ tệp tạm */ }
process.exit(0);

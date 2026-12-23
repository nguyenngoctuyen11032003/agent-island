#!/usr/bin/env node
// Đo thời gian từ lúc GỬI tới CHỮ ĐẦU và tới CÂU ĐẦU ĐỦ ĐỂ ĐỌC TO của trợ lý, đi qua đúng đường của app (ChatController → assistant → provider)
// nhưng với CLI GIẢ có độ trễ cố định (không gọi mô hình, không tốn token). Số đo là phần app gây ra, so được trước/sau vì độ trễ CLI giả không đổi.
//
//   node scripts/assistant-latency.mjs [--runs 3] [--startup 1500] [--first 300] [--thread 700] [--status 900] [--typing 2500] [--root <mã nguồn cần đo>] [--json <tệp>]
//
// --root: đo mã của một thư mục khác (ví dụ bản main) bằng cùng script và cùng CLI giả.
import { build } from "esbuild";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = arg("root", HERE);
const RUNS = Number(arg("runs", 3)), STARTUP = arg("startup", "1500"), FIRST = arg("first", "300"), THREAD = arg("thread", "700"), STATUS = Number(arg("status", 900)), TYPING = Number(arg("typing", 2500));
const dir = mkdtempSync(join(tmpdir(), "ai-lat-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

const SRC = `export { createClaudeProvider } from "./src/main/providers/claude-cli"; export { createCodexProvider } from "./src/main/providers/codex-cli";
export { ChatController } from "./src/main/chat-controller"; export { ChatStore } from "./src/main/chat-store"; export { createAssistant } from "./src/main/modules/assistant";
export { ProviderRegistry } from "./src/main/providers/registry"; export { initProviders } from "./src/main/providers/runtime"; export { ASSISTANT_DEFAULTS } from "./src/main/settings-fragments/assistant";
export { SentenceChunker, FIRST_CHUNK_MIN } from "./src/core/speech";`;
const out = join(dir, "app.mjs");
await build({
  stdin: { contents: SRC, resolveDir: ROOT, loader: "ts" }, bundle: true, platform: "node", format: "esm", outfile: out, logLevel: "error",
  banner: { js: `import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);` },
  plugins: [{ name: "no-electron", setup(b) { b.onResolve({ filter: /^electron$/ }, () => ({ path: "electron", namespace: "stub" })); b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "module.exports = new Proxy({}, { get: () => ({}) });", loader: "js" })); } }],
});
const app = await import(pathToFileURL(out).href);

const REPLY = "Được rồi, mình giải thích ngắn gọn thế này nhé. Phần còn lại thì đơn giản hơn nhiều.";
const settings = { assistantWeb: false, assistantModel: "", assistantProvider: "cli", assistantDailyTokens: 0, assistantWithAgents: false, modules: {}, features: { assistant: { ...app.ASSISTANT_DEFAULTS } } };
const fake = (file, env) => async () => ({ exe: process.execPath, prefixArgs: [join(HERE, "tests", "providers", file)], env });
const CASES = ["câu đầu, vừa gõ vừa dựng sẵn", "câu tiếp theo trong cùng cuộc", "cuộc trò chuyện MỚI sau cuộc cũ", "quay lại cuộc trò chuyện cũ", "sau câu trả lời chỉ có thẻ hành động", "quay lại sau 5 phút im lặng"];

async function once(id) {
  let shift = 0;
  const ctx = { settings: () => ({ timeoutSec: 60, web: false, claudePath: "", codexPath: "", models: {}, modelOverrides: { claude: [], codex: [] }, customModels: [] }), cwd: () => dir };
  // Mỗi lần chạy CLI để hỏi phiên bản / trạng thái đăng nhập tốn STATUS ms.
  const exec = async (_e, a) => { await sleep(STATUS); return { code: 0, out: a.includes("--version") ? (id === "claude" ? "2.1.354" : "codex-cli 0.166.0") : id === "claude" ? '{"loggedIn":true}' : "Logged in using ChatGPT" }; };
  const now = () => Date.now() + shift;
  const p = id === "claude"
    ? app.createClaudeProvider(ctx, { now, exec, find: fake("fake-live-cli.cjs", { FAKE_STARTUP_MS: STARTUP, FAKE_FIRST_TOKEN_MS: FIRST, FAKE_REPLY: REPLY, FAKE_DELAY: "40" }) })
    : app.createCodexProvider(ctx, { now, exec, find: fake("fake-codex-server.cjs", { FAKE_SLOW: STARTUP, FAKE_THREAD_MS: THREAD, FAKE_FIRST_TOKEN_MS: FIRST }), readCache: () => [], hasRules: () => false });
  const a = app.createAssistant(() => undefined, () => [], () => settings);
  app.initProviders(() => settings, { registry: new app.ProviderRegistry({ claude: p, codex: p }) });
  let seen = () => {};
  const c = new app.ChatController({ store: new app.ChatStore(), projects: () => [], emit: () => undefined, preview: () => undefined, runAction: async () => ({ ok: true }), autoAct: () => true, converse: a.converse, warmLive: a.warmLive, emitStream: (e) => seen(e) });
  const say = async (conv, q, typing = TYPING) => {
    // Người dùng bắt đầu gõ → app dựng sẵn; gõ xong mới gửi.
    void c.warmLive({ mode: "text", provider: id, ...(conv ? { convId: conv } : {}) });
    await sleep(typing);
    const chunk = new app.SentenceChunker(24, 120, app.FIRST_CHUNK_MIN, "vi"), t0 = performance.now();
    let text = 0, voice = 0, sent;
    const end = new Promise((resolve, reject) => {
      seen = (e) => {
        if (e.t === "delta") { text ||= performance.now() - t0; if (chunk.push(e.text).length) voice ||= performance.now() - t0; }
        if (e.t === "done") { voice ||= performance.now() - t0; resolve(); }
        if (e.t === "error") reject(new Error(`${id}: ${e.code} ${e.message}`));
      };
    });
    sent = await c.submit(conv, q, "text", { provider: id });
    if (!sent.ok) throw new Error(sent.message);
    await end; while (c.busy) await sleep(2);
    return { conv: sent.convId, r: [text, voice] };
  };
  try {
    const a1 = await say(null, "giải thích giúp mình một"), a2 = await say(a1.conv, "nói rõ hơn đi", 300), b = await say(null, "câu của cuộc khác"), back = await say(a1.conv, "quay lại chuyện lúc nãy");
    await say(a1.conv, "THẺ năm phút", 300);
    const card = await say(a1.conv, "giải thích thêm chút nữa");
    p.endLive?.(true); shift = 5 * 60_000; // tiến trình giữ sống đã tự tắt vì nhàn rỗi, kết quả dò CLI đã quá hạn
    return [a1, a2, b, back, card, await say(a1.conv, "mình quay lại rồi")].map((x) => x.r);
  } finally { p.endLive?.(true); }
}

const result = {};
console.log(`Mã đo: ${ROOT}\nCLI giả: khởi động ${STARTUP} ms, chữ đầu ${FIRST} ms, mở thread Codex ${THREAD} ms, mỗi lần hỏi trạng thái ${STATUS} ms; gõ ${TYPING} ms; ${RUNS} lần, số giữa (ms)`);
for (const id of ["claude", "codex"]) {
  const rows = [];
  for (let i = 0; i < RUNS; i++) rows.push(await once(id));
  result[id] = CASES.map((name, i) => ({ name, text: Math.round(mid(rows.map((r) => r[i][0]))), voice: Math.round(mid(rows.map((r) => r[i][1]))) }));
  console.log(`\n${id}`.padEnd(44) + "chữ đầu   câu đọc đầu");
  for (const r of result[id]) console.log(`  ${r.name.padEnd(40)} ${String(r.text).padStart(6)}   ${String(r.voice).padStart(6)}`);
}
if (arg("json", "")) writeFileSync(arg("json", ""), JSON.stringify(result, null, 2));
await sleep(200);
try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows còn giữ tệp tạm */ }
process.exit(0);

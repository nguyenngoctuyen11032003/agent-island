// E2E 11 (Gói H, h-vfast): đo TTFA (chữ → tiếng đầu tiên) qua renderer THẬT + Piper THẬT, trong app cô lập:
//   - model = Claude CLI GIẢ (trễ cố định, MÔ PHỎNG) — số của nửa model KHÔNG phải số thật (số thật: scripts/voice-latency.mjs --real);
//   - Piper = bản đã cài trên máy, SAO CHÉP (đọc-only từ ~/.agent-island/tts) vào thư mục dữ liệu tạm của app thử;
//   - âm thanh tắt bằng --mute-audio (sự kiện phát vẫn chạy, không ra loa).
// Cần cài giọng đọc trên máy; không có thì bỏ qua. Gửi bằng ô nhập (chế độ văn bản + "đọc to") nên đi đường một-tiến-trình-mỗi-lượt;
// phần persistent đã có e2e s10. Mốc t0 ghi khi bắt đầu gửi, mic không áp dụng ở đây.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, startScenario, sleep } from "../lib/app.mjs";
import { pressKey } from "../lib/cdp.mjs";

const S = await startScenario("s11-voice-ttfa");
const REAL = join(homedir(), ".agent-island", "tts");
if (!existsSync(join(REAL, "piper", "piper.exe"))) await S.skip("chưa cài giọng đọc Piper trên máy này");
const W = mkdtempSync(join(tmpdir(), "ai-vttfa-"));
const TRACE = join(W, "trace.jsonl");
await S.run(async () => {
  const fake = readFileSync(join(ROOT, "tests", "providers", "fake-live-cli.cjs"), "utf8");
  await S.start({
    config: (L) => {
      cpSync(REAL, join(L.home, "tts"), { recursive: true, filter: (src) => !/[\\/]out([\\/]|$)/.test(src) });
      return { speak: true, features: { assistant: { claudePath: join(L.tmp, "fakebin", "claude.cmd") } } };
    },
    files: { "fakebin/claude.cmd": "", "fakebin/node_modules/@anthropic-ai/claude-code/cli.js": fake },
    extraEnv: { FAKE_REPLY: "Được rồi, mình sẽ đặt nhắc lúc ba giờ chiều nhé. Bạn còn cần gì nữa không?", FAKE_DELAY: "30", FAKE_FIRST_TOKEN_MS: "600", AGENT_ISLAND_VOICE_TRACE: TRACE },
    extraArgs: ["--mute-audio"],
  });
  await sleep(3500);
  const snap = await S.snap();
  S.ok("giọng đọc Piper sẵn sàng trong app thử (đã sao chép)", snap.settings.ttsReady === true, String(snap.settings.ttsReady));
  await S.inv("open:tab", "assistant");
  const c = S.c;
  const ready = await S.waitFor(c, "!!document.querySelector('textarea.ai-input')", 15000, "ô nhập").then(() => true, () => false);
  S.ok("ô nhập trợ lý hiện", ready);
  for (let i = 0; i < 4; i++) {
    await c.eval("document.querySelector('textarea.ai-input').focus()");
    await c.eval(`(() => { const ta = document.querySelector('textarea.ai-input'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(`đặt nhắc ba giờ chiều giúp tôi (${i + 1})`)}); ta.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(150);
    await pressKey(c, "Enter");
    await sleep(500);
    const t0 = Date.now();
    let done = false;
    while (Date.now() - t0 < 30_000 && !done) { await sleep(300); done = existsSync(TRACE) && (readFileSync(TRACE, "utf8").match(/"src":"renderer"/g) ?? []).length >= i + 1; if (!done) { const busy = await S.ns("chat", "status"); if (!busy.busy && Date.now() - t0 > 12_000) break; } }
    await sleep(2500); // để câu cuối đọc xong, mốc "mic" không áp dụng nên main tự ghi khi lượt sau bắt đầu
  }
  const lines = existsSync(TRACE) ? readFileSync(TRACE, "utf8").split("\n").filter(Boolean) : [];
  const rend = lines.filter((l) => l.includes('"src":"renderer"'));
  S.ok("có mốc đo phía renderer cho các lượt", rend.length >= 3, `${rend.length} lượt`);
  const first = rend.length ? JSON.parse(rend[0]) : { marks: [] };
  const names = first.marks.map((m) => m[0]);
  S.ok("mốc có đủ t0, streamIn, chunk1, wav, play", ["t0", "streamIn", "chunk1", "wav", "play"].every((n) => names.includes(n)), names.join(","));
  S.ok("không có lỗi JS ở renderer", S.exceptions().length === 0, JSON.stringify(S.exceptions()).slice(0, 300));
  if (process.env.E2E_OUT && existsSync(TRACE)) { const { copyFileSync } = await import("node:fs"); copyFileSync(TRACE, join(process.env.E2E_OUT, "voice-ttfa-trace.jsonl")); }
  console.log("TRACE_FILE=" + TRACE);
});
if (!process.env.E2E_KEEP) try { rmSync(W, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows còn giữ */ }

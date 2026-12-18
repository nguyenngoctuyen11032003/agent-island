#!/usr/bin/env node
// Đo độ trễ ĐƯỜNG ỐNG SAU STT của trò chuyện giọng nói: từ lúc có chữ đến lúc nghe tiếng đầu tiên (TTFA).
//
//   node scripts/voice-latency.mjs --real  [--cold 2] [--turns 2] [--interrupt 1] [--piper 8] [--claude <đường dẫn>] [--piper-dir <thư mục tts>]
//   node scripts/voice-latency.mjs --fake  [--cold 20] [--turns 20] [--fake-startup 1300] [--fake-first 700]
//   node scripts/voice-latency.mjs --trace <tệp.jsonl>     (tóm tắt mốc ghi từ app chạy với AGENT_ISLAND_VOICE_TRACE=<tệp>)
//
// --real: dùng Claude CLI ĐÃ ĐĂNG NHẬP trên máy (gói đăng ký, không API trả tiền). GIỚI HẠN CỨNG tổng ≤ 10 lượt gọi model
//         (cold + turns + interrupt; câu hỏi ngắn); Piper chạy cục bộ nên đo nhiều mẫu tùy ý (không tốn token).
// --fake: CLI giả (tests/providers/fake-live-cli.cjs) với độ trễ cố định = MÔ PHỎNG, không phải số thật của model.
// Không telemetry: tất cả chạy cục bộ, in ra màn hình (và --json <tệp> nếu muốn lưu). Piper chỉ ĐỌC từ ~/.agent-island/tts (không ghi vào đó).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// speech.ts là TypeScript có "parameter property": chạy lại chính mình với bộ chuyển kiểu của Node.
if (!process.execArgv.some((a) => a.includes("transform-types")) && !process.env.VLAT_CHILD) {
  const r = spawnSync(process.execPath, ["--experimental-transform-types", "--no-warnings", fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, VLAT_CHILD: "1" } });
  process.exit(r.status ?? 1);
}

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const arg = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const { SentenceChunker, FIRST_CHUNK_MIN } = await import(pathToFileURL(join(root, "src/core/speech.ts")).href);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();
function stats(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const q = (p) => { const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
  return { n: s.length, p50: q(0.5), p95: q(0.95), min: s[0], max: s[s.length - 1] };
}
const f = (v) => (v === undefined || v === null ? "—" : `${Math.round(v)}`);
const row = (name, st, tag) => console.log(`  ${name.padEnd(46)} n=${String(st?.n ?? 0).padStart(2)}  p50=${f(st?.p50).padStart(5)} ms  p95=${f(st?.p95).padStart(5)} ms  min=${f(st?.min).padStart(5)}  max=${f(st?.max).padStart(5)}  [${tag}]`);

/* ---------- trình đọc dòng NDJSON ---------- */
function lines(child, onLine) {
  let buf = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) onLine(l, now()); } });
}
const DENY = "Bash,Edit,Write,NotebookEdit,Task,Agent,PowerShell,MultiEdit";
const SYS = "Bạn là trợ lý giọng nói, nói tiếng Việt tự nhiên như văn nói, không dùng markdown. Mở đầu bằng một cụm ngắn rồi đi thẳng vào ý.";
// Cùng cờ với src/main/providers/claude-cli.ts (claudeArgs): không công cụ, không MCP, không lưu phiên.
const coldArgs = () => ["-p", "--output-format", "stream-json", "--include-partial-messages", "--verbose", "--no-session-persistence", "--disable-slash-commands", "--strict-mcp-config", "--tools", "", "--disallowedTools", DENY, "--system-prompt", SYS];
const liveArgs = () => [...coldArgs(), "--input-format", "stream-json"];

const FAKE = join(root, "tests", "providers", "fake-live-cli.cjs");
function target() {
  if (flag("fake")) {
    const env = { ...process.env, FAKE_WORDS: "14", FAKE_DELAY: "25", FAKE_STARTUP_MS: arg("fake-startup", "1300"), FAKE_FIRST_TOKEN_MS: arg("fake-first", "700") };
    return { kind: "fake", exe: process.execPath, pre: [FAKE], env, label: "MÔ PHỎNG (CLI giả, trễ cố định)" };
  }
  let exe = arg("claude", "");
  if (!exe) { const w = spawnSync(process.platform === "win32" ? "where.exe" : "which", ["claude"], { encoding: "utf8" }); exe = (w.stdout ?? "").split(/\r?\n/).find(Boolean) ?? ""; }
  return { kind: "real", exe, pre: [], env: { ...process.env, AGENT_ISLAND_INTERNAL: "1", NO_COLOR: "1" }, label: "THẬT (Claude CLI đã đăng nhập)" };
}

/** Phần chữ của một dòng stream-json → text nếu là delta. */
const deltaOf = (l) => { try { const j = JSON.parse(l); const d = j.type === "stream_event" && j.event?.type === "content_block_delta" ? j.event.delta : null; return d?.type === "text_delta" ? d.text : null; } catch { return null; } };
const isResult = (l) => l.startsWith('{"type":"result"');

/** Một lượt kiểu CŨ: mỗi lượt một `claude -p` mới, prompt qua stdin. */
function coldTurn(t, cwd, q) {
  return new Promise((resolve) => {
    const t0 = now();
    const c = spawn(t.exe, [...t.pre, ...(t.kind === "fake" ? ["-p", "--input-format", "stream-json"] : coldArgs())], { cwd, env: t.env, windowsHide: true });
    const tl = { spawn: 0, firstLine: null, deltas: [], result: null };
    lines(c, (l, at) => { tl.firstLine ??= at - t0; const d = deltaOf(l); if (d) tl.deltas.push([at - t0, d]); if (isResult(l)) { tl.result = at - t0; c.stdin.end(); } });
    c.stderr.on("data", () => {});
    c.on("close", () => resolve(tl));
    if (t.kind === "fake") c.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: q } }) + "\n");
    else c.stdin.end(q);
    setTimeout(() => { try { c.kill(); } catch { /* đã thoát */ } resolve(tl); }, 90_000).unref();
  });
}

/** Phiên bền vững kiểu MỚI: một tiến trình stream-json, khởi tạo trước, nhiều lượt. */
async function persistent(t, cwd, qs, interruptQ) {
  const out = { warmMs: null, turns: [], interrupt: null };
  const t0 = now();
  const c = spawn(t.exe, [...t.pre, ...(t.kind === "fake" ? [] : liveArgs())], { cwd, env: t.env, windowsHide: true });
  let cur = null, waitResp = null;
  lines(c, (l, at) => {
    if (l.startsWith('{"type":"control_response"')) { waitResp?.(at); return; }
    if (!cur) return;
    const d = deltaOf(l);
    if (d) { cur.deltas.push([at - cur.t0, d]); cur.onDelta?.(cur); }
    if (isResult(l)) { cur.result = at - cur.t0; cur.done?.(); }
  });
  c.stderr.on("data", () => {});
  const send = (o) => c.stdin.write(JSON.stringify(o) + "\n");
  const init = new Promise((r) => { waitResp = r; });
  send({ type: "control_request", request_id: "i1", request: { subtype: "initialize" } });
  await Promise.race([init, sleep(30_000)]);
  out.warmMs = now() - t0;
  waitResp = null;
  await sleep(1500); // người dùng còn đang chuẩn bị nói: tiến trình đã sẵn sàng khi lượt đầu tới
  const turn = (q, onDelta) => new Promise((resolve) => {
    cur = { t0: now(), deltas: [], result: null, onDelta, done: () => resolve(cur) };
    send({ type: "user", message: { role: "user", content: q } });
    setTimeout(() => resolve(cur), 90_000).unref();
  });
  for (const q of qs) { out.turns.push(await turn(q)); await sleep(400); }
  if (interruptQ) {
    let intAt = 0;
    const tl = await turn(interruptQ, (cu) => {
      if (cu.deltas.length === 2 && !intAt) { intAt = now(); send({ type: "control_request", request_id: "x1", request: { subtype: "interrupt" } }); }
    });
    out.interrupt = { toResultMs: tl.result === null ? null : now() - intAt - 0 , deltas: tl.deltas.length };
    // toResultMs: từ lúc gửi interrupt đến khi CLI báo kết thúc lượt (dòng result)
    out.interrupt.toResultMs = tl.result === null ? null : (tl.t0 + tl.result) - intAt;
  }
  try { c.stdin.end(); } catch { /* đã đóng */ }
  setTimeout(() => { try { c.kill(); } catch { /* đã thoát */ } }, 2000).unref();
  return out;
}

/* ---------- Piper (cục bộ, không tốn token) ---------- */
async function piperBench(dir, reps) {
  const exe = join(dir, "piper", "piper.exe"), model = join(dir, "vi_VN-vais1000-medium.onnx");
  if (!existsSync(exe) || !existsSync(model)) return null;
  const outDir = mkdtempSync(join(tmpdir(), "vlat-piper-"));
  const t0 = now();
  const p = spawn(exe, ["-m", model, "--output_dir", outDir, "--sentence_silence", "0.15", "-q"], { cwd: join(dir, "piper"), windowsHide: true });
  const waiters = [];
  let buf = "";
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) waiters.shift()?.(l); } });
  p.stderr.on("data", () => {}); p.on("error", () => {});
  const synth = (text) => new Promise((resolve) => {
    const s = now();
    waiters.push((path) => { let bytes = 0; try { bytes = readFileSync(path).length; rmSync(path, { force: true }); } catch { /* không đọc được */ } resolve({ ms: now() - s, bytes }); });
    p.stdin.write(text + "\n");
    setTimeout(() => resolve({ ms: NaN, bytes: 0 }), 30_000).unref();
  });
  const res = { cold: null, byText: [] };
  res.cold = (await synth("Xin chào.")).ms; // gồm nạp mô hình lần đầu
  res.coldTotal = now() - t0;
  const texts = ["Được rồi,", "Được rồi, mình sẽ đặt nhắc lúc ba giờ chiều nhé.", "Hà Nội là thủ đô của Việt Nam, nằm ở phía bắc, nổi tiếng với phố cổ, hồ Hoàn Kiếm và ẩm thực đường phố rất đa dạng."];
  await synth("Thử lại một lần nữa."); // làm nóng suy luận
  for (const text of texts) {
    const ms = [];
    for (let i = 0; i < reps; i++) { const r = await synth(text); if (Number.isFinite(r.ms)) ms.push(r.ms); }
    res.byText.push({ text, chars: text.length, st: stats(ms) });
  }
  try { p.kill(); } catch { /* đã thoát */ }
  await sleep(300);
  try { rmSync(outDir, { recursive: true, force: true }); } catch { /* Windows còn giữ tệp */ }
  return res;
}
/** Ước lượng thời gian Piper theo số ký tự: nội suy tuyến tính giữa các điểm p50 đã đo. */
function piperMs(bench, chars) {
  const pts = bench.byText.filter((b) => b.st).map((b) => [b.chars, b.st.p50]).sort((a, b) => a[0] - b[0]);
  if (!pts.length) return 0;
  if (chars <= pts[0][0]) return pts[0][1] * Math.max(0.5, chars / pts[0][0]);
  for (let i = 1; i < pts.length; i++) if (chars <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + ((y1 - y0) * (chars - x0)) / (x1 - x0); }
  const [x0, y0] = pts[pts.length - 2] ?? pts[0], [x1, y1] = pts.at(-1);
  return y1 + ((y1 - y0) * (chars - x1)) / Math.max(1, x1 - x0);
}

/** Mốc t3: thời điểm (ms từ khi gửi) bộ tách câu nhả CÂU ĐẦU, và độ dài câu đó. */
function firstChunk(deltas, mk) {
  const c = mk();
  for (const [t, d] of deltas) { const o = c.push(d); if (o.length) return { t, chars: o[0].length, text: o[0] }; }
  const o = c.flush();
  return o.length ? { t: deltas.at(-1)?.[0] ?? 0, chars: o[0].length, text: o[0] } : null;
}

/* ---------- tóm tắt mốc từ app ---------- */
function summarizeTrace(file) {
  const byId = new Map();
  for (const l of readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean)) {
    let j; try { j = JSON.parse(l.replace(/^\[vlat\]\s*/, "")); } catch { continue; }
    const e = byId.get(j.id) ?? { marks: {}, extra: {} };
    if (j.src === "main") { e.marks[`main.${j.name}`] = j.at; if (j.warm !== undefined) e.extra.warm = j.warm; }
    else if (j.src === "renderer") { for (const [n, at] of j.marks) e.marks[n] = at; for (const k of ["synthMs", "chars"]) if (j[k] !== undefined) e.extra[k] = j[k]; }
    byId.set(j.id, e);
  }
  const seg = (a, b) => [...byId.values()].filter((e) => e.marks[a] !== undefined && e.marks[b] !== undefined).map((e) => e.marks[b] - e.marks[a]);
  console.log(`\nMốc đo từ app (${byId.size} lượt) — ms:`);
  row("t0→main.sent   chữ → lời nhắn giao cho CLI", stats(seg("t0", "main.sent")), "app");
  row("main.sent→main.firstDelta  CLI → token đầu", stats(seg("main.sent", "main.firstDelta")), "app");
  row("main.firstDelta→streamIn  IPC → renderer", stats(seg("main.firstDelta", "streamIn")), "app");
  row("streamIn→chunk1   token đầu → câu đầu đủ đọc", stats(seg("streamIn", "chunk1")), "app");
  row("chunk1→wav        Piper trả WAV câu đầu", stats(seg("chunk1", "wav")), "app");
  row("wav→play          WAV → âm thanh bắt đầu phát", stats(seg("wav", "play")), "app");
  row("t0→play           TTFA (chữ → tiếng đầu tiên)", stats(seg("t0", "play")), "app");
  row("play→mic          bắt đầu phát → mở mic lượt kế", stats(seg("play", "mic")), "app");
}

/* ---------- chương trình chính ---------- */
const traceFile = arg("trace", "");
if (traceFile) { summarizeTrace(traceFile); process.exit(0); }
if (!flag("real") && !flag("fake")) { console.log("Dùng --real, --fake hoặc --trace <tệp>. Xem đầu tệp này."); process.exit(2); }

const t = target();
if (t.kind === "real" && !t.exe) { console.error("Không tìm thấy Claude CLI (--claude <đường dẫn>)."); process.exit(2); }
const nCold = Number(arg("cold", t.kind === "real" ? "2" : "20"));
const nTurns = Number(arg("turns", t.kind === "real" ? "2" : "20"));
const nInt = Number(arg("interrupt", t.kind === "real" ? "1" : "3"));
if (t.kind === "real" && nCold + nTurns + nInt > 10) { console.error(`Giới hạn: tổng lượt gọi model thật ≤ 10 (đang ${nCold + nTurns + nInt}).`); process.exit(2); }
const cwd = mkdtempSync(join(tmpdir(), "vlat-cwd-"));
const Q = ["Giới thiệu ngắn về Hà Nội trong hai câu.", "Còn Đà Nẵng thì sao, hai câu thôi.", "Huế nữa nhé, hai câu.", "Cần Thơ thì sao, hai câu."];
const q = (i) => Q[i % Q.length];
console.log(`Đo đường ống sau STT — ${t.label}\n  cold=${nCold} lượt kiểu cũ, persistent=${nTurns} lượt + ${nInt} lượt ngắt (barge-in); tổng lượt gọi model = ${nCold + nTurns + nInt}`);

const cold = [];
for (let i = 0; i < nCold; i++) { cold.push(await coldTurn(t, cwd, q(i))); await sleep(300); }
const warmSessions = [];
let interruptMs = [];
const ses = await persistent(t, cwd, Array.from({ length: nTurns }, (_, i) => q(i + 2)), null);
warmSessions.push(ses);
if (nInt) {
  const s2 = await persistent(t, cwd, [], nInt ? "Kể chi tiết lịch sử Việt Nam từ thời Hùng Vương, ít nhất 300 từ." : null);
  if (s2.interrupt?.toResultMs != null) interruptMs.push(s2.interrupt.toResultMs);
  for (let i = 1; i < nInt; i++) { const s3 = await persistent(t, cwd, [], "Kể chi tiết lịch sử Việt Nam từ thời Hùng Vương, ít nhất 300 từ."); if (s3.interrupt?.toResultMs != null) interruptMs.push(s3.interrupt.toResultMs); }
}
try { rmSync(cwd, { recursive: true, force: true }); } catch { /* Windows còn giữ */ }

const tag = t.kind === "real" ? "THẬT" : "MÔ PHỎNG";
console.log(`\nNỬA MÔ HÌNH (từ lúc có chữ đến khi có chữ đầu tiên của câu trả lời) — ms:`);
row("lượt KIỂU CŨ: spawn → dòng đầu tiên của CLI", stats(cold.map((c) => c.firstLine).filter((x) => x != null)), tag);
row("lượt KIỂU CŨ: spawn → token đầu (t2)", stats(cold.map((c) => c.deltas[0]?.[0]).filter((x) => x != null)), tag);
row("PHIÊN BỀN VỮNG: khởi động trước (initialize)", stats(warmSessions.map((s) => s.warmMs)), tag);
const warmFirst = warmSessions.flatMap((s) => s.turns.map((x) => x.deltas[0]?.[0]).filter((x) => x != null));
row("PHIÊN BỀN VỮNG: gửi lời nhắn → token đầu (t2)", stats(warmFirst), tag);
if (interruptMs.length) row("barge-in: interrupt → CLI báo xong lượt", stats(interruptMs), tag);
console.log(`  (kiểu cũ + giết/khởi động lại thay cho interrupt ≈ giá trị 'spawn → dòng đầu tiên' ở trên)`);

let bench = null;
const piperDir = arg("piper-dir", join(homedir(), ".agent-island", "tts"));
if (flag("fake") && !flag("piper-real")) console.log("\nPiper: bỏ qua trong --fake (thêm --piper-real để đo Piper thật, chạy cục bộ).");
else {
  bench = await piperBench(piperDir, Number(arg("piper", "8")));
  if (!bench) console.log(`\nPiper: không thấy ${piperDir} (cần đã cài giọng đọc) — bỏ qua phần TTS.`);
  else {
    console.log(`\nNỬA GIỌNG ĐỌC — Piper vi_VN-vais1000-medium chạy cục bộ (THẬT, ms):`);
    console.log(`  tiến trình mới: nạp mô hình + câu đầu tiên = ${f(bench.cold)} ms (nên khởi động trước lúc bắt đầu Live)`);
    for (const b of bench.byText) row(`WAV ${String(b.chars).padStart(3)} ký tự: “${b.text.slice(0, 22)}…”`, b.st, "THẬT");
  }
}

// Ghép: dùng CHÍNH dòng thời gian token của các lượt đã đo; chạy bộ tách câu CŨ (24/120) và MỚI (24/120 + câu đầu ≥ FIRST_CHUNK_MIN).
const oldMk = () => new SentenceChunker(24, 120), newMk = () => new SentenceChunker(24, 120, FIRST_CHUNK_MIN);
function project(label, runs, mk, startMs) {
  const rows = runs.map((r) => {
    const ch = firstChunk(r.deltas, mk);
    if (!ch) return null;
    const tts = bench ? piperMs(bench, ch.chars) : 0;
    return { cli: startMs(r), t3: ch.t, tts, chars: ch.chars, text: ch.text };
  }).filter(Boolean);
  return { label, rows };
}
if (cold.length && warmFirst.length) {
  console.log(`\nGHÉP TTFA = (CLI tới token đầu) + (chờ đủ câu đầu) + (Piper) — chưa gồm IPC/React/khởi tạo <audio> (xem --trace trong app):`);
  const before = project("trước", cold, oldMk, (r) => r.deltas[0]?.[0] ?? 0);
  const afterRuns = warmSessions.flatMap((s) => s.turns);
  const after = project("sau", afterRuns, newMk, (r) => r.deltas[0]?.[0] ?? 0);
  const each = (p) => ({ t2: stats(p.rows.map((r) => r.cli)), t3: stats(p.rows.map((r) => r.t3)), tts: stats(p.rows.map((r) => r.tts)), tot: stats(p.rows.map((r) => r.t3 + r.tts)), chars: stats(p.rows.map((r) => r.chars)) });
  const B = each(before), A = each(after);
  console.log(`  ${"".padEnd(34)}   TRƯỚC (p50 / p95)      SAU (p50 / p95)`);
  const line = (n, b, a) => console.log(`  ${n.padEnd(34)}   ${`${f(b?.p50)} / ${f(b?.p95)}`.padEnd(20)}  ${f(a?.p50)} / ${f(a?.p95)}`);
  line("t2  token đầu", B.t2, A.t2);
  line("t3  câu đầu đủ để đọc (từ lúc gửi)", B.t3, A.t3);
  line("câu đầu dài (ký tự)", B.chars, A.chars);
  line("t4−t3  Piper trả WAV câu đầu (ước)", B.tts, A.tts);
  line("TTFA ghép = t3 + Piper", B.tot, A.tot);
  console.log(`  câu đầu ví dụ — trước: “${before.rows[0]?.text}”  sau: “${after.rows[0]?.text}”`);
  console.log(`  mở mic lượt kế sau khi loa ngừng: trước 250 ms cố định → sau 120 ms (vừa nói xong) / 30 ms (còn lại)`);
  if (flag("json")) writeFileSync(arg("json", "voice-latency.json"), JSON.stringify({ kind: t.kind, cold: B, warm: A, piper: bench, interruptMs }, null, 2));
}

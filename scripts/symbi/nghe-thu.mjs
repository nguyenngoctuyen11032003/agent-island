// Trang nghe thử tiếng thú cưng: so bản cũ (một commit) với bản đang có trong thư mục làm việc.
//   node scripts/symbi/nghe-thu.mjs <thư mục ra> [commit cũ]
// Tiếng nền (ngủ, gừ, lăn) ở bản mới là vòng lặp nên dựng sẵn 15 giây, dâng lên và tan đi như trong app.
// Ghi index.html và các tệp WAV cạnh nó. Chỉ chạy cục bộ, không đưa vào git.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "../.."), out = resolve(process.argv[2] ?? "nghe-thu"), base = process.argv[3] ?? "0bd577c5";
if (!process.argv[2]) { console.error("Thiếu thư mục ra."); process.exit(1); }
const tmp = mkdtempSync(join(tmpdir(), "symbi-nghe-"));
const git = (path) => execFileSync("git", ["show", `${base}:${path}`], { cwd: root, encoding: "utf8" });
const load = async (entry, name) => { const file = join(tmp, `${name}.mjs`); await build({ stdin: { contents: entry, resolveDir: root, loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: file, logLevel: "error" }); return import(pathToFileURL(file).href); };
let was, now;
try {
  mkdirSync(join(tmp, "cu")); for (const f of ["voice.ts", "types.ts", "takes.ts", "takes.data.ts"]) writeFileSync(join(tmp, "cu", f), git(`src/core/symbi/${f}`));
  was = await load(`export * from ${JSON.stringify(join(tmp, "cu/voice.ts"))};`, "cu");
  now = await load(`export * from "./src/core/symbi/voice"; export { readTake } from "./src/core/symbi/takes";`, "moi");
} finally { rmSync(tmp, { recursive: true, force: true }); }

const KINDS = { cat: "Mèo", dog: "Chó con", venom: "Umbra" };
const NAMES = { tap: "Vỗ khi bấm chuột", grip: "Giằng khi kéo", release: "Buông ra", call: "Kêu to", content: "Được vuốt ve", daze: "Choáng, ngã", rest: "Ngủ", wake: "Tỉnh dậy", coil: "Lăn khi cuộn", charge: "Thu mình", leap: "Phóng đi", huff: "Bực", perk: "Đáp lời", groom: "Chải chuốt", stretch: "Vươn vai", stalk: "Rình", pounce: "Vồ, chạm đất", sniff: "Đánh hơi", nuzzle: "Cọ vào người", yawn: "Ngáp", tired: "Thở dốc" };
const R = now.VOICE_RATE, bank = (kind) => { const m = new Map(); if (kind !== "venom") { const d = join(root, "src/renderer/symbi/sounds", kind); for (const f of readdirSync(d)) if (f.endsWith(".wav")) m.set(f.slice(0, -4), now.readTake(readFileSync(join(d, f)))); } return m; };
const wav = (a) => { const b = Buffer.alloc(44 + a.length * 2); b.write("RIFF", 0); b.writeUInt32LE(36 + a.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(a.length * 2, 40); a.forEach((x, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2)); return b; };
/** trọng tâm phổ: trung bình tần số theo năng lượng, cộng dồn trên các khung 1024 mẫu */
const centroid = (a) => {
  const N = 1024, re = new Float64Array(N), im = new Float64Array(N); let top = 0, sum = 0;
  for (let o = 0; o < a.length; o += N) {
    for (let i = 0; i < N; i++) { re[i] = (a[o + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
    for (let len = 2; len <= N; len <<= 1) for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) { const t = (-2 * Math.PI * k) / len, c = Math.cos(t), s = Math.sin(t), p = i + k, q = p + len / 2, x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c; re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y; }
    for (let i = 1; i < N / 2; i++) { const e = re[i] ** 2 + im[i] ** 2; top += (e * i * R) / N; sum += e; }
  }
  return top / (sum || 1);
};
/** độ to của khoảng 50 ms to nhất, bỏ phần rền dưới 500 Hz như tai nghe (dB so với đỉnh) */
const loud = (a) => { const w = R * 0.05, k = 1 - Math.exp((-2 * Math.PI * 500) / R); let lo = 0, best = 0; for (let o = 0; o < a.length; o += w) { let q = 0; for (let i = o; i < Math.min(a.length, o + w); i++) { lo += k * (a[i] - lo); q += (a[i] - lo) ** 2; } best = Math.max(best, Math.sqrt(q / w)); } return 20 * Math.log10(best + 1e-9); };
const rms = (a) => 20 * Math.log10(Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length) + 1e-9);
/** 15 giây tiếng nền như trong app: dâng lên, lặp, rồi tan đi */
const long = (a, up, down) => Float32Array.from({ length: R * 15 }, (_, i) => a[i % a.length] * Math.min(1, i / R / up) * Math.min(1, (15 - i / R) / down));
const UP = { rest: [0.95, 0.7], content: [0.3, 1], coil: [0.08, 0.3] };
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

mkdirSync(join(out, "tieng"), { recursive: true });
const rows = [], csv = ["con,tieng,ban,so_bien_the,do_dai_s,dinh,do_to_dB,rms_dB,trong_tam_Hz"];
for (const kind of Object.keys(KINDS)) for (const voice of new Set([...was.VOICES, ...now.VOICES])) {
  const sides = {}; for (const [side, mod] of [["cu", was], ["moi", now]]) {
    if (!mod.VOICES.includes(voice)) { sides[side] = null; continue; }
    const b = bank(kind), files = [], m = [];
    for (let i = 0; i < (mod.variantsOf?.(kind, voice) ?? mod.VOICE_VARIANTS[voice]); i++) { const a = mod.renderVoice(kind, voice, i, b), f = `tieng/${kind}-${voice}-${side}-${i + 1}.wav`; writeFileSync(join(out, f), wav(mod.BEDS?.has(voice) ? long(a, ...UP[voice]) : a)); files.push(f); m.push({ sec: a.length / R, peak: a.reduce((x, y) => Math.max(x, Math.abs(y)), 0), loud: loud(a), rms: rms(a), hz: centroid(a) }); }
    sides[side] = { files, sec: mean(m.map((x) => x.sec)), peak: Math.max(...m.map((x) => x.peak)), loud: mean(m.map((x) => x.loud)), rms: mean(m.map((x) => x.rms)), hz: mean(m.map((x) => x.hz)) };
    const s = sides[side]; csv.push([kind === "venom" ? "umbra" : kind, voice, side, files.length, s.sec.toFixed(2), s.peak.toFixed(2), s.loud.toFixed(1), s.rms.toFixed(1), Math.round(s.hz)].join());
  }
  rows.push({ kind, voice, ...sides });
}
const book = Object.values(JSON.parse(readFileSync(join(root, "scripts/symbi/nguon-am-thanh.json"), "utf8")).nguon);
const sources = `<section id="nguon"><h2>Nguồn bản thu</h2><div class="scroll"><table><thead><tr><th>Dùng làm</th><th>Tác giả</th><th>Giấy phép</th><th>Trang tệp</th></tr></thead><tbody>${book.map((s) => `<tr><td>${s.dung}</td><td>${s.tacGia}</td><td><a href="${s.lienKet}">${s.giayPhep}</a></td><td><a href="${s.trang}">${decodeURIComponent(s.trang.split("/").pop())}</a></td></tr>`).join("")}</tbody></table></div><p>Umbra, tiếng vỗ, tiếng chân, tiếng liếm, tiếng lăn, tiếng gió và các tiếng còn lại là tổng hợp.</p></section>`;
const btn = (s) => !s ? "bỏ" : s.files.map((f, i) => `<button type="button" data-src="${f}">${i + 1}</button>`).join("");
const num = (r, k, d) => `<td class="n">${r.cu ? r.cu[k].toFixed(d) : ""}</td><td class="n new">${r.moi ? r.moi[k].toFixed(d) : ""}</td>`;
const table = (kind) => `<section id="${kind}"><h2>${KINDS[kind]}</h2><div class="scroll"><table><thead><tr><th rowspan="2">Tiếng</th><th colspan="2">Nghe</th><th colspan="2">Dài (giây)</th><th colspan="2">Đỉnh</th><th colspan="2">Chỗ to nhất (dB)</th><th colspan="2">RMS (dB)</th><th colspan="2">Trọng tâm phổ (Hz)</th></tr><tr>${"<th>cũ</th><th>mới</th>".repeat(6)}</tr></thead><tbody>${rows.filter((r) => r.kind === kind).map((r) => `<tr><th scope="row">${NAMES[r.voice]}</th><td class="b">${btn(r.cu)}</td><td class="b new">${btn(r.moi)}</td>${num(r, "sec", 2)}${num(r, "peak", 2)}${num(r, "loud", 1)}${num(r, "rms", 1)}${num(r, "hz", 0)}</tr>`).join("")}</tbody></table></div></section>`;
writeFileSync(join(out, "so-do.csv"), csv.join("\n") + "\n");
writeFileSync(join(out, "index.html"), `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Nghe thử tiếng thú cưng</title><style>
:root{color-scheme:light dark;--bg:#fbfaf8;--ink:#1f2328;--dim:#667;--line:#dcd9d3;--hi:#0b6b57;--soft:#e8f1ee}
@media(prefers-color-scheme:dark){:root{--bg:#16181b;--ink:#e8e8e6;--dim:#9aa0a6;--line:#33373c;--hi:#6fd3bb;--soft:#1d2b28}}
body{margin:0;padding:32px max(20px,calc(50vw - 560px)) 64px;background:var(--bg);color:var(--ink);font:15px/1.5 "Segoe UI",system-ui,sans-serif}
h1{font-size:26px;margin:0 0 8px}h2{font-size:19px;margin:36px 0 10px}p{max-width:70ch;margin:0 0 10px}a{color:var(--hi)}nav a{margin-right:16px}#nguon p{margin-top:12px}
.scroll{overflow-x:auto}table{border-collapse:collapse;min-width:100%}th,td{padding:6px 10px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}thead th{color:var(--dim);font-weight:500;font-size:13px}tbody th{font-weight:500}.n{text-align:right;font-variant-numeric:tabular-nums}.new{background:var(--soft)}
button{min-width:34px;height:34px;margin-right:4px;border:1px solid var(--line);border-radius:6px;background:transparent;color:inherit;font:inherit;cursor:pointer}button:hover{border-color:var(--hi)}button.on{background:var(--hi);border-color:var(--hi);color:var(--bg)}button:focus-visible{outline:2px solid var(--hi);outline-offset:2px}
label{display:inline-flex;gap:8px;align-items:center;margin:8px 0}
</style></head><body><h1>Nghe thử tiếng thú cưng</h1><p>Mỗi số là một biến thể. Cột nền màu là bản mới. Bản cũ lấy ở commit ${base}. Trong app, mức “Nhỏ” phát ở 32% (tiếng ngủ 46%) và mức “Đầy đủ” ở 95% độ to nghe được ở đây.</p><p>Tiếng ngủ, tiếng được vuốt ve và tiếng lăn của bản mới là vòng lặp liền: nút phát 15 giây, cột “Dài” là độ dài một vòng. Trong app, ngủ chừng một phút thì tiếng ngủ tự nhỏ dần rồi im.</p><p>Số đo là trung bình các biến thể; riêng đỉnh là lớn nhất. Chỗ to nhất tính ở 50 ms to nhất, bỏ phần dưới 500 Hz như tai nghe; RMS tính cả tiếng, đủ dải.</p>
<label>Âm lượng <input id="vol" type="range" min="0" max="1" step="0.01" value="0.6"></label><nav>${Object.entries(KINDS).map(([k, n]) => `<a href="#${k}">${n}</a>`).join("")}<a href="#nguon">Nguồn</a></nav>${Object.keys(KINDS).map(table).join("")}${sources}
<script>const a=new Audio(),v=document.getElementById("vol");let on=null;const off=()=>{on&&on.classList.remove("on");on=null};a.onended=off;v.oninput=()=>{a.volume=v.value};document.addEventListener("click",e=>{const b=e.target.closest("button[data-src]");if(!b)return;const same=b===on;off();a.pause();if(same)return;a.src=b.dataset.src;a.volume=v.value;on=b;b.classList.add("on");a.play().catch(off)})</script></body></html>`);
console.log(`Đã ghi ${join(out, "index.html")}`);

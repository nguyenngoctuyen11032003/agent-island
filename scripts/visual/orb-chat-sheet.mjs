#!/usr/bin/env node
// Ảnh chuẩn của bóng trò chuyện với AI (Orb + bong bóng phụ đề THẬT, CSS/token thật) bằng Edge headless, KHÔNG dùng dữ liệu người dùng.
//   node scripts/visual/orb-chat-sheet.mjs [--out NOTES/img]
// Ra: orb-chat-states.png (8 ô: nghe nhỏ/to, nghĩ, nói câu dài, lỗi micro, ô nhập gọn, tiếng Anh bong bóng bên trái, giảm chuyển động).
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const argv = process.argv.slice(2);
const OUT = resolve(ROOT, argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : "NOTES/img");
const EDGE = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
if (!EDGE) { console.error("Không thấy Microsoft Edge"); process.exit(2); }
mkdirSync(OUT, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "orb-chat-sheet-"));
await build({ entryPoints: [join(ROOT, "scripts/visual/orb-chat/harness.tsx")], bundle: true, format: "iife", outfile: join(tmp, "h.js"), target: "chrome120", jsx: "automatic", loader: { ".png": "dataurl" }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "error" });
const css = [readFileSync(join(ROOT, "src/renderer/design/tokens.css"), "utf8"), existsSync(join(tmp, "h.css")) ? readFileSync(join(tmp, "h.css"), "utf8") : ""].join("\n");
const html = `<!doctype html><meta charset=utf-8><style>${css}
*{box-sizing:border-box} button{font:inherit;color:inherit;cursor:pointer;border:0;background:none}
html{background:#2b2d36;color:var(--ai-fg);font:12px Segoe UI,sans-serif} body{margin:0;padding:12px}
.grid{display:grid;grid-template-columns:repeat(3,520px);gap:14px 18px}
.cell .t{margin:0 0 4px 2px;color:#e6e8ef;font-weight:600}
.cell.rm .t::after{content:" (prefers-reduced-motion)";font-weight:400;opacity:.7}
.win{position:relative;width:520px;height:304px;overflow:hidden;border-radius:10px;transform:translateZ(0);--accent:var(--ai-accent);--accent2:var(--ai-accent-2);--bg:var(--ai-bg)}
.win.dark{background:linear-gradient(135deg,#14151c,#262a38)} .win.light{background:linear-gradient(135deg,#f1f3f8,#cfd6e6)}
.stage{--accent:var(--ai-accent)}
</style><body><div id=root></div><script src="h.js"></script>`;
writeFileSync(join(tmp, "sheet.html"), html);
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const out = join(OUT, "orb-chat-states.png");
rmSync(out, { force: true });
for (let i = 0; i < 4 && !existsSync(out); i++) {
  spawnSync(EDGE, [`--user-data-dir=${join(tmp, "p" + i)}`, "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=2", "--window-size=1640,1390", "--virtual-time-budget=4000", `--screenshot=${out}`, "file:///" + join(tmp, "sheet.html").replace(/\\/g, "/")], { encoding: "utf8", timeout: 60000 });
  let last = -1;
  for (let t = 0; t < 20000; t += 250) { if (existsSync(out)) { const n = statSync(out).size; if (n > 0 && n === last) break; last = n; } nap(250); }
}
if (!existsSync(out)) { console.error("không chụp được"); process.exit(1); }
console.log("ok", out);

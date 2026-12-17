// Thử nghiệm THẬT Lịch sử clipboard (Prompt 12.6): chạy Electron thật + clipboard Windows thật + safeStorage thật, dữ liệu GIẢ.
// Cách chạy (từ gốc repo, đã `npx tsc -p tsconfig.main.json`):  node tests/clip/real/run.mjs
// Cô lập: AGENT_ISLAND_HOME + --user-data-dir là thư mục tạm; không đụng ~/.agent-island, không đóng Agent Island đã cài.
// Lưu ý: script tự lưu văn bản clipboard hiện tại của bạn và khôi phục ở cuối (chạy khoảng 1–2 phút; đừng copy gì trong lúc chạy).
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";

const root = resolve(import.meta.dirname, "..", "..", "..");
const electron = createRequire(import.meta.url)(join(root, "node_modules", "electron"));
const work = mkdtempSync(join(tmpdir(), "clip-real-"));
const out = join(work, "out.json");
const env = { ...process.env, AGENT_ISLAND_HOME: work, CLIP_DIST: join(root, "dist", "main"), CLIP_WORK: work, CLIP_OUT: out, CLIP_SETTER: join(import.meta.dirname, "set-clipboard.ps1") };
delete env.ELECTRON_RUN_AS_NODE;
if (!existsSync(join(root, "dist", "main", "main", "modules", "clipboard.js"))) { console.error("Chưa build main: chạy `npx tsc -p tsconfig.main.json` trước."); process.exit(2); }
const p = spawn(electron, [join(import.meta.dirname, "harness-main.cjs"), `--user-data-dir=${join(work, "ud")}`], { env, stdio: "inherit", windowsHide: true });
const to = setTimeout(() => { console.error("QUÁ HẠN: kết thúc Electron thử nghiệm"); p.kill(); }, 10 * 60_000);
p.on("exit", (code) => {
  clearTimeout(to);
  const res = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : [];
  console.log(`\n${res.filter((r) => r.ok).length}/${res.length} bước đạt (mã thoát ${code})`);
  rmSync(work, { recursive: true, force: true });
  process.exit(code === 0 && res.length > 0 ? 0 : 1);
});

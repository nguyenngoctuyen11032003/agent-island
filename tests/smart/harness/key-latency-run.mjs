// Khởi chạy key-latency.mjs trong Electron cô lập (thư mục dữ liệu tạm; không đụng bản đã cài/dữ liệu thật).
//   npm run build:main && node tests/smart/harness/key-latency-run.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const tmp = mkdtempSync(join(tmpdir(), "ai-smart-key-"));
const result = join(tmp, "result.json");
const env = { ...process.env, AGENT_ISLAND_HOME: join(tmp, "data"), USERPROFILE: join(tmp, "profile"), HOME: join(tmp, "profile"), APPDATA: join(tmp, "appdata"), LOCALAPPDATA: join(tmp, "local"), SMART_MEASURE_OUT: result };
delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const exe = join(root, "node_modules", "electron", "dist", "electron.exe");
const child = spawn(exe, [join(root, "tests", "smart", "harness", "key-latency.mjs"), `--user-data-dir=${join(tmp, "userdata")}`], { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
child.stdout.on("data", (d) => process.stdout.write(d));
child.stderr.on("data", (d) => process.stderr.write(d));
const timer = setTimeout(() => { try { child.kill(); } catch { /* đã thoát */ } }, 240_000);
child.on("exit", (code) => {
  clearTimeout(timer);
  try { const r = JSON.parse(readFileSync(result, "utf8")); console.log("\n=== KẾT QUẢ ===\n" + JSON.stringify({ ...r, trials: Object.fromEntries(Object.entries(r.trials).map(([k, v]) => [k, { ...v, rows: undefined }])) }, null, 1)); if (process.env.SMART_KEEP_ROWS) console.log(JSON.stringify(Object.fromEntries(Object.entries(r.trials).map(([k, v]) => [k, v.rows])), null, 1)); }
  catch (e) { console.log("không đọc được kết quả:", e.message, "mã thoát", code); }
  rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
});

// E2E 8 (từ fuse-smoke của Electron 45): thử BẢN ĐÓNG GÓI (win-unpacked) trong môi trường cô lập và kiểm các fuse có hiệu lực THẬT:
// RunAsNode tắt, NODE_OPTIONS/--inspect bị bỏ qua, toàn vẹn asar, chỉ nạp app từ asar. Mỗi ca có ĐỐI CHỨNG bằng electron.exe mặc định.
// Cần bản đóng gói của CHÍNH worktree này: `npx electron-builder --dir` (ra release/win-unpacked) rồi
//   AI_PACKED_EXE="<đường dẫn>/release/win-unpacked/Agent Island.exe" npm run e2e -- --only s8
// Thiếu AI_PACKED_EXE ⇒ kịch bản BỎ QUA có chủ đích (mã 3, ghi lý do), không tính là đạt hay hỏng.
import { spawnSync } from "node:child_process";
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { getJson, httpCall, httpGet } from "../lib/cdp.mjs";
import { ROOT, freePort, launchApp, killOwnTree, sleep, startScenario } from "../lib/app.mjs";

const S = await startScenario("s8-fuse");
const exeEnv = process.env.AI_PACKED_EXE;
if (!exeEnv || !existsSync(exeEnv)) await S.skip("chưa có bản đóng gói: đặt AI_PACKED_EXE tới release/win-unpacked/Agent Island.exe (build bằng `npx electron-builder --dir`)");
const EXE = resolve(exeEnv);
const stock = join(ROOT, "node_modules", "electron", "dist", "electron.exe");

const waitExit = async (child, ms) => { const t = Date.now(); while (child.exitCode === null && Date.now() - t < ms) await sleep(100); return child.exitCode !== null; };
/** Chạy một bản sao exe (đã sửa) trong cô lập; trả app (không đợi cửa sổ). */
const launchCopy = (exe, o = {}) => launchApp({ exe, waitWindow: false, prefix: "ai-e2e-fuse-", ...o });
const cleanApp = async (a) => { if (a.child.exitCode === null) await a.close(); else a.iso.cleanup(); };

await S.run(async () => {
  // 1) App lên, island nạp từ file:// và React render; máy chủ hook từ chối thiếu token
  const a = await launchApp({ exe: EXE, prefix: "ai-e2e-fuse-" });
  const c = await a.waitPage(/index\.html/, 30000, "island");
  S.track(c);
  await sleep(2500);
  const info = await c.eval(`({ url: location.href, kids: (document.getElementById('root')||document.body).children.length, html: document.body.innerHTML.length })`);
  S.ok("app đóng gói lên, island nạp từ file:// và React render (fuse Grant…=false)", info.html > 200 && info.kids > 0 && info.url.startsWith("file:"), JSON.stringify(info));
  S.ok("máy chủ hook 127.0.0.1 trả 401 khi thiếu token", (await httpCall({ port: a.port, path: "/event", method: "POST", raw: "{}" })).status === 401);
  c.close();
  const closed = await a.close();
  S.ok("thoát êm bằng CDP Browser.close (không kill)", closed.graceful, JSON.stringify(closed));

  // 2) ELECTRON_RUN_AS_NODE=1 bị bỏ qua: exe KHÔNG chạy script như Node
  const marker = join(mkdtempSync(join(tmpdir(), "ai-e2e-fuse-m-")), "ran.txt");
  const script = `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran'); console.log('RAN_AS_NODE')`;
  const b = await launchCopy(EXE, { extraEnv: { ELECTRON_RUN_AS_NODE: "1" }, extraArgs: ["-e", script], allowEnv: ["ELECTRON_RUN_AS_NODE"] });
  await sleep(6000);
  S.ok("ELECTRON_RUN_AS_NODE=1 bị bỏ qua (không thực thi script, không ghi marker)", !existsSync(marker) && !/RAN_AS_NODE/.test(b.getOut()), `marker=${existsSync(marker)} out=${JSON.stringify(b.getOut().slice(0, 80))}`);
  await cleanApp(b);
  rmSync(dirname(marker), { recursive: true, force: true });

  // 3) Đối chứng: electron.exe thường CHẠY script khi ELECTRON_RUN_AS_NODE=1
  const ctl = spawnSync(stock, ["-e", "console.log('RAN_AS_NODE')"], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", timeout: 20000 });
  S.ok("ĐỐI CHỨNG: electron.exe mặc định chạy được ở chế độ Node", /RAN_AS_NODE/.test(ctl.stdout || ""), JSON.stringify((ctl.stdout || "").trim()));

  // 4) NODE_OPTIONS bị bỏ qua (marker --require không được tạo); đối chứng bằng electron.exe thường
  const d = mkdtempSync(join(tmpdir(), "ai-e2e-fuse-n-"));
  const req = join(d, "req.js"), m1 = join(d, "m1.txt"), m2 = join(d, "m2.txt");
  writeFileSync(req, `require('fs').writeFileSync(process.env.AI_MARK, 'x')`);
  const nodeOpt = `--require "${req.replace(/\\/g, "/")}"`;
  const e = await launchCopy(EXE, { extraEnv: { NODE_OPTIONS: nodeOpt, AI_MARK: m1 }, allowEnv: ["NODE_OPTIONS"] });
  await sleep(5000);
  S.ok("NODE_OPTIONS=--require bị bỏ qua trong app đóng gói", !existsSync(m1), `marker=${existsSync(m1)}`);
  await cleanApp(e);
  spawnSync(stock, ["-e", "1"], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_OPTIONS: nodeOpt, AI_MARK: m2 }, timeout: 20000 });
  S.ok("ĐỐI CHỨNG: NODE_OPTIONS có tác dụng với electron.exe mặc định", existsSync(m2), `marker=${existsSync(m2)}`);
  rmSync(d, { recursive: true, force: true });

  // 5) --inspect bị bỏ qua: không có cổng gỡ lỗi Node mở
  const insPort = await freePort();
  const f = await launchCopy(EXE, { extraArgs: [`--inspect=${insPort}`] });
  await sleep(6000);
  let open = false; try { await httpGet(insPort, "/json/version"); open = true; } catch { open = false; }
  S.ok("--inspect=<cổng> không mở bộ gỡ lỗi Node ở tiến trình chính", !open, `cổng ${insPort} mở=${open}`);
  await cleanApp(f);

  // 6) Toàn vẹn asar: sửa header app.asar trên BẢN SAO ⇒ app từ chối chạy
  const copyRoot = mkdtempSync(join(tmpdir(), "ai-e2e-fuse-c-"));
  cpSync(dirname(EXE), join(copyRoot, "u"), { recursive: true });
  const asar = join(copyRoot, "u", "resources", "app.asar");
  const fd = openSync(asar, "r+");
  const hdr = Buffer.alloc(16); readSync(fd, hdr, 0, 16, 0);
  const jsonLen = hdr.readUInt32LE(12);
  const body = Buffer.alloc(jsonLen); readSync(fd, body, 0, jsonLen, 16);
  const txt = body.toString("utf8"); const at = txt.indexOf("package.json");
  const mod = Buffer.from(txt.slice(0, at) + "packagX.json" + txt.slice(at + "package.json".length), "utf8");
  writeSync(fd, mod, 0, mod.length, 16); closeSync(fd);
  const copyExe = join(copyRoot, "u", EXE.split(/[\\/]/).pop());
  const g = await launchCopy(copyExe);
  const exited = await waitExit(g.child, 25000);
  let gotWindow = false; try { gotWindow = (await getJson(g.cdpPort, "/json/list")).some((t) => /index\.html/.test(t.url)); } catch { /* không có CDP */ }
  S.ok("asar bị sửa header ⇒ app từ chối chạy (toàn vẹn asar có hiệu lực)", exited && !gotWindow, `thoát=${exited} mã=${g.child.exitCode} cửaSổ=${gotWindow}`);
  if (!exited) killOwnTree(g.child);
  g.iso.cleanup();
  rmSync(copyRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });

  // 7) onlyLoadAppFromAsar: thư mục resources/app (mã giả) không được nạp khi thiếu asar
  const root2 = mkdtempSync(join(tmpdir(), "ai-e2e-fuse-d-"));
  cpSync(dirname(EXE), join(root2, "u"), { recursive: true });
  const mark = join(root2, "pwned.txt");
  mkdirSync(join(root2, "u", "resources", "app"), { recursive: true });
  writeFileSync(join(root2, "u", "resources", "app", "package.json"), JSON.stringify({ name: "x", main: "main.js" }));
  writeFileSync(join(root2, "u", "resources", "app", "main.js"), `require('fs').writeFileSync(${JSON.stringify(mark)}, 'pwned'); require('electron').app.quit();`);
  renameSync(join(root2, "u", "resources", "app.asar"), join(root2, "u", "resources", "app.asar.bak"));
  const h = await launchCopy(join(root2, "u", EXE.split(/[\\/]/).pop()));
  await waitExit(h.child, 15000);
  S.ok("onlyLoadAppFromAsar: resources/app (mã giả) KHÔNG được nạp khi thiếu asar", !existsSync(mark), `pwned=${existsSync(mark)} mã=${h.child.exitCode}`);
  if (h.child.exitCode === null) killOwnTree(h.child);
  h.iso.cleanup();
  rmSync(root2, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
});

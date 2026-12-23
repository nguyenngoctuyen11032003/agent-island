// g12-install: chạy THẬT app Electron đã build (dist/) trong môi trường cô lập 100% (thư mục tạm cho AGENT_ISLAND_HOME, --user-data-dir, USERPROFILE,
// CLAUDE_CONFIG_DIR, CODEX_HOME…). KHÔNG đụng ~/.claude, ~/.codex, ~/.agent-island thật, bản đã cài, hay registry (config luôn autostart:false).
//
//   node tests/install/e2e/real-run.mjs [phần...]      phần = safe | delay | hooks | cleanup | orphan | healthy | auto   (mặc định: tất cả trừ healthy, auto)
//   `healthy` chờ ~95 s (mốc "đã khởi động xong" của chế độ an toàn), `auto` chờ ~3,5 phút (tự hết chế độ an toàn) nên chạy riêng.
//
// Cần: `npm run build` (có `startupGate` nối trong src/main/index.ts: xem NOTES/g12-install-integration.patch).
// Thoát: 0 = đạt hết, 1 = có ca hỏng. Dọn thư mục tạm; kill chỉ theo PID do chính script khởi động.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Cdp, browserClose, getJson, sleep } from "../../../scripts/e2e/lib/cdp.mjs";
import { ROOT, electronExe, freePort, killOwnTree } from "../../../scripts/e2e/lib/app.mjs";
import { envelope, ev as hookEv, sendEvent } from "../../../scripts/e2e/lib/hook.mjs";
import { REAL_HOME_DIRS, assertIsolated, buildEnv, makeIsolation } from "../../../scripts/e2e/lib/isolate.mjs";

const want = new Set(process.argv.slice(2).length ? process.argv.slice(2) : ["safe", "delay", "hooks", "cleanup", "orphan"]);
const results = [];
const ok = (what, cond, detail = "") => { results.push({ what, pass: !!cond }); console.log(cond ? "OK  " : "FAIL", what, detail ? "— " + String(detail).slice(0, 260) : ""); return !!cond; };
const info = (what, detail = "") => console.log("INFO", what, detail ? "— " + String(detail).slice(0, 300) : "");
const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const MODS = { agents: true, media: true, pomodoro: true, notes: true, inbox: false, profile: false, game: false, liveactivity: false, assistant: false, system: false, calls: false };

/** Khởi động app trên một thư mục cô lập ĐÃ CÓ (để chạy hai lần liên tiếp trên cùng dữ liệu). */
async function launch(iso, { extraEnv = {}, extraArgs = [], wait = true } = {}) {
  const port = await freePort(); const cdpPort = await freePort();
  // cổng hook mỗi lần một số mới (ghi vào config.json)
  const cfgFile = join(iso.home, "config.json"); const cfg = read(cfgFile); cfg.port = port; writeFileSync(cfgFile, JSON.stringify(cfg));
  const env = buildEnv(process.env, iso, { extra: { AGENT_ISLAND_STARTUP_GUARD: "1", ...extraEnv } });
  const args = [ROOT, `--user-data-dir=${iso.userData}`, `--remote-debugging-port=${cdpPort}`, "--remote-allow-origins=*", ...extraArgs];
  assertIsolated(env, args, iso.tmp, { realHome: REAL_HOME_DIRS() });
  const child = spawn(electronExe(), args, { cwd: iso.profile, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let out = ""; const cap = (d) => { out = (out + d).slice(-20000); }; child.stdout.on("data", cap); child.stderr.on("data", cap);
  let exited = false; child.on("exit", () => { exited = true; });
  const t0 = Date.now();
  const app = { child, cdpPort, port, getOut: () => out, exited: () => exited, t0 };
  if (wait) {
    for (;;) {
      if (exited) throw new Error("app thoát sớm: " + out.slice(0, 300));
      try { if ((await getJson(cdpPort, "/json/list")).some((t) => t.type === "page" && /index\.html/.test(t.url))) break; } catch { /* chưa mở */ }
      if (Date.now() - t0 > 60_000) { killOwnTree(child); throw new Error("hết giờ đợi cửa sổ island"); }
      await sleep(200);
    }
    app.windowMs = Date.now() - t0;
  }
  app.page = async () => {
    const t = (await getJson(cdpPort, "/json/list")).find((x) => x.type === "page" && /index\.html/.test(x.url));
    const c = await Cdp.connect(t.webSocketDebuggerUrl, { label: "island" }); await c.send("Runtime.enable"); return c;
  };
  app.ns = async (name, ...a) => { const c = await app.page(); try { return await c.body(`return await window.island.startup.invoke(${JSON.stringify(name)}, ...${JSON.stringify(a)})`); } finally { c.close(); } };
  app.inv = async (ch, ...a) => { const c = await app.page(); try { return await c.body(`return await window.island.invoke(${JSON.stringify(ch)}, ...${JSON.stringify(a)})`); } finally { c.close(); } };
  /** Thoát êm: CDP Browser.close (KHÔNG await) rồi đợi thoát. */
  app.quit = async () => { void browserClose(cdpPort); const t = Date.now(); while (!exited && Date.now() - t < 15000) await sleep(100); if (!exited) killOwnTree(child); return exited; };
  /** "Thoát bất thường": giết ĐÚNG PID của mình, không kèm cây con (giống Task Manager / mất điện cho tiến trình chính). */
  app.crash = async () => { spawnSync("taskkill", ["/PID", String(child.pid), "/F"], { stdio: "ignore" }); const t = Date.now(); while (!exited && Date.now() - t < 10000) await sleep(100); await sleep(300); return exited; };
  // Tính năng nền chỉ khởi động sau khi cửa sổ hiện (ready-to-show): đợi `startup:status` có thật, rồi đợi module bật xong (hoặc đang ở chế độ an toàn).
  if (wait) {
    for (const t = Date.now(); Date.now() - t < 20_000; await sleep(200)) {
      try {
        const st = await app.ns("status");
        if (st.safe || (await app.inv("settings:get"))?.moduleInfo?.media?.status === "running") break;
      } catch { /* chưa đăng ký */ }
    }
  }
  return app;
}

/** Tiến trình con trực tiếp (PowerShell helper…) của PID: [{pid,name}] qua CIM (chỉ ĐỌC). */
function childrenOf(pid) {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | ForEach-Object { "$($_.ProcessId)|$($_.Name)|$($_.CommandLine -match 'media\\.ps1')" }`], { encoding: "utf8", windowsHide: true, timeout: 20000 });
  return r.stdout.split(/\r?\n/).filter(Boolean).map((l) => { const [p, n, m] = l.split("|"); return { pid: Number(p), name: n, media: m === "True" }; });
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const isos = [];
const mkIso = (config = {}, files = {}, prefix = "ai-g12i-") => { const iso = makeIsolation({ prefix, config: { modules: MODS, ...config }, port: 1, files }); isos.push(iso); return iso; };
const runState = (iso) => { const f = join(iso.home, "run-state.json"); return existsSync(f) ? read(f) : null; };
const baks = (dir) => (existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".agent-island.bak")) : []);

/** Giết sớm liên tiếp cho đủ một crash-loop (3 lần chết trước mốc khỏe); lần mở kế phải vào chế độ an toàn. */
async function crashLoop(iso, times = 3) { for (let i = 0; i < times; i++) { const x = await launch(iso); await x.crash(); } }

// ======================================================================================================== safe: giết → an toàn → bật lại
async function sectionSafe() {
  console.log("\n== safe: giết bất thường → chế độ an toàn → bật lại từng module / thoát ==");
  const iso = mkIso();
  const cfgBefore = readFileSync(join(iso.home, "config.json"), "utf8");
  // --- lần 1: bình thường, có dấu vết "đang chạy"
  let a = await launch(iso);
  let st = await a.ns("status");
  ok("lần 1: không phải chế độ an toàn (first-run), guard bật", st.guard === true && st.verdict?.mode === "normal" && st.verdict?.reason === "first-run" && st.safe === null, JSON.stringify(st.verdict));
  ok("lần 1: ghi bản ghi 'đang chạy' (clean=false) ngay khi khởi động", runState(iso)?.current?.clean === false && runState(iso)?.current?.pid === a.child.pid, JSON.stringify(runState(iso)?.current));
  const snap1 = await a.inv("settings:get");
  ok("lần 1: module media đang chạy", snap1?.moduleInfo?.media?.status === "running", JSON.stringify(snap1?.moduleInfo?.media));
  const helpers1 = childrenOf(a.child.pid).filter((c) => /powershell/i.test(c.name));
  info("lần 1: helper PowerShell con của app", `${helpers1.length}`);
  // --- giết bất thường (ngay khi khởi động: chưa 'khỏe')
  await a.crash();
  ok("giết theo PID: tiến trình chính đã chết", a.exited());
  ok("sau khi bị giết: cờ 'đang chạy' còn sót (clean=false, healthy=false)", runState(iso)?.current?.clean === false && runState(iso)?.current?.healthy === false);

  // --- bị giết MỘT lần: không tắt gì của người dùng
  a = await launch(iso);
  st = await a.ns("status");
  ok("bị giết sớm một lần: vẫn bình thường (unclean-once), media vẫn chạy", st.verdict?.mode === "normal" && st.verdict?.reason === "unclean-once" && st.safe === null && (await a.inv("settings:get"))?.moduleInfo?.media?.status === "running", JSON.stringify(st.verdict));
  await a.crash();
  await crashLoop(iso, 1);

  // --- lần 2 (sau 3 lần chết sớm liên tiếp): phải vào chế độ an toàn
  a = await launch(iso);
  st = await a.ns("status");
  ok("lần 2: VÀO chế độ an toàn (crash-loop)", st.verdict?.mode === "safe" && st.verdict?.reason === "crash-loop" && !!st.safe, JSON.stringify(st.verdict));
  const ids = (st.safe?.disabled ?? []).map((d) => d.id);
  ok("lần 2: module tùy chọn bị tắt (media, pomodoro, notes), agents giữ nguyên", ["media", "pomodoro", "notes"].every((m) => ids.includes(m)) && !ids.includes("agents"), ids.join(","));
  const snap2 = await a.inv("settings:get");
  ok("lần 2: media KHÔNG chạy (status off)", snap2?.moduleInfo?.media?.status === "off", JSON.stringify(snap2?.moduleInfo?.media));
  // agents vẫn là lõi: máy chủ hook nhận sự kiện thật và phiên hiện ra
  const token = readFileSync(join(iso.home, "token"), "utf8").trim();
  const sent = await sendEvent({ port: a.port, token, payload: hookEv.sessionStart("g12-s1", iso.tmp) }).catch((e) => ({ error: String(e) }));
  await sleep(600);
  const sessions = (await a.inv("state:get"))?.sessions ?? [];
  ok("lần 2: agents vẫn chạy trong chế độ an toàn (hook thật gửi tới, phiên hiện ra)", sessions.some((x) => x.id === "g12-s1"), JSON.stringify(sent).slice(0, 120) + " sessions=" + sessions.length);
  ok("lần 2: cài đặt trên đĩa KHÔNG bị xóa (config.json giữ nguyên từng byte)", readFileSync(join(iso.home, "config.json"), "utf8").replace(/"port":\d+/, "") === cfgBefore.replace(/"port":\d+/, ""));
  ok("lần 2: run-state ghi danh sách gốc để khôi phục", runState(iso)?.safe?.restore?.media === true && runState(iso)?.safe?.disabled?.includes("media"));
  const helpers2 = childrenOf(a.child.pid).filter((c) => /powershell/i.test(c.name));
  info("lần 2: helper PowerShell con (chế độ an toàn không chạy media.ps1)", `${helpers2.length} (lần 1: ${helpers1.length})`);
  ok("lần 2: không có helper media.ps1 (lần 1 có)", helpers1.some((h) => h.media) && !helpers2.some((h) => h.media));
  ok("lần 2: nhật ký có dòng CHẾ ĐỘ AN TOÀN", /CHẾ ĐỘ AN TOÀN \(crash-loop\)/.test(a.getOut()));

  // --- bật lại từng module
  st = await a.ns("enable-module", "media");
  ok("bật lại MỘT module (media): rời khỏi danh sách tắt, đang chạy lại", !(st.safe?.disabled ?? []).some((d) => d.id === "media") && (await a.inv("settings:get"))?.moduleInfo?.media?.status === "running", JSON.stringify((st.safe?.disabled ?? []).map((d) => d.id)));
  ok("run-state cập nhật theo", !runState(iso)?.safe?.disabled?.includes("media") && runState(iso)?.safe?.disabled?.includes("notes"));
  ok("bật module không có trong danh sách → bỏ qua (không đổi gì)", ((await a.ns("enable-module", "khong-co"))?.safe?.disabled ?? []).length === st.safe.disabled.length);
  // --- thoát chế độ an toàn
  st = await a.ns("exit-safe");
  ok("thoát chế độ an toàn: safe=null, mọi module bật lại như cũ", st.safe === null && (await a.inv("settings:get"))?.moduleInfo?.notes?.status === "running" && (await a.inv("settings:get"))?.moduleInfo?.pomodoro?.status === "running");
  ok("run-state không còn `safe`", runState(iso)?.safe === undefined);
  ok("config.json sau thoát an toàn: các module gốc đều true", ["media", "pomodoro", "notes"].every((m) => read(join(iso.home, "config.json")).modules[m] === true));
  const exited2 = await a.quit();
  ok("thoát êm bằng CDP Browser.close", exited2);
  ok("thoát êm → run-state: clean=true (before-quit chạy)", runState(iso)?.current?.clean === true, JSON.stringify(runState(iso)?.current));

  // --- lần 3: bình thường
  a = await launch(iso);
  st = await a.ns("status");
  ok("lần 3 (sau thoát êm): bình thường, clean-exit", st.verdict?.mode === "normal" && st.verdict?.reason === "clean-exit" && st.safe === null, JSON.stringify(st.verdict));
  await a.quit();

  // --- an toàn BỀN: vào an toàn, đóng êm, mở lại vẫn an toàn
  const iso2 = mkIso();
  await crashLoop(iso2);
  let b = await launch(iso2); ok("(bền) lần 2 vào an toàn", !!(await b.ns("status")).safe);
  await b.quit();
  b = await launch(iso2); st = await b.ns("status");
  ok("(bền) đóng êm rồi mở lại: VẪN ở chế độ an toàn, không phải mới vào", st.verdict?.mode === "normal" && !!st.safe && (st.safe.disabled ?? []).length >= 3, JSON.stringify(st.verdict));
  ok("(bền) module vẫn tắt sau khi mở lại", (await b.inv("settings:get"))?.moduleInfo?.media?.status === "off");
  await b.quit();
}

// ======================================================================================================== auto: chế độ an toàn tự kết thúc
async function sectionAuto() {
  console.log("\n== auto: chạy ổn ở chế độ an toàn → module tự bật lại; chết ngay sau đó → an toàn lại ==");
  const media = async (x) => (await x.inv("settings:get"))?.moduleInfo?.media?.status;
  const iso = mkIso(), iso2 = mkIso();
  await crashLoop(iso); await crashLoop(iso2);
  const a = await launch(iso); let b = await launch(iso2);
  ok("cả hai bản vào chế độ an toàn, media tắt", !!(await a.ns("status")).safe && !!(await b.ns("status")).safe && (await media(a)) === "off" && (await media(b)) === "off");
  info("chờ ~100 s cho lần tự bật lại…");
  const t = Date.now(); while (Date.now() - t < 120_000 && (runState(iso)?.safe || runState(iso2)?.safe)) await sleep(1000);
  await sleep(1500);
  ok("không ai bấm gì: hết chế độ an toàn, media chạy lại", (await a.ns("status")).safe === null && (await media(a)) === "running", `${Math.round((Date.now() - t) / 1000)} s`);
  ok("config.json: các module vẫn true", ["media", "pomodoro", "notes"].every((m) => read(join(iso.home, "config.json")).modules[m] === true));
  // bản hai chết ngay sau khi bật lại → vòng lặp thật vẫn bị chặn
  await b.crash();
  b = await launch(iso2);
  const st = await b.ns("status");
  ok("chết ngay sau khi tự bật lại: an toàn lại ngay, lần thử kế chờ lâu hơn", st.verdict?.mode === "safe" && !!st.safe && runState(iso2)?.safe?.tries === 1, JSON.stringify(st.verdict));
  await b.quit();
  info("chờ ~90 s cho mốc khỏe sau khi bật lại…");
  while (Date.now() - t < 230_000 && !runState(iso)?.trial?.done) await sleep(1000);
  ok("sống khỏe sau khi bật lại: lần thử hoàn tất", runState(iso)?.trial?.done === true && runState(iso)?.current?.healthy === true);
  await a.crash();
  const c = await launch(iso);
  ok("bị giết sau đó: vẫn bình thường", (await c.ns("status")).safe === null);
  await c.quit();
}

// ======================================================================================================== healthy: chết SAU khi khỏe → không an toàn
async function sectionHealthy() {
  console.log("\n== healthy: chạy ổn >90 s rồi bị giết → lần sau KHÔNG vào chế độ an toàn ==");
  const iso = mkIso();
  let a = await launch(iso);
  info("chờ ~95 s cho mốc 'khỏe'…");
  await sleep(95_000);
  ok("sau 95 s: bản ghi đánh dấu healthy=true", runState(iso)?.current?.healthy === true, JSON.stringify(runState(iso)?.current));
  await a.crash();
  a = await launch(iso);
  const st = await a.ns("status");
  ok("bị giết sau khi chạy ổn → bình thường (unclean-late), module nguyên vẹn", st.verdict?.mode === "normal" && st.verdict?.reason === "unclean-late" && st.safe === null, JSON.stringify(st.verdict));
  await a.crash();
  // strict: đúng chữ của kế hoạch → an toàn
  const iso2 = mkIso({ features: { startup: { strictSafeMode: true } } });
  let b = await launch(iso2); await sleep(95_000); await b.crash();
  b = await launch(iso2);
  const s2 = await b.ns("status");
  ok("strictSafeMode=true: cờ sót (dù đã khỏe) → an toàn (unclean-strict)", s2.verdict?.mode === "safe" && s2.verdict?.reason === "unclean-strict", JSON.stringify(s2.verdict));
  await b.quit();
}

// ======================================================================================================== delay: khởi động trễ
async function sectionDelay() {
  console.log("\n== delay: --autostart chờ delaySec; mở tay không chờ; mở lần hai cắt ngắn chờ ==");
  const iso = mkIso({ features: { startup: { delaySec: 5 } } });
  const manual = await launch(iso); const tManual = manual.windowMs; await manual.quit();
  info("mở tay (không cờ): cửa sổ hiện sau", `${tManual} ms`);
  const iso2 = mkIso({ features: { startup: { delaySec: 5 } } });
  const a = await launch(iso2, { extraArgs: ["--autostart"], wait: false });
  await sleep(2500);
  ok("đang chờ trễ: CHƯA có cửa sổ island, CHƯA ghi dấu vết run-state", (await getJson(a.cdpPort, "/json/list").catch(() => [])).every((t) => !/index\.html/.test(t.url)) && runState(iso2) === null);
  const tStart = Date.now();
  for (;;) { try { if ((await getJson(a.cdpPort, "/json/list")).some((t) => /index\.html/.test(t.url))) break; } catch { /* */ } if (Date.now() - tStart > 40_000) break; await sleep(200); }
  const tAuto = Date.now() - a.t0;
  ok("--autostart + delaySec=5: cửa sổ hiện sau ≥ 5 s (đo thật)", tAuto >= 5000, `${tAuto} ms (mở tay: ${tManual} ms)`);
  ok("nhật ký ghi bước chờ", /khởi động cùng Windows: chờ 5 s/.test(a.getOut()));
  ok("sau chờ: run-state có bản ghi đang chạy", runState(iso2)?.current?.pid === a.child.pid);
  await a.quit();
  // mở lần hai cắt ngắn chờ
  const iso3 = mkIso({ features: { startup: { delaySec: 60 } } });
  const b = await launch(iso3, { extraArgs: ["--autostart"], wait: false });
  await sleep(2500);
  const env = buildEnv(process.env, iso3, { extra: { AGENT_ISLAND_STARTUP_GUARD: "1" } });
  const second = spawnSync(electronExe(), [ROOT, `--user-data-dir=${iso3.userData}`, `--remote-debugging-port=${await freePort()}`], { env, cwd: iso3.profile, timeout: 30_000, windowsHide: true });
  const t0 = Date.now();
  for (;;) { try { if ((await getJson(b.cdpPort, "/json/list")).some((t) => /index\.html/.test(t.url))) break; } catch { /* */ } if (Date.now() - t0 > 30_000) break; await sleep(200); }
  const tCut = Date.now() - b.t0;
  ok("bản thứ hai (người dùng mở tay) cắt ngắn chờ 60 s: cửa sổ hiện < 25 s", tCut < 25_000, `${tCut} ms; bản hai thoát mã ${second.status}`);
  await b.quit();
}

// ======================================================================================================== hooks: lệch → HỎI → sao lưu → ghi
async function sectionHooks() {
  console.log("\n== hooks: phát hiện lệch lúc khởi động, hỏi trước khi ghi ==");
  const mk = async () => {
    // Thư mục dữ liệu giả PHẢI có "agent-island" trong đường dẫn (như ~/.agent-island thật): mục hook được nhận diện bằng chuỗi đó.
    const iso = mkIso({}, {}, "ai-agent-island-");
    const { addHooks, hookCommand } = await import("../../../dist/main/cli/hooks-config.js");
    const { addCodexHooks, codexHookCommand } = await import("../../../dist/main/cli/codex-hooks-config.js");
    const old = join(iso.tmp, "cu", ".agent-island", "hook.js");
    const userC = { model: "opus", hooks: { Stop: [{ hooks: [{ type: "command", command: "echo cua-toi" }] }] } };
    writeFileSync(join(iso.claude, "settings.json"), JSON.stringify(addHooks(userC, hookCommand(old), true), null, 2));
    writeFileSync(join(iso.codex, "hooks.json"), JSON.stringify(addCodexHooks({ model: "gpt" }, codexHookCommand(old, "win32"), { permissions: false }), null, 2));
    return iso;
  };
  // 1) "Để sau": không đổi một byte
  let iso = await mk();
  const c0 = readFileSync(join(iso.claude, "settings.json"), "utf8"), x0 = readFileSync(join(iso.codex, "hooks.json"), "utf8");
  let a = await launch(iso, { extraEnv: { AGENT_ISLAND_STARTUP_ASK: "later" } });
  await sleep(9000);
  ok("Để sau: settings.json/hooks.json KHÔNG đổi một byte, không sao lưu", readFileSync(join(iso.claude, "settings.json"), "utf8") === c0 && readFileSync(join(iso.codex, "hooks.json"), "utf8") === x0 && baks(iso.claude).length === 0 && baks(iso.codex).length === 0);
  ok("nhật ký: hỏi người dùng về cả hai agent", /hook claude: lệch .*hỏi người dùng/.test(a.getOut()) && /hook codex: lệch .*hỏi người dùng/.test(a.getOut()), a.getOut().split("\n").filter((l) => /hook (claude|codex)/.test(l)).join(" | "));
  let st = await a.ns("status");
  ok("startup:status báo drift cho cả hai", st.hooks.every((h) => h.state === "drift"), JSON.stringify(st.hooks));
  ok("hook.js CHƯA được chép (chưa đồng ý)", !existsSync(join(iso.home, "hook.js")));
  await a.quit();

  // 2) nút "Cập nhật hook" (IPC, đồng ý rõ ràng) — Claude
  a = await launch(iso, { extraEnv: { AGENT_ISLAND_STARTUP_ASK: "later" } });
  const r = await a.ns("hooks-repair", "claude");
  ok("nút Cập nhật (IPC): ok + có đường dẫn sao lưu", r.ok === true && typeof r.backup === "string", JSON.stringify(r));
  const c1 = read(join(iso.claude, "settings.json"));
  ok("Claude: mục của người dùng giữ, hook trỏ về hook.js hiện tại, hook xin quyền vẫn còn", JSON.stringify(c1.hooks.Stop).includes("echo cua-toi") && JSON.stringify(c1).includes(iso.home.replace(/\\/g, "\\\\")) && !JSON.stringify(c1).includes("\\\\cu\\\\") && !!c1.hooks.PermissionRequest && c1.model === "opus");
  ok("Claude: bản sao lưu nguyên văn bản cũ", baks(iso.claude).length === 1 && readFileSync(join(iso.claude, baks(iso.claude)[0]), "utf8") === c0);
  ok("hook.js đã được chép sang thư mục dữ liệu", existsSync(join(iso.home, "hook.js")));
  ok("Codex CHƯA bị đụng (chỉ sửa agent được chọn)", readFileSync(join(iso.codex, "hooks.json"), "utf8") === x0);
  ok("sửa thừa (không còn lệch) bị từ chối an toàn", (await a.ns("hooks-repair", "claude")).ok === false);
  ok("agent lạ bị từ chối", (await a.ns("hooks-repair", "../../etc")).ok === false);
  await a.quit();

  // 3) "Cập nhật" từ hộp thoại (ASK=update) cho cả hai + "không hỏi lại"
  iso = await mk();
  a = await launch(iso, { extraEnv: { AGENT_ISLAND_STARTUP_ASK: "update" } });
  await sleep(9000);
  st = await a.ns("status");
  ok("Cập nhật (hộp thoại): cả hai agent hết lệch, có sao lưu", st.hooks.every((h) => h.state === "ok") && baks(iso.claude).length === 1 && baks(iso.codex).length === 1, JSON.stringify(st.hooks));
  ok("Codex: mục của người dùng giữ", read(join(iso.codex, "hooks.json")).model === "gpt");
  await a.quit();
  iso = await mk();
  const c2 = readFileSync(join(iso.claude, "settings.json"), "utf8");
  a = await launch(iso, { extraEnv: { AGENT_ISLAND_STARTUP_ASK: "never" } }); await sleep(9000); await a.quit();
  ok("Không hỏi lại: lưu dấu tay, không ghi", existsSync(join(iso.home, "hooks-repair.json")) && readFileSync(join(iso.claude, "settings.json"), "utf8") === c2);
  a = await launch(iso, { extraEnv: { AGENT_ISLAND_STARTUP_ASK: "update" } }); await sleep(9000);
  ok("Lần mở sau (ASK=update nhưng đã chọn Không hỏi lại): KHÔNG bị hỏi/ghi", readFileSync(join(iso.claude, "settings.json"), "utf8") === c2 && /đã chọn không hỏi lại/.test(a.getOut()));
  await a.quit();

  // 4) chưa cài hook: không hỏi, không tạo gì
  iso = mkIso({}, {}, "ai-agent-island-");
  a = await launch(iso, { extraEnv: { AGENT_ISLAND_STARTUP_ASK: "update" } }); await sleep(9000);
  ok("chưa cài hook: không tạo settings.json/hooks.json, không hỏi", !existsSync(join(iso.claude, "settings.json")) && !existsSync(join(iso.codex, "hooks.json")) && !/hỏi người dùng/.test(a.getOut()));
  await a.quit();
}

// ======================================================================================================== cleanup: đúng lệnh mà trình gỡ NSIS chạy
async function sectionCleanup() {
  console.log("\n== cleanup: app --agent-island-cleanup-hooks (đúng lệnh của installer.nsh) ==");
  const iso = mkIso({}, {}, "ai-agent-island-");
  const { addHooks, hookCommand } = await import("../../../dist/main/cli/hooks-config.js");
  const { addCodexHooks, codexHookCommand } = await import("../../../dist/main/cli/codex-hooks-config.js");
  const hook = join(iso.home, "hook.js");
  const userC = { model: "opus", hooks: { Stop: [{ hooks: [{ type: "command", command: "echo cua-toi" }] }] }, statusLine: { type: "command", command: "my-status" } };
  const cs = join(iso.claude, "settings.json"), ch = join(iso.codex, "hooks.json");
  writeFileSync(cs, JSON.stringify(addHooks(userC, hookCommand(hook), true), null, 2));
  writeFileSync(ch, JSON.stringify(addCodexHooks({ model: "gpt", hooks: { Stop: [{ hooks: [{ type: "command", command: "notify-send" }] }] } }, codexHookCommand(hook, "win32"), { permissions: true }), null, 2));
  const before = readFileSync(cs, "utf8");
  const env = buildEnv(process.env, iso, {});
  const t0 = Date.now();
  const r = spawnSync(electronExe(), [ROOT, `--user-data-dir=${iso.userData}`, "--agent-island-cleanup-hooks"], { env, cwd: iso.profile, timeout: 60_000, windowsHide: true, encoding: "utf8" });
  ok("thoát mã 0, không mở cửa sổ, nhanh", r.status === 0, `mã ${r.status}, ${Date.now() - t0} ms`);
  ok("Claude: trở lại ĐÚNG như trước khi cài (mục của người dùng + status line riêng nguyên vẹn)", JSON.stringify(read(cs)) === JSON.stringify(userC), JSON.stringify(read(cs)).slice(0, 200));
  ok("Claude: có bản sao lưu nguyên văn", baks(iso.claude).length === 1 && readFileSync(join(iso.claude, baks(iso.claude)[0]), "utf8") === before);
  const x = read(ch);
  ok("Codex: hook của người dùng giữ, của Agent Island hết, có sao lưu", JSON.stringify(x).includes("notify-send") && !JSON.stringify(x).includes("agent-island") && x.model === "gpt" && baks(iso.codex).length === 1);
  const r2 = spawnSync(electronExe(), [ROOT, `--user-data-dir=${iso.userData}`, "--agent-island-cleanup-hooks"], { env, cwd: iso.profile, timeout: 60_000, windowsHide: true });
  ok("chạy lần hai: mã 0, không thêm bản sao lưu", r2.status === 0 && baks(iso.claude).length === 1 && baks(iso.codex).length === 1);
  ok("không tạo thư mục dữ liệu app (không khởi động đầy đủ)", !existsSync(join(iso.home, "token")));
  // cấu hình hỏng → mã 1, tệp không đổi
  writeFileSync(cs, "{ hỏng");
  const r3 = spawnSync(electronExe(), [ROOT, `--user-data-dir=${iso.userData}`, "--agent-island-cleanup-hooks"], { env, cwd: iso.profile, timeout: 60_000, windowsHide: true });
  ok("settings.json hỏng: mã 1 (báo lỗi), tệp giữ nguyên", r3.status === 1 && readFileSync(cs, "utf8") === "{ hỏng");
}

// ======================================================================================================== orphan: app chết thì helper có chết theo không
async function sectionOrphan() {
  console.log("\n== orphan: giết tiến trình chính (không kèm cây con) → helper PowerShell còn sống không ==");
  const iso = mkIso({ modules: { ...MODS, media: true, notifications: true, peeks: true } });
  const a = await launch(iso);
  await sleep(6000);
  const before = childrenOf(a.child.pid).filter((c) => /powershell|conhost|node|helper/i.test(c.name) || true);
  const ps = before.filter((c) => /powershell/i.test(c.name));
  info("con trực tiếp của app", before.map((c) => `${c.pid}:${c.name}`).join(" "));
  ok("có ít nhất một helper PowerShell đang chạy (module media)", ps.length >= 1, `${ps.length}`);
  await a.crash();
  await sleep(6000);
  const left = before.filter((c) => alive(c.pid));
  ok("sau khi tiến trình chính chết: KHÔNG còn helper mồ côi (6 s)", left.length === 0, left.map((c) => `${c.pid}:${c.name}`).join(" "));
  for (const c of left) { try { process.kill(c.pid); } catch { /* đã chết */ } }   // dọn nếu còn (đúng PID đã ghi nhận ở trên)
}

const table = { safe: sectionSafe, healthy: sectionHealthy, auto: sectionAuto, delay: sectionDelay, hooks: sectionHooks, cleanup: sectionCleanup, orphan: sectionOrphan };
try {
  for (const [k, fn] of Object.entries(table)) if (want.has(k)) await fn();
} catch (e) { ok("kịch bản chạy hết không ném lỗi", false, e?.stack ?? e); }
finally { for (const i of isos) i.cleanup(); }
const bad = results.filter((r) => !r.pass);
console.log(`\nKẾT QUẢ: ${results.length - bad.length}/${results.length} đạt`);
if (bad.length) console.log("HỎNG:\n - " + bad.map((b) => b.what).join("\n - "));
process.exit(bad.length ? 1 : 0);

// E2E 4 (từ M9): Live Activity — API HTTP/WS loopback, xác thực, đầu vào xấu, hạn mức, độ trễ, hành động, connector tải xuống,
// CLI `island` thật, giao thức island:// (không ghi registry), thu hồi plugin, trang Cài đặt › Live Activity.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { httpCall } from "../lib/cdp.mjs";
import { ROOT, electronExe, freePort, startScenario, sleep } from "../lib/app.mjs";

const S = await startScenario("s4-live");
await S.run(async () => {
  const LAPORT = await freePort();
  await S.start({ config: (L) => ({ modules: { liveactivity: true }, features: { la: { enabled: true, port: LAPORT, integrations: { downloads: { enabled: true, dir: join(L.tmp, "dl") } } } } }), files: { "dl/.keep": "" } });
  const T = S.app.tmp, HOME = S.app.home;
  await sleep(3000);

  const la = (method, path, { token, body, headers = {}, raw } = {}) => httpCall({ port: LAPORT, path, method, body, raw, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } });
  const act = (id, extra = {}) => ({ id, kind: "progress", title: `Build ${id}`, progress: 0.4, expiresIn: 600, ...extra });

  const s0 = await S.snap();
  S.ok("mảnh cài đặt `la` có trong snapshot", s0.settings.features?.la?.enabled === true, JSON.stringify(s0.settings.features?.la ?? {}).slice(0, 120));
  const st = await S.ns("la", "status");
  S.ok("la:status: nghe đúng cổng loopback", st.listening === true && st.port === LAPORT, JSON.stringify(st));
  const h = await la("GET", "/v1/health");
  S.ok("GET /v1/health không cần token", h.status === 200 && h.json?.ok === true, h.body.slice(0, 80));

  await S.ev(`window.__laT = []; window.island.la.on("activities", (a) => { window.__laT.push(Date.now()); window.__laLast = a; }); return true`);

  // Plugin + token
  const cr = await S.ns("la", "pluginCreate", { name: "e2e-build", permissions: ["liveActivity.write", "actions.callback"] });
  S.ok("la:pluginCreate trả token một lần (ail_…)", /^ail_/.test(cr.token ?? "") && cr.plugin?.id === "e2e-build");
  const TOKEN = cr.token;
  const plist = JSON.stringify(await S.ns("la", "plugins"));
  S.ok("danh sách plugin không lộ token/băm", !plist.includes(TOKEN) && !/tokenHash/.test(plist));
  const regFile = join(HOME, "la-plugins.json");
  S.ok("tệp plugin chỉ giữ băm, không giữ token", existsSync(regFile) && !readFileSync(regFile, "utf8").includes(TOKEN));

  // Xác thực
  S.ok("không token → 401", (await la("POST", "/v1/activities", { body: act("a") })).status === 401);
  S.ok("token sai → 401", (await la("POST", "/v1/activities", { token: "ail_" + "x".repeat(43), body: act("a") })).status === 401);
  S.ok("token trong URL không được nhận → 401", (await la("POST", "/v1/activities?token=" + TOKEN, { body: act("a") })).status === 401);
  S.ok("Origin lạ → 403", (await la("POST", "/v1/activities", { token: TOKEN, body: act("a"), headers: { origin: "https://evil.example" } })).status === 403);
  S.ok("Host lạ (DNS rebinding) → 403", (await la("POST", "/v1/activities", { token: TOKEN, body: act("a"), headers: { host: "evil.example" } })).status === 403);

  // Đẩy hợp lệ + độ trễ
  const lat = [];
  for (let i = 0; i < 12; i++) {
    await S.ev(`window.__laT.length = 0; return true`);
    const t0 = Date.now();
    const r = await la("POST", "/v1/activities", { token: TOKEN, body: act("lat", { progress: i / 12 }) });
    if (r.status !== 200) { S.ok("POST hợp lệ", false, r.body); break; }
    let tR = 0; for (let k = 0; k < 100 && !tR; k++) { tR = await S.ev(`return window.__laT[0] ?? 0`); if (!tR) await sleep(5); }
    lat.push(tR ? tR - t0 : 9999);
    await sleep(600); // dưới 2 lần/giây (hạn mức tần suất)
  }
  lat.sort((a, b) => a - b);
  const med = lat[Math.floor(lat.length / 2)], mx = lat[lat.length - 1];
  S.ok(`độ trễ POST → renderer < 200 ms (trung vị ${med} ms, tối đa ${mx} ms)`, med < 200 && mx < 400, lat.join(","));
  S.info("độ trễ Live Activity (ms)", `trung vị ${med}, tối đa ${mx}, mẫu ${lat.length}`);
  S.ok("cập nhật cùng id không tạo thêm", [200, 429].includes((await la("POST", "/v1/activities", { token: TOKEN, body: act("lat") })).status));
  await sleep(700);
  const lst = await la("GET", "/v1/activities", { token: TOKEN });
  S.ok("GET /v1/activities chỉ trả activity của plugin gọi", lst.status === 200 && lst.json?.activities?.length === 1 && lst.json.activities[0].source === "e2e-build", lst.body.slice(0, 160));
  const la1 = (await S.snap()).data?.liveactivity?.activities ?? [];
  S.ok("snapshot.data.liveactivity chứa activity", la1.some((a) => a.id === "lat" && a.sourceName), JSON.stringify(la1[0] ?? {}).slice(0, 160));

  // Đầu vào xấu
  S.ok("JSON hỏng → 400", (await la("POST", "/v1/activities", { token: TOKEN, raw: "{xx" })).status === 400);
  await sleep(600);
  S.ok("sai schema → 422", (await la("POST", "/v1/activities", { token: TOKEN, body: { id: "b", kind: "nope", title: "x", expiresIn: 10 } })).status === 422);
  await sleep(600);
  S.ok("thiếu expiresIn → 422", (await la("POST", "/v1/activities", { token: TOKEN, body: { id: "b", kind: "status", title: "x" } })).status === 422);
  await sleep(600);
  S.ok("SVG độc → 422", (await la("POST", "/v1/activities", { token: TOKEN, body: act("svg", { icon: "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>" }) })).status === 422);
  await sleep(600);
  const big = await la("POST", "/v1/activities", { token: TOKEN, raw: JSON.stringify(act("big", { subtitle: "x".repeat(30000) })) }).catch((e) => ({ status: "closed:" + e.code }));
  S.ok("thân quá lớn → 413 hoặc bị đóng", big.status === 413 || String(big.status).startsWith("closed"), String(big.status));
  await sleep(600);
  const burst = await Promise.all(Array.from({ length: 10 }, (_, i) => la("POST", "/v1/activities", { token: TOKEN, body: act("burst" + i) })));
  const codes = burst.map((r) => r.status);
  S.ok("đẩy dồn dập bị 429, island không sập", codes.includes(429) && codes.filter((c) => c === 200).length <= 5, codes.join(","));
  S.ok("429 có Retry-After", burst.filter((r) => r.status === 429).every((r) => r.headers["retry-after"] !== undefined));
  S.ok("sau burst còn ≤ 5 activity của plugin", (await S.ns("la", "status")).activityCount <= 5);

  // Tab Live
  await sleep(1200);
  await S.inv("open:tab", "liveact"); await sleep(1800);
  const txt = await S.ev("return document.body.innerText");
  S.ok("tab Live hiện activity của plugin", /Build/.test(txt), txt.replace(/\s+/g, " ").slice(0, 200));
  await S.shot("s4-island-live.png");

  // DELETE
  S.ok("DELETE /v1/activities/:id", (await la("DELETE", "/v1/activities/lat", { token: TOKEN })).status === 200);
  S.ok("DELETE id không tồn tại không lỗi (idempotent)", (await la("DELETE", "/v1/activities/khong-co", { token: TOKEN })).status === 200);

  // WebSocket + hành động
  const wsMsgs = [];
  const wc = new WebSocket(`ws://127.0.0.1:${LAPORT}/v1/ws`);
  await new Promise((r, j) => { wc.onopen = r; wc.onerror = () => j(new Error("ws lỗi")); });
  wc.onmessage = (m) => wsMsgs.push(JSON.parse(m.data));
  wc.send(JSON.stringify({ type: "auth", token: TOKEN })); await sleep(400);
  S.ok("WS: ready sau auth", wsMsgs.some((m) => m.type === "ready"), JSON.stringify(wsMsgs));
  wc.send(JSON.stringify({ type: "push", ref: "r1", activity: act("wsact", { actions: [{ id: "stop", label: "Dừng" }] }) })); await sleep(500);
  S.ok("WS: ack", wsMsgs.some((m) => m.type === "ack" && m.ref === "r1"), JSON.stringify(wsMsgs.slice(-2)));
  const dl = await S.ns("la", "action", { activityId: "e2e-build:wsact", actionId: "stop" }); await sleep(400);
  S.ok("la:action chuyển nút bấm về plugin qua WS", dl?.delivered === true && wsMsgs.some((m) => m.type === "action" && m.actionId === "stop"), JSON.stringify([dl, wsMsgs.slice(-1)]));

  // Connector tải xuống
  writeFileSync(join(T, "dl", "file-lon.zip.crdownload"), "x".repeat(2048)); await sleep(2500);
  S.ok("connector downloads tạo activity khi có .crdownload", (await S.ns("la", "activities")).some((a) => a.source === "builtin:downloads"));
  const cons = await S.ns("la", "connectors");
  S.ok("la:connectors: downloads chạy, obs tắt", cons.find((c) => c.id === "downloads")?.status === "running" && cons.find((c) => c.id === "obs")?.status === "off", JSON.stringify(cons.map((c) => c.id + ":" + c.status)));
  S.ok("webhook khi connector ci tắt → từ chối", [401, 403, 404].includes((await la("POST", "/v1/webhook/github", { raw: "{}" })).status));

  // Bí mật connector
  await S.ns("la", "setSecret", { connector: "obs", name: "password", value: "mat-khau-thu-123" }).catch(() => {});
  const hs = await S.ns("la", "hasSecret", { connector: "obs", name: "password" });
  const secFile = join(HOME, "la-secrets.json");
  S.ok("bí mật connector lưu mã hóa (không rõ) trên đĩa", hs === true && existsSync(secFile) && !readFileSync(secFile, "utf8").includes("mat-khau-thu-123"), `hasSecret=${hs}`);
  await S.ns("la", "clearSecret", { connector: "obs", name: "password" }).catch(() => {});

  // CLI thật (dist)
  const cli = join(ROOT, "dist/main/cli/island.js");
  if (existsSync(cli)) {
    const e2 = { ...process.env, ISLAND_TOKEN: TOKEN, ISLAND_PORT: String(LAPORT) };
    await S.ev(`window.__laT.length = 0; return true`);
    const t0 = Date.now();
    const rr = spawnSync(process.execPath, [cli, "push", "--id", "cli1", "--title", "Từ CLI", "--progress", "0.7", "--expires", "120"], { env: e2, encoding: "utf8" });
    let tR = 0; for (let k = 0; k < 100 && !tR; k++) { tR = await S.ev(`return window.__laT[0] ?? 0`); if (!tR) await sleep(10); }
    S.ok(`island push (CLI thật) → thoát 0, hiện trên island (${tR ? tR - t0 : "?"} ms gồm khởi động node)`, rr.status === 0 && tR > 0, (rr.stdout + rr.stderr).slice(0, 160));
    S.ok("CLI không in token", !(rr.stdout + rr.stderr).includes(TOKEN));
    const rl = spawnSync(process.execPath, [cli, "list"], { env: e2, encoding: "utf8" });
    S.ok("island list thấy activity vừa đẩy", rl.status === 0 && /cli1/.test(rl.stdout), rl.stdout.slice(0, 120));
    const bad = spawnSync(process.execPath, [cli, "ping"], { env: { ...process.env, ISLAND_TOKEN: TOKEN, ISLAND_PORT: String(await freePort()) }, encoding: "utf8" });
    S.ok("CLI báo mã 2 khi cổng không mở", bad.status === 2, String(bad.status));
  } else S.ok("dist/main/cli/island.js có sẵn", false, "chưa build");

  // island:// qua bản thứ hai (cùng thư mục dữ liệu cô lập). la.protocol=false ⇒ app không đăng ký giao thức, không ghi registry.
  await S.ev(`window.__tabs = []; window.island.onOpenTab((id) => window.__tabs.push(id)); return true`);
  await S.inv("settings:set", { features: { la: { ...(await S.snap()).settings.features.la, protocol: false } } });
  const second = spawn(electronExe(), [ROOT, `--user-data-dir=${S.app.iso.userData}`, "island://open/calendar"], { cwd: S.app.iso.profile, env: S.app.env, stdio: "ignore" });
  await sleep(4000);
  const tabs = await S.ev(`return window.__tabs`);
  S.ok("island:// bị bỏ qua khi người dùng chưa bật đăng ký (la.protocol=false)", tabs.length === 0, JSON.stringify(tabs));
  const second2 = spawn(electronExe(), [ROOT, `--user-data-dir=${S.app.iso.userData}`, "island://open/..%2f..%2fx"], { cwd: S.app.iso.profile, env: S.app.env, stdio: "ignore" });
  await sleep(3500);
  S.ok("island:// độc bị bỏ qua", (await S.ev(`return window.__tabs`)).length === tabs.length);
  for (const p of [second, second2]) { try { if (p.exitCode === null) p.kill(); } catch { /* đã thoát */ } } // chỉ tiến trình do chính mình mở

  // Thu hồi: activity biến mất NGAY, token chết
  const before = (await S.ns("la", "activities")).filter((a) => a.source === "e2e-build").length;
  await S.ev(`window.__laT.length = 0; return true`);
  const tR0 = Date.now();
  await S.ns("la", "pluginRevoke", "e2e-build");
  let tRv = 0; for (let k = 0; k < 100 && !tRv; k++) { tRv = await S.ev(`return window.__laT[0] ?? 0`); if (!tRv) await sleep(5); }
  const after = (await S.ns("la", "activities")).filter((a) => a.source === "e2e-build").length;
  S.ok(`thu hồi plugin: activity biến mất ngay (${tRv ? tRv - tR0 : "?"} ms), trước ${before} sau ${after}`, before > 0 && after === 0 && tRv > 0);
  S.ok("token đã thu hồi → 401/403", [401, 403].includes((await la("POST", "/v1/activities", { token: TOKEN, body: act("z") })).status));
  await sleep(500);
  S.ok("WS của plugin bị thu hồi nhận revoked/đóng", wsMsgs.some((m) => m.type === "revoked") || wc.readyState > 1, JSON.stringify(wsMsgs.slice(-2)));
  try { wc.close(); } catch { /* đã đóng */ }

  // Cài đặt › Live Activity
  const sw = await S.openSettings();
  S.ok("cửa sổ Cài đặt mở", !!sw);
  if (sw) {
    await sleep(800);
    const clicked = await sw.body(`const b=[...document.querySelectorAll('button,a,[role=tab]')].find(x=>/^Live Activity$/.test(x.textContent.trim())); if(!b) return false; b.click(); return true`);
    await sleep(1500);
    const body = await sw.body("return document.body.innerText");
    S.ok("Cài đặt có mục Live Activity", clicked === true);
    S.ok("trang có cổng + plugin + tích hợp", /127\.0\.0\.1/.test(body) && /Plugin/.test(body) && /OBS/.test(body) && /Jira/.test(body), body.replace(/\s+/g, " ").slice(0, 160));
    await S.shot("s4-settings-live.png", sw);
  }
  S.ok("không ngoại lệ JS ở các cửa sổ", S.exceptions().length === 0, S.exceptions().join(" | ").slice(0, 400));
});

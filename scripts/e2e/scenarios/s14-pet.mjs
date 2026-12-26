// E2E 14: thú cưng theo chuột trong app thật. Vị trí chuột được giả lập trong main (không đụng chuột thật của người đang dùng máy):
// cửa sổ phủ mở/đóng theo công tắc, bám theo chuột, nhịp khung đều, nghỉ thì gần như không tốn CPU, đổi nhân vật và cỡ tại chỗ, trang Cài đặt.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Cdp, getJson } from "../lib/cdp.mjs";
import { arrowHash } from "../lib/cursor.mjs";
import { freePort, startScenario, sleep } from "../lib/app.mjs";

const OUT = process.env.PET_OUT ?? "";
const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
const S = await startScenario("s14-pet", { timeoutMs: 180_000 });
await S.run(async () => {
  if (process.platform !== "win32") return S.skip("chỉ Windows");
  const inspect = await freePort();
  await S.start({ extraArgs: [`--inspect=${inspect}`], config: { motion: "full", features: { symbi: { pet: false, sleepSec: 10 } } } });
  await sleep(2500);
  const tg = (await getJson(inspect, "/json/list")).find((t) => t.webSocketDebuggerUrl);
  const m = S.track(await Cdp.connect(tg.webSocketDebuggerUrl, { label: "main" }));
  await m.send("Runtime.enable");
  await m.eval(`(()=>{ const e = process.mainModule.require('electron'); globalThis.__e = e; const b = e.screen.getPrimaryDisplay().bounds;
    globalThis.__p = { x: Math.round(b.width/2), y: Math.round(b.height/2) }; globalThis.__path = null;
    e.screen.getCursorScreenPoint = () => { if (__path) { const t = (performance.now()-__path.t0)/1000; return { x: Math.round(b.width/2 + Math.sin(t*__path.w)*__path.r), y: Math.round(b.height/2 + Math.sin(2*t*__path.w)*__path.r*0.35) }; } return __p; };
    globalThis.__pet = () => e.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('symbi-overlay')); return true; })()`);
  const pet = async () => JSON.parse(await m.eval("JSON.stringify(__pet() ? { b: __pet().getBounds(), v: __pet().isVisible(), o: __pet().getOpacity() } : null)"));
  const set = (patch) => S.c.eval(`window.island.invoke("settings:set", { features: { symbi: ${JSON.stringify(patch)} } }).then(() => true)`);
  // chia theo tiến trình để biết tốn ở đâu: chính, vẽ (GPU), các trang
  let split = "";
  const cpu = async (ms) => { await m.eval("__e.app.getAppMetrics().length"); await sleep(ms); const rows = JSON.parse(await m.eval("JSON.stringify(__e.app.getAppMetrics().map((x) => [x.type, x.cpu.percentCPUUsage]))")), n = Number(await m.eval("process.mainModule.require('os').cpus().length")), by = {}; for (const [k, v] of rows) by[k] = (by[k] ?? 0) + v * n; split = Object.entries(by).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(" "); return rows.reduce((a, [, v]) => a + v, 0) * n; };

  S.ok("mặc định không có cửa sổ thú cưng", (await pet()) === null);
  const base = await cpu(3000);
  await set({ pet: true });
  await sleep(2500);
  const first = await pet();
  S.ok("bật: cửa sổ hiện, không trong suốt hẳn", !!first && first.v && first.o === 1, JSON.stringify(first));
  const o = S.track(await S.app.waitPage(/symbi-overlay/, 8000, "pet"));
  await o.eval(`(()=>{ globalThis.__t = []; globalThis.__f = null; window.island.symbi.on("frame", (f) => { __t.push(performance.now()); __f = f; }); return true; })()`);
  const shot = async (n) => { if (!OUT) return; mkdirSync(OUT, { recursive: true }); const d = await o.eval("document.getElementById('symbi').toDataURL()"); writeFileSync(join(OUT, `${n}.png`), Buffer.from(d.split(",")[1], "base64")); };
  const inked = () => o.eval(`(()=>{ const c = document.getElementById('symbi'), d = c.getContext('2d').getImageData(0,0,c.width,c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++; return n; })()`);
  S.ok("có hình trên canvas", (await inked()) > 1500, String(await inked()));

  for (const kind of ["venom", "cat", "dog"]) {
    await set({ kind }); await sleep(400);
    for (const [name, w, r] of [["đi", 1.2, 160], ["chạy", 3.2, 420]]) {
      await m.eval(`__path = { t0: performance.now(), w: ${w}, r: ${r} }; true`); await sleep(500);
      await o.eval("__t.length = 0, true");
      const used = await cpu(3000), t = JSON.parse(await o.eval("JSON.stringify(__t)")), gaps = t.slice(1).map((v, i) => v - t[i]);
      const f = JSON.parse(await o.eval("JSON.stringify(__f)"));
      S.info(`${kind} ${name}`, `${(t.length / 3).toFixed(0)} khung/s, p50 ${q(gaps, 0.5).toFixed(1)} p95 ${q(gaps, 0.95).toFixed(1)} max ${Math.max(...gaps).toFixed(0)} ms, CPU ${used.toFixed(0)}% một lõi (nền ${base.toFixed(0)}%; ${split}), act ${f.act}`);
      S.ok(`${kind} ${name}: đủ nhịp và đều`, t.length / 3 >= 45 && q(gaps, 0.95) < 34, `${(t.length / 3).toFixed(0)} khung/s`);
      S.ok(`${kind} ${name}: thân bám sát con trỏ`, Math.hypot(f.x - f.cx, f.y - f.cy) < 260, `${Math.hypot(f.x - f.cx, f.y - f.cy).toFixed(0)}px`);
      await shot(`${kind}-${name}`);
    }
    await m.eval("__path = null, true"); await sleep(1200); await shot(`${kind}-đứng`);
  }
  // cú bấm, cuộn thật của người đang dùng máy vẫn lọt vào app: thử lại vài lần, chỉ cần có một lúc yên
  let calm = false; for (let i = 0; i < 6 && !calm; i++) { const still = await pet(); await sleep(600); calm = JSON.stringify((await pet()).b) === JSON.stringify(still.b); }
  S.ok("chuột đứng yên: cửa sổ đứng yên", calm);
  await set({ size: 180 }); await sleep(700);
  const big = await pet(); S.ok("đổi cỡ tại chỗ", big.b.width >= 538 && big.v, JSON.stringify(big.b)); await shot("to-180");
  await set({ size: 100 });
  await sleep(10_500); for (let i = 0; i < 30 && (await o.eval("__f.act")) !== "sleep"; i++) await sleep(1000);
  await sleep(1000);
  const slept = JSON.parse(await o.eval("JSON.stringify(__f)"));
  await o.eval("globalThis.__acts = [], window.island.symbi.on('frame', (f) => __acts.push(f.act)), true");
  // lúc mới ngủ tiến trình chính còn một đợt việc chừng 8 giây, và chuột thật của người dùng có thể đánh thức: chỉ tính khoảng ngủ trọn, tối đa 12 khoảng
  const more = []; let frames = 0, woken = 0;
  for (let i = 0; i < 12 && !(more.length && Math.min(...more) - base < 9); i++) { await o.eval("__acts.length = 0, true"); const v = await cpu(4000), a = JSON.parse(await o.eval("JSON.stringify(__acts)")); if (a.every((x) => x === "sleep")) { more.push(v); frames = a.length; } else woken++; }
  const rest = more.length ? Math.min(...more) : 999;
  S.ok("nghỉ đủ lâu thì ngủ", slept.act === "sleep", slept.act); await shot("ngủ");
  S.info("CPU khi ngủ", `${rest.toFixed(1)}% một lõi (nền ${base.toFixed(1)}%), ${frames} khung/4 s, ${more.length} khoảng ngủ trọn, ${woken} khoảng bị đánh thức`);
  S.ok("ngủ: gần như không tốn thêm CPU", rest - base < 9, `${(rest - base).toFixed(1)}%`);
  await m.eval("__p = { x: __p.x + 120, y: __p.y }, true"); await sleep(250);
  S.ok("chuột động đậy: tỉnh dậy ngay", (await o.eval("__f.act")) !== "sleep", await o.eval("__f.act"));
  // ẩn con trỏ: hình mũi tên của Windows đổi thành chấm mờ, tắt là trả lại đúng hình cũ (chỉ đổi hình, không đụng vị trí chuột)
  const arrow0 = arrowHash();
  await set({ hideCursor: true }); await sleep(2500); const arrow1 = arrowHash(); S.ok("ẩn con trỏ: mũi tên của Windows được thay", arrow0 !== "" && arrow1 !== arrow0, `${arrow0} → ${arrow1}`);
  await set({ hideCursor: false }); await sleep(1500); S.ok("tắt ẩn con trỏ: trả lại đúng mũi tên cũ", arrowHash() === arrow0);
  await set({ hideCursor: true }); await sleep(1500); S.ok("bật lại vẫn ẩn", arrowHash() !== arrow0);
  await set({ pet: false }); await sleep(1500);
  S.ok("tắt: cửa sổ đóng hẳn", (await pet()) === null);
  S.ok("tắt thú cưng: con trỏ cũ trở lại", arrowHash() === arrow0); await set({ hideCursor: false });
  // trang Cài đặt: khung thử vẽ được, bấm nút hành động có phản ứng, không tràn ngang
  const all = (patch) => S.c.eval(`window.island.invoke("settings:set", ${JSON.stringify(patch)}).then(() => true)`);
  const st = await S.openSettings();
  const stage = `document.querySelector(".pet-stage canvas")`;
  await S.waitFor(st, "document.querySelectorAll('button.nav').length === 8", 15_000, "trang Cài đặt");
  await st.eval(`[...document.querySelectorAll("button.nav")].find((b) => /Giao diện|Appearance/.test(b.textContent)).click(), true`);
  await S.waitFor(st, `!!${stage}`, 15_000, "khung thử trong Cài đặt");
  await sleep(600);
  const seen = () => st.eval(`(()=>{ const c = ${stage}; if (!c) return -1; const d = c.getContext("2d").getImageData(0,0,c.width,c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++; return n; })()`);
  await st.eval(`${stage}?.scrollIntoView({ block: "center" }), true`); await sleep(900);
  S.ok("Cài đặt: khung thử có hình", (await seen()) > 800, String(await seen()));
  S.ok("Cài đặt: đủ nút hành động", (await st.eval(`document.querySelectorAll(".pet-actions button").length`)) === 13);
  for (const [n, theme, language, kind] of [["toi-vi", "dark", "vi", "venom"], ["sang-en", "light", "en", "cat"]]) {
    await all({ language, languageAuto: false, features: { ui: { scheme: theme }, } }); await sleep(500);
    const label = kind === "cat" ? /^(Mèo đen|Black cat)$/ : /^Venom$/;
    await st.eval(`[...document.querySelectorAll("button, [role=radio]")].find((b) => ${label}.test(b.textContent.trim()))?.click(), true`); await sleep(700);
    S.ok(`Cài đặt ${n}: chọn nhân vật được lưu`, (await S.c.eval(`window.island.invoke("settings:get").then((s) => (s.settings ?? s).features.symbi.kind)`)) === kind);
    S.ok(`Cài đặt ${n}: sáu chấm màu khác nhau`, (await st.eval(`new Set([...document.querySelectorAll(".pet-dot")].map((d) => getComputedStyle(d).backgroundColor)).size`)) === 6);
    await st.eval(`${stage}.scrollIntoView({ block: "center" }), document.querySelectorAll(".pet-actions button")[8].click(), true`); await sleep(500);
    S.ok(`Cài đặt ${n}: không tràn ngang`, await st.eval(`document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelector(".pet-stage").scrollWidth <= document.querySelector(".pet-stage").clientWidth + 1`));
    await S.shot(`s14-cai-dat-${n}.png`, st);
    await st.eval(`${stage}.closest(".pet-stage").scrollIntoView({ block: "start" }), true`); await sleep(200); await S.shot(`s14-cai-dat-${n}-duoi.png`, st);
  }
});

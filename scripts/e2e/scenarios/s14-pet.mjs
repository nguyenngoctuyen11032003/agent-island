// E2E 14: thú cưng theo chuột trong app thật. Vị trí chuột được giả lập trong main (không đụng chuột thật của người đang dùng máy):
// cửa sổ phủ mở/đóng theo công tắc, bám theo chuột, nhịp khung đều theo tần số quét, cửa sổ và hình cùng một chỗ, thú cưng làm con trỏ thì con trỏ Windows thành bóng mờ còn thú cưng giữ cỡ và bám sát, nghỉ thì gần như không tốn CPU, vào menu Start (giả lập tin của tiến trình phụ) thì né đi mà con trỏ vẫn là bóng, máy đuối thì tự hạ chất lượng, đổi nhân vật và cỡ tại chỗ, trang Cài đặt.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Cdp, getJson } from "../lib/cdp.mjs";
import { arrowHash, restoreCursors } from "../lib/cursor.mjs";
import { freePort, startScenario, sleep } from "../lib/app.mjs";

const OUT = process.env.PET_OUT ?? "";
const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
const S = await startScenario("s14-pet", { timeoutMs: 270_000 });
await S.run(async () => {
  if (process.platform !== "win32") return S.skip("chỉ Windows");
  const inspect = await freePort();
  await S.start({ extraArgs: [`--inspect=${inspect}`], config: { motion: "full", features: { symbi: { pet: false, sleepSec: 10 } } } });
  await sleep(2500);
  const tg = (await getJson(inspect, "/json/list")).find((t) => t.webSocketDebuggerUrl);
  const m = S.track(await Cdp.connect(tg.webSocketDebuggerUrl, { label: "main" }));
  await m.send("Runtime.enable");
  // cú bấm, cuộn, hình con trỏ thật của người đang dùng máy không lọt vào app: chỉ nhận tin tiến trình phụ báo về chính nó; tin giả đưa qua __feed
  await m.eval(`(()=>{ const e = process.mainModule.require('electron'); globalThis.__e = e; const b = e.screen.getPrimaryDisplay().bounds;
    globalThis.__p = { x: Math.round(b.width/2), y: Math.round(b.height/2) }; globalThis.__path = null;
    e.screen.getCursorScreenPoint = () => { if (__path) { const t = (performance.now()-__path.t0)/1000; return { x: Math.round(b.width/2 + Math.sin(t*__path.w)*__path.r), y: Math.round(b.height/2 + Math.sin(2*t*__path.w)*__path.r*0.35) }; } return __p; };
    const cp = process.mainModule.require('node:child_process'), spawn = cp.spawn; cp.spawn = (...a) => { const p = spawn(...a); if (JSON.stringify(a).includes('symbi-input')) { const on = p.stdout.on.bind(p.stdout); p.stdout.on = (ev, fn) => { if (ev !== 'data') return on(ev, fn); globalThis.__feed = fn; return on(ev, (d) => { const own = String(d).split('\\n').filter((x) => /^(K |E|R\\s*$)/.test(x)); if (own.length) fn(own.join('\\n') + '\\n'); }); }; } return p; };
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
  await o.eval(`(()=>{ globalThis.__t = []; globalThis.__far = []; globalThis.__acts = []; globalThis.__f = null; window.addEventListener("symbi:drawn", ({ detail: { f, q, level } }) => { __t.push(performance.now()); __far.push(Math.hypot(f.x - f.cx, f.y - f.cy)); __acts.push(f.act); __f = { ...f, q, level }; }); return true; })()`);
  const shot = async (n) => { if (!OUT) return; mkdirSync(OUT, { recursive: true }); const d = await o.eval("document.getElementById('symbi').toDataURL()"); writeFileSync(join(OUT, `${n}.png`), Buffer.from(d.split(",")[1], "base64")); };
  const inked = () => o.eval(`(()=>{ const c = document.getElementById('symbi'), d = c.getContext('2d').getImageData(0,0,c.width,c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++; return n; })()`);
  S.ok("có hình trên canvas", (await inked()) > 1500, String(await inked()));

  // màn hình chậm hơn 60 Hz thì chỉ đòi được đúng nhịp của nó
  const hz = Number(await m.eval("__e.screen.getPrimaryDisplay().displayFrequency")) || 60, least = Math.min(58, hz * 0.96), slowest = Math.max(20, 1200 / hz);
  /** rê chuột theo quỹ đạo, đo ba giây: số khung, độ đều, khoảng cách tới con trỏ. Ba giây đầu để con vật để ý rồi mới nhấc chân (mèo có lúc ngồi nhìn theo, Umbra rình một nhịp); quá đó mà chưa theo kịp là hỏng */
  const ride = async (label, w, r, reach, patience = 0) => {
    await m.eval(`__path = { t0: performance.now(), w: ${w}, r: ${r} }; true`); await sleep(3000);
    // cứ chừng chín lần thì một lần mèo ngồi nhìn theo quá ba giây mới nhấc chân: đợi nó đi rồi mới đo
    for (let i = 0; i < patience; i++) { await o.eval("__acts.length = 0, true"); await sleep(1000); if (JSON.parse(await o.eval("JSON.stringify(__acts)")).every((x) => x !== "idle")) break; }
    await o.eval("__t.length = __far.length = 0, true"); const from = performance.now();
    const used = await cpu(3000), { t, far, f } = JSON.parse(await o.eval("JSON.stringify({ t: __t, far: __far, f: __f })")), fps = (t.length * 1000) / (performance.now() - from), gaps = t.slice(1).map((v, i) => v - t[i]), p95 = q(gaps, 0.95);
    S.info(label, `${fps.toFixed(0)} khung/s trên màn hình ${hz} Hz, p50 ${q(gaps, 0.5).toFixed(1)} p95 ${p95.toFixed(1)} max ${Math.max(...gaps).toFixed(0)} ms, cách con trỏ p95 ${q(far, 0.95).toFixed(0)}px, CPU ${used.toFixed(0)}% một lõi (nền ${base.toFixed(0)}%; ${split}), act ${f.act}, mức ${JSON.stringify(f.q)}`);
    S.ok(`${label}: đủ nhịp và đều`, fps >= least && p95 <= slowest, `${fps.toFixed(0)} khung/s, p95 ${p95.toFixed(1)} ms`);
    S.ok(`${label}: thân bám sát con trỏ`, q(far, 0.95) < reach, `p95 ${q(far, 0.95).toFixed(0)}px`);
  };
  for (const kind of ["venom", "cat", "dog"]) {
    await set({ kind }); await sleep(400);
    for (const [name, w, r, reach] of [["đi", 1.2, 160, 110], ["chạy", 3.2, 420, 200]]) {
      await ride(`${kind} ${name}`, w, r, reach, kind === "cat" ? 8 : 0);
      await shot(`${kind}-${name}`);
    }
    await m.eval("__path = null, true"); await sleep(1200); await shot(`${kind}-đứng`);
  }
  // thú cưng có thể đang tự làm trò: thử lại vài lần, chỉ cần có một lúc yên
  let calm = false; for (let i = 0; i < 6 && !calm; i++) { const still = await pet(); await sleep(600); calm = JSON.stringify((await pet()).b) === JSON.stringify(still.b); }
  S.ok("chuột đứng yên: cửa sổ đứng yên", calm);
  const spot = await pet(), last = JSON.parse(await o.eval("JSON.stringify(__f)")); S.ok("cửa sổ nằm đúng chỗ của khung vừa vẽ", spot.b.x === last.wx && spot.b.y === last.wy, `${spot.b.x},${spot.b.y} và ${last.wx},${last.wy}`);
  await set({ size: 180 }); await sleep(700);
  const big = await pet(); S.ok("đổi cỡ tại chỗ", big.b.width >= 538 && big.v, JSON.stringify(big.b)); await shot("to-180");
  await set({ size: 100 });
  await sleep(10_500); for (let i = 0; i < 30 && (await o.eval("__f.act")) !== "sleep"; i++) await sleep(1000);
  await sleep(1000);
  const slept = JSON.parse(await o.eval("JSON.stringify(__f)"));
  // lúc mới ngủ tiến trình chính còn một đợt việc chừng 8 giây: chỉ tính khoảng ngủ trọn, tối đa 12 khoảng
  const more = []; let frames = 0, woken = 0;
  for (let i = 0; i < 12 && !(more.length && Math.min(...more) - base < 9); i++) { await o.eval("__acts.length = 0, true"); const v = await cpu(4000), a = JSON.parse(await o.eval("JSON.stringify(__acts)")); if (a.every((x) => x === "sleep")) { more.push(v); frames = a.length; } else woken++; }
  const rest = more.length ? Math.min(...more) : 999;
  S.ok("nghỉ đủ lâu thì ngủ", slept.act === "sleep", slept.act); await shot("ngủ");
  S.info("CPU khi ngủ", `${rest.toFixed(1)}% một lõi (nền ${base.toFixed(1)}%), ${frames} khung/4 s, ${more.length} khoảng ngủ trọn, ${woken} khoảng bị đánh thức`);
  S.ok("ngủ: gần như không tốn thêm CPU", rest - base < 9, `${(rest - base).toFixed(1)}%`);
  await m.eval("__p = { x: __p.x + 120, y: __p.y }, true"); await sleep(250);
  S.ok("chuột động đậy: tỉnh dậy ngay", (await o.eval("__f.act")) !== "sleep", await o.eval("__f.act"));
  // thú cưng làm con trỏ: hình mũi tên của Windows đổi thành bóng mờ, tắt là trả lại đúng hình cũ (chỉ đổi hình, không đụng vị trí chuột)
  const arrow0 = arrowHash(), plain = await pet(), before = await inked();
  await set({ hideCursor: true }); await sleep(2500); const arrow1 = arrowHash(); S.ok("thú cưng làm con trỏ: mũi tên của Windows được thay", arrow0 !== "" && arrow1 !== arrow0, `${arrow0} → ${arrow1}`);
  const same = await pet(), full = await o.eval("__f.scale"), dots = await inked(); S.ok("thú cưng làm con trỏ: thú cưng và cửa sổ giữ nguyên cỡ", full === 1 && same.v && same.b.width === plain.b.width && dots > before * 0.5, `cỡ ${full}, cửa sổ ${plain.b.width} → ${same.b.width}px, ${before} → ${dots} điểm`); await shot("làm-con-trỏ");
  await ride("làm con trỏ, chạy", 3.2, 420, 90); await m.eval("__path = null, true"); await sleep(800);
  // con trỏ vào menu Start: giả lập đúng dòng tin mà tiến trình phụ in ra, không mở menu thật của người đang dùng máy
  const start = (on) => m.eval(`__feed("A ${on ? 1 : 0}\\n"), true`);
  await o.eval("__t.length = 0, true"); await start(true); await sleep(400);
  const hid = JSON.parse(await o.eval("JSON.stringify(__f)")), left = await inked(), back = arrowHash();
  S.ok("vào menu Start: thú cưng tan hẳn, con trỏ vẫn là bóng", hid.life === 0 && left === 0 && back === arrow1, `độ hiện ${hid.life}, ${left} điểm, ${back}`);
  await o.eval("__t.length = 0, true"); await m.eval("__p = { x: __p.x + 300, y: __p.y - 200 }, true"); await sleep(2500); S.ok("ở trong menu Start: không vẽ khung nào", (await o.eval("__t.length")) === 0, String(await o.eval("__t.length")));
  await o.eval("__far.length = 0, true"); await start(false); await sleep(600);
  const seenAgain = JSON.parse(await o.eval("JSON.stringify({ f: __f, far: Math.max(...__far) })")); S.ok("ra khỏi menu Start: hiện lại ngay cạnh con trỏ, con trỏ vẫn là bóng", seenAgain.f.life === 1 && seenAgain.far < 90 && arrowHash() === arrow1, `độ hiện ${seenAgain.f.life}, xa nhất ${seenAgain.far.toFixed(0)}px`);
  await set({ hideCursor: false }); await sleep(1500); S.ok("tắt làm con trỏ: trả lại đúng mũi tên cũ", arrowHash() === arrow0);
  await set({ hideCursor: true }); await sleep(1500); S.ok("bật lại: bóng đúng như lần trước", arrowHash() === arrow1);
  await set({ mode: "corner" }); await sleep(1500); S.ok("cho nằm góc: con trỏ cũ trở lại", arrowHash() === arrow0); await set({ mode: "follow" }); await sleep(1500); S.ok("đi theo lại: con trỏ lại là bóng", arrowHash() === arrow1);
  // ép trang vẽ chậm đi nhiều lần: bộ tự hạ phải bớt chất lượng mà thú cưng vẫn chạy
  await set({ hideCursor: false, kind: "venom" }); await sleep(1500); await m.eval("__path = { t0: performance.now(), w: 3.2, r: 420 }, true"); await sleep(1000); const easy = await o.eval("__f.level");
  await o.send("Emulation.setCPUThrottlingRate", { rate: 12 }); await sleep(5000); const hard = JSON.parse(await o.eval("JSON.stringify(__f)")); await o.eval("__t.length = 0, true"); await sleep(2000); const hung = await o.eval("__t.length / 2"); await o.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  S.ok("máy đuối: tự hạ chất lượng, vẫn chạy", hard.level > easy && hung > 10, `mức ${easy} → ${hard.level}, ${JSON.stringify(hard.q)}, ${hung.toFixed(0)} khung/s`);
  await sleep(9000); const eased = await o.eval("__f.level"); S.ok("hết đuối: tự lên lại dần", eased < hard.level, `mức ${hard.level} → ${eased}`);
  await m.eval("__path = null, true"); await set({ hideCursor: true }); await sleep(1500);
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
    const label = kind === "cat" ? /^(Mèo đen|Black cat)$/ : /^Umbra$/;
    await st.eval(`[...document.querySelectorAll("button, [role=radio]")].find((b) => ${label}.test(b.textContent.trim()))?.click(), true`); await sleep(700);
    S.ok(`Cài đặt ${n}: chọn nhân vật được lưu`, (await S.c.eval(`window.island.invoke("settings:get").then((s) => (s.settings ?? s).features.symbi.kind)`)) === kind);
    S.ok(`Cài đặt ${n}: sáu chấm màu khác nhau`, (await st.eval(`new Set([...document.querySelectorAll(".pet-dot")].map((d) => getComputedStyle(d).backgroundColor)).size`)) === 6);
    await st.eval(`${stage}.scrollIntoView({ block: "center" }), document.querySelectorAll(".pet-actions button")[8].click(), true`); await sleep(500);
    S.ok(`Cài đặt ${n}: không tràn ngang`, await st.eval(`document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelector(".pet-stage").scrollWidth <= document.querySelector(".pet-stage").clientWidth + 1`));
    await S.shot(`s14-cai-dat-${n}.png`, st);
    await st.eval(`${stage}.closest(".pet-stage").scrollIntoView({ block: "start" }), true`); await sleep(200); await S.shot(`s14-cai-dat-${n}-duoi.png`, st);
  }
  // thoát app lúc đang dùng thú cưng làm con trỏ: con trỏ cũ trở lại
  await set({ pet: true, hideCursor: true }); let gone = arrow0; for (let i = 0; i < 12 && gone === arrow0; i++) { await sleep(500); gone = arrowHash(); }
  await S.app.close(); let last2 = gone; for (let i = 0; i < 12 && last2 !== arrow0; i++) { await sleep(400); last2 = arrowHash(); }
  S.ok("thoát app khi đang làm con trỏ: con trỏ cũ trở lại", gone !== arrow0 && last2 === arrow0, `${gone} → ${last2}`); if (last2 !== arrow0) restoreCursors();
});

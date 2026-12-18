// Harness ĐO THẬT (Windows): app đã build, cô lập hoàn toàn (scripts/e2e/lib), island thật; chụp màn hình bằng GDI CopyFromScreen và
// đối chứng island CÓ / KHÔNG xuất hiện trong ảnh:
//   1. đối chứng: mặc định island hiện trong ảnh; bật "luôn ẩn khỏi ảnh chụp" (hideFromCapture) → vắng; tắt → hiện lại;
//   2. Island thông minh: chạy một tiến trình tên obs64.exe (bản sao ping.exe, KHÔNG phải OBS) → island vắng khỏi ảnh trong ≤ nhịp dò (5 s);
//      tắt tiến trình đó → island hiện lại sau thời gian giữ.
// Chạy: npm run build:main && node tests/smart/harness/real-app.mjs   (ghi số đo ra stdout + SMART_MEASURE_OUT nếu đặt)
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchApp, sleep, killOwnTree } from "../../../scripts/e2e/lib/app.mjs";
import { startSampler } from "./sampler.mjs";

const out = { at: new Date().toISOString(), os: process.platform, steps: [] };
const note = (k, v) => { out.steps.push({ k, ...v }); console.log(k, JSON.stringify(v)); };

const app = await launchApp({ prefix: "ai-smart-", log: (m) => console.log(m) });
let sampler, fake;
try {
  const page = await app.waitPage(/index\.html/, 30000, "island");
  if (!page) throw new Error("không thấy trang island");
  await sleep(3500); // cho island dựng xong và vào vị trí
  const geo = await page.eval(`({x: Math.round(window.screenX*devicePixelRatio), y: Math.round(window.screenY*devicePixelRatio), w: Math.round(window.outerWidth*devicePixelRatio), h: Math.round(window.outerHeight*devicePixelRatio), dpr: devicePixelRatio})`);
  note("hình học cửa sổ island (pixel vật lý)", geo);
  // vùng chụp: nửa trên cửa sổ island (nơi có viên thuốc)
  const R = { x: Math.max(0, geo.x), y: Math.max(0, geo.y), w: geo.w, h: Math.min(geo.h, Math.round(200 * geo.dpr)) };

  const setHide = (v) => page.eval(`window.island.invoke("settings:get").then(s => window.island.invoke("settings:set", { ...s, hideFromCapture: ${v} })).then(() => true)`);
  const smartGet = () => page.eval(`window.island.smart.invoke("get")`);
  const smartStatus = () => page.eval(`window.island.smart.invoke("status")`);

  sampler = await startSampler();
  await sampler.ref(R.x, R.y, R.w, R.h); // THAM CHIẾU = island đang hiện (mặc định: không che)
  await sleep(300);
  const noise = [];
  for (let i = 0; i < 5; i++) { noise.push((await sampler.diff()).n); await sleep(100); }
  note("đối chứng: island hiện, nhiễu nền (điểm ảnh khác tham chiếu)", { samples: noise, max: Math.max(...noise) });

  // 1) Đối chứng hideFromCapture
  await setHide(true);
  await sleep(700);
  const hidden = []; for (let i = 0; i < 5; i++) { hidden.push((await sampler.diff()).n); await sleep(80); }
  const signal = Math.min(...hidden);
  note("hideFromCapture=BẬT: island vắng khỏi ảnh (điểm ảnh khác tham chiếu = chính island)", { samples: hidden, signalMin: signal });
  out.islandPixels = signal;
  await setHide(false);
  await sleep(700);
  const back = []; for (let i = 0; i < 5; i++) { back.push((await sampler.diff()).n); await sleep(80); }
  note("hideFromCapture=TẮT: island hiện lại", { samples: back, max: Math.max(...back) });
  const present = (n) => n < signal * 0.25;   // gần tham chiếu (island hiện)
  const absent = (n) => n > signal * 0.6;     // lệch hẳn tham chiếu (island vắng)
  out.control = { visibleDefault: present(Math.max(...noise)), hiddenWhenOn: absent(signal), visibleAfterOff: present(Math.max(...back)) };

  // 2) Island thông minh: tiến trình giả tên obs64.exe
  const st0 = await smartGet();
  note("smart:get ban đầu", st0);
  const dir = join(app.tmp, "fake"); mkdirSync(dir, { recursive: true });
  const exe = join(dir, "obs64.exe");
  copyFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "PING.EXE"), exe);
  const t0 = Date.now();
  fake = spawn(exe, ["-t", "127.0.0.1"], { windowsHide: true, stdio: "ignore" });
  let tOn = null;
  while (Date.now() - t0 < 15000) { const { n } = await sampler.diff(); if (absent(n)) { tOn = Date.now() - t0; break; } await sleep(40); }
  const st1 = await smartStatus();
  note("tiến trình quay (obs64.exe giả) chạy → island vắng khỏi ảnh", { latencyMs: tOn, state: st1.state, sources: st1.sources });
  out.processOnMs = tOn;
  const t1 = Date.now();
  killOwnTree(fake); fake = null;
  let tOff = null;
  while (Date.now() - t1 < 20000) { const { n } = await sampler.diff(); if (present(n)) { tOff = Date.now() - t1; break; } await sleep(40); }
  const st2 = await smartStatus();
  note("tắt tiến trình quay → island hiện lại trong ảnh", { latencyMs: tOff, state: st2.state, sources: st2.sources });
  out.processOffMs = tOff;
  out.ok = out.control.visibleDefault && out.control.hiddenWhenOn && out.control.visibleAfterOff && tOn !== null && tOff !== null;
  console.log("\nKẾT QUẢ:", out.ok ? "ĐẠT" : "KHÔNG ĐẠT", JSON.stringify({ control: out.control, processOnMs: tOn, processOffMs: tOff }));
} finally {
  try { sampler?.stop(); } catch { /* bỏ qua */ }
  try { if (fake) killOwnTree(fake); } catch { /* bỏ qua */ }
  const c = await app.close().catch((e) => ({ error: String(e) }));
  console.log("đóng app:", JSON.stringify(c));
  if (process.env.SMART_MEASURE_OUT) writeFileSync(process.env.SMART_MEASURE_OUT, JSON.stringify(out, null, 1));
}
process.exit(out.ok ? 0 : 1);

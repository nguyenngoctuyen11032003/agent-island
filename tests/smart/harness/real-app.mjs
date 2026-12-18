// Harness ĐO THẬT (Windows): app đã build, cô lập hoàn toàn (scripts/e2e/lib), island thật; chụp màn hình bằng GDI CopyFromScreen và
// đối chứng island CÓ / KHÔNG xuất hiện trong ảnh:
//   1. đối chứng: mặc định island hiện trong ảnh; bật "luôn ẩn khỏi ảnh chụp" (hideFromCapture) → vắng; tắt → hiện lại;
//   2. Island thông minh: chạy một tiến trình tên obs64.exe (bản sao ping.exe, KHÔNG phải OBS) → island vắng khỏi ảnh trong ≤ nhịp dò (5 s);
//      tắt tiến trình đó → island hiện lại sau thời gian giữ.
// Chạy: npm run build:main && node tests/smart/harness/real-app.mjs   (ghi số đo ra stdout + SMART_MEASURE_OUT nếu đặt)
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { launchApp, sleep, killOwnTree } from "../../../scripts/e2e/lib/app.mjs";
import { startSampler } from "./sampler.mjs";

// Chẩn đoán (chỉ khi đặt SMART_SHOTS=<thư mục>): lưu PNG vùng chụp để mắt thường kiểm chứng.
const shot = (R, name) => {
  if (!process.env.SMART_SHOTS) return;
  const ps = `Add-Type -AssemblyName System.Drawing; $b = New-Object System.Drawing.Bitmap(${R.w},${R.h}); $g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(${R.x},${R.y},0,0,$b.Size); $b.Save('${join(process.env.SMART_SHOTS, name)}.png')`;
  try { execFileSync("powershell", ["-NoProfile", "-Command", ps]); } catch (e) { console.log("shot lỗi", String(e).slice(0, 120)); }
};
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
  // THAM CHIẾU = chỉ màn hình nền (island bị ẩn khỏi ảnh bằng hideFromCapture): bền với việc island đổi hình/kích thước.
  // Vùng chụp phải YÊN TĨNH (không video/hoạt ảnh phía sau): thử lại tối đa 6 lần.
  await setHide(true);
  await sleep(900);
  let noise = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    await sampler.ref(R.x, R.y, R.w, R.h);
    await sleep(300);
    noise = [];
    for (let i = 0; i < 5; i++) { noise.push((await sampler.diff()).n); await sleep(100); }
    if (Math.max(...noise) < 200) break;
    note("vùng chụp chưa yên tĩnh, thử lại", { attempt, noise });
    await sleep(2000);
  }
  note("hideFromCapture=BẬT (tham chiếu = chỉ nền): nhiễu nền", { samples: noise, max: Math.max(...noise) });

  // 1) Đối chứng hideFromCapture: tắt → island xuất hiện trong ảnh (lệch khỏi tham chiếu); bật lại → vắng
  await setHide(false);
  await sleep(900);
  const shown = []; for (let i = 0; i < 6; i++) { shown.push((await sampler.diff()).n); await sleep(80); }
  const signal = Math.min(...shown);
  note("hideFromCapture=TẮT: island HIỆN trong ảnh (điểm ảnh khác nền = chính island)", { samples: shown, signalMin: signal });
  out.islandPixels = signal;
  await setHide(true);
  await sleep(900);
  const gone = []; for (let i = 0; i < 6; i++) { gone.push((await sampler.diff()).n); await sleep(80); }
  note("hideFromCapture=BẬT: island VẮNG khỏi ảnh", { samples: gone, max: Math.max(...gone) });
  await setHide(false);
  await sleep(900);
  // island đổi kích thước sau khi bật/tắt cài đặt và nền có thể đổi (người dùng đang dùng máy) → đo lại TỰ CHỨA ngay trước bước 2:
  // ẩn (tham chiếu mới = chỉ nền, kiểm nhiễu) → hiện (tín hiệu ổn định).
  await setHide(true);
  await sleep(1200);
  await sampler.ref(R.x, R.y, R.w, R.h);
  await sleep(300);
  const noise2 = []; for (let i = 0; i < 6; i++) { noise2.push((await sampler.diff()).n); await sleep(80); }
  await setHide(false);
  await sleep(2500);
  const vis = []; for (let i = 0; i < 8; i++) { vis.push((await sampler.diff()).n); await sleep(80); }
  const sig2 = Math.min(...vis);
  note("tham chiếu mới (nền) + island HIỆN ổn định: mốc cho bước 2", { noise: noise2, visible: vis, signalMin: sig2 });
  const absent = (n) => n < sig2 * 0.3;    // giống nền: island vắng
  const present = (n) => n > sig2 * 0.6;   // lệch nền: island hiện
  // nhiễu cho phép: < 20% tín hiệu (màn hình người dùng có thể có island đã cài đặt/hoạt ảnh ở cùng vùng, không điều khiển được)
  out.control = { noiseOk: Math.max(...noise2) < sig2 * 0.2, signalMeasurable: sig2 > 2000, visibleWhenOff: present(sig2), hiddenWhenOn: Math.max(...gone) < Math.max(sig2, signal) * 0.3 };

  // 2) Island thông minh: tiến trình giả tên obs64.exe
  const st0 = await smartGet();
  note("smart:get ban đầu", st0);
  const dir = join(app.tmp, "fake"); mkdirSync(dir, { recursive: true });
  const exe = join(dir, "obs64.exe");
  copyFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "PING.EXE"), exe);
  { const n0 = (await sampler.diff()).n; note("island còn HIỆN ngay trước khi chạy tiến trình giả?", { n: n0, ok: present(n0) }); out.control.stillVisibleBeforeStep2 = present(n0); }
  shot(R, "1-truoc");
  const t0 = Date.now();
  fake = spawn(exe, ["-t", "127.0.0.1"], { windowsHide: true, stdio: "ignore" });
  let tOn = null;
  let tProt = null, lastN = 0, k = 0; const trace = [];
  while (Date.now() - t0 < 20000) {
    const { n } = await sampler.diff(); lastN = n; if (k % 6 === 0) trace.push([Date.now() - t0, n]);
    if (absent(n) && (await smartGet()).captureProtected) { tOn = Date.now() - t0; break; } // phải kèm state báo bảo vệ (tránh island tự thu nhỏ làm dương tính giả)
    if (tProt === null && ++k % 5 === 0 && (await smartGet()).captureProtected) tProt = Date.now() - t0; // chẩn đoán: lúc state báo bảo vệ
    await sleep(40);
  }
  if (tProt !== null) { await sleep(1500); shot(R, "2-sau-bao-ve"); }
  note("chẩn đoán", { tProtectedReportedMs: tProt, lastDiff: lastN, trace: trace.slice(0, 40) });
  const st1 = await smartStatus();
  note("tiến trình quay (obs64.exe giả) chạy → island vắng khỏi ảnh", { latencyMs: tOn, state: st1.state, sources: st1.sources });
  out.processOnMs = tOn;
  const t1 = Date.now();
  killOwnTree(fake); fake = null;
  let tOff = null;
  while (Date.now() - t1 < 25000) { const { n } = await sampler.diff(); if (present(n) && !(await smartGet()).captureProtected) { tOff = Date.now() - t1; break; } await sleep(40); }
  const st2 = await smartStatus();
  note("tắt tiến trình quay → island hiện lại trong ảnh", { latencyMs: tOff, state: st2.state, sources: st2.sources });
  out.processOffMs = tOff;
  out.ok = Object.values(out.control).every(Boolean) && tOn !== null && tOff !== null;
  console.log("\nKẾT QUẢ:", out.ok ? "ĐẠT" : "KHÔNG ĐẠT", JSON.stringify({ control: out.control, processOnMs: tOn, processOffMs: tOff }));
} finally {
  try { sampler?.stop(); } catch { /* bỏ qua */ }
  try { if (fake) killOwnTree(fake); } catch { /* bỏ qua */ }
  const c = await app.close().catch((e) => ({ error: String(e) }));
  console.log("đóng app:", JSON.stringify(c));
  if (process.env.SMART_MEASURE_OUT) writeFileSync(process.env.SMART_MEASURE_OUT, JSON.stringify(out, null, 1));
}
process.exit(out.ok ? 0 : 1);

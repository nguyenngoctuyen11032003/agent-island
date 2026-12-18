#!/usr/bin/env node
// Tự kiểm CẢM BIẾN của harness đo bố cục: dựng một trang giả có LỖI CỐ Ý trong cửa sổ Cài đặt (app cô lập) và xác nhận measureLayout bắt đúng
// từng loại lỗi; đồng thời một khối "sạch" không được bị báo. Chạy: node scripts/layout/pages-selftest.mjs  (mã thoát 1 nếu cảm biến hỏng).
import { launchApp, sleep } from "../e2e/lib/app.mjs";
import { measureLayout } from "./pages-measure.mjs";

const HTML = `
<style>
  .t { font: 14px/1.4 sans-serif; margin: 8px; }
  .card { width: 320px; border: 1px solid #888; border-radius: 8px; padding: 8px; background: #222; color: #eee; position: relative; }
  .abs { position: absolute; top: 4px; right: 4px; width: 18px; height: 18px; border-radius: 50%; background: orange; }
  .flexrow { display: flex; gap: 0; } .flexrow > * { background: #444; }
  .clipbox { width: 80px; height: 20px; overflow: hidden; border: 1px solid #888; }
  .good { display: flex; gap: 8px; align-items: center; }
</style>
<div id="lab" style="position:fixed;left:0;top:0;right:0;bottom:0;overflow:auto;background:#111;z-index:99999">
  <div class="card t" id="ov"><span class="abs" id="badge"></span><span id="ovtxt" style="display:inline-block;width:322px;white-space:nowrap">Chữ dài bị huy hiệu cam đè lên cuối dòng này nhé xin chào các bạn ơi</span></div>
  <div class="card t" id="esc"><input id="escin" style="width:100%;padding:12px;border:3px solid #999;box-sizing:content-box" value="ô nhập tràn thẻ"></div>
  <div class="t clipbox" id="clip"><span style="white-space:nowrap">Đoạn chữ bị cắt mất phần sau</span></div>
  <div class="card t flexrow" id="touch"><button style="border:0">Một</button><button style="border:0">Hai</button><button style="border:0">Ba</button></div>
  <div class="card t flexrow" id="uneven" style="gap:2px"><span style="margin-right:60px">a</span><span>b</span><span style="margin-left:2px">c</span><span>d</span></div>
  <div class="card t" id="clean"><div class="good"><span>Tiêu đề</span><span style="margin-left:auto">Giá trị</span><button>OK</button></div></div>
</div>`;

const app = await launchApp({ language: "vi", minimal: true, config: { onboarded: true }, log: () => {} });
let code = 0;
try {
  await sleep(2500);
  const main = await app.waitPage(/index\.html/, 20000);
  await main.eval("window.island.invoke('app:settings')"); main.close();
  const s = await app.waitPage(/settings\.html/, 20000);
  for (let i = 0; i < 100 && !(await s.eval("!!document.querySelector('.pane')").catch(() => false)); i++) await sleep(150);
  await s.eval(`document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(HTML)})`);
  await sleep(300);
  const r = await s.eval(`(${measureLayout.toString()})(${JSON.stringify({ root: "#lab" })})`);
  const has = (kind, sel) => r.findings.some((f) => f.kind === kind && (!sel || f.at.includes(sel)));
  const checks = [
    ["overlap: huy hiệu cam đè chữ", has("overlap")],
    ["escapes-parent: ô nhập tràn thẻ", has("escapes-parent", "input#escin") || has("overflow-card", "input#escin")],
    ["clipped: hộp cắt mất chữ (hoặc truncated)", has("clipped", "clip") || has("truncated", "clip")],
    ["touching: ba nút dính sát nhau", has("touching")],
    ["uneven-gap: khoảng cách giữa các con lệch", has("uneven-gap", "uneven")],
    ["khối sạch KHÔNG bị báo", !r.findings.some((f) => f.at.includes("#clean") || f.at.includes("div.good"))],
  ];
  // data-overlap-ok phải được tôn trọng
  await s.eval(`document.getElementById('badge').setAttribute('data-overlap-ok','thử nghiệm')`);
  const r2 = await s.eval(`(${measureLayout.toString()})(${JSON.stringify({ root: "#ov" })})`);
  checks.push(["data-overlap-ok làm mất báo đè", !r2.findings.some((f) => f.kind === "overlap")]);
  for (const [name, ok] of checks) { console.log(ok ? "OK  " : "FAIL", name); if (!ok) code = 1; }
  if (code) console.log(JSON.stringify(r.findings.map((f) => [f.kind, f.at.slice(-60), f.detail]), null, 1));
  s.close();
} catch (e) { console.error("Lỗi hạ tầng:", e?.stack ?? e); code = 2; }
finally { await app.close().catch(() => {}); }
process.exit(code);

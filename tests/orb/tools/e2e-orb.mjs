#!/usr/bin/env node
// E2E cô lập cho Orb (ux-smart-ui): chuyển island ⇄ orb, cửa sổ thu/phục hồi cỡ, bấm để bung, neo cạnh, không lỗi trang.
//   npm run build && node tests/orb/tools/e2e-orb.mjs [--out <thư mục ảnh>]
import { join } from "node:path";
import { startScenario } from "../../../scripts/e2e/lib/app.mjs";
import { mouse } from "../../../scripts/e2e/lib/ui.mjs";
import { sleep, waitFor } from "../../../scripts/e2e/lib/cdp.mjs";

const argv = process.argv.slice(2);
const outI = argv.indexOf("--out");
if (outI >= 0) process.env.E2E_OUT = argv[outI + 1];
const S = await startScenario("orb", { config: { motion: "full" } });
await S.run(async (S) => {
  await S.start();
  const c = S.c;
  await waitFor(c, "!!document.querySelector('.island')", 20_000, "island");
  const win = () => c.body("return { x: screenX, y: screenY, w: outerWidth, h: outerHeight, iw: innerWidth, ih: innerHeight }");
  const prev = (d) => c.eval(`window.dispatchEvent(new CustomEvent("ai:smart-preview", { detail: ${JSON.stringify(d)} })); true`);
  const orbRect = () => c.body("const r = document.querySelector('.sorb')?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height } : null");

  const w0 = await win();
  S.info("cửa sổ island ban đầu", JSON.stringify(w0));
  S.ok("cửa sổ island lúc đầu là cỡ lớn (660)", w0.w >= 600, JSON.stringify(w0));

  // 1) vào orb
  await prev({ mode: "orb" });
  await waitFor(c, "!!document.querySelector('.sorb-root[data-shown=\"true\"]')", 8_000, "orb hiện");
  await sleep(500);
  const w1 = await win();
  S.ok("cửa sổ thu về ORB_WINDOW (104×104)", w1.w === 104 && w1.h === 104, JSON.stringify(w1));
  S.ok("orb vẽ trong cửa sổ thu nhỏ (data-place=windowed)", await c.eval("document.querySelector('.sorb-root')?.dataset.place === 'windowed'"));
  S.ok("cửa sổ dính mép trên vùng làm việc và căn giữa ngang", Math.abs((w1.x + w1.w / 2) - (w0.x + w0.w / 2)) <= 4 && w1.y === w0.y, `${JSON.stringify(w1)} vs ${JSON.stringify(w0)}`);
  const r1 = await orbRect();
  S.ok("vùng bấm Orb ≥ 44 px", r1 && r1.w >= 44 && r1.h >= 44, JSON.stringify(r1));
  S.ok("Orb nằm giữa cửa sổ", r1 && Math.abs(r1.x - 52) <= 1 && Math.abs(r1.y - 52) <= 1, JSON.stringify(r1));
  S.ok("không có chữ/biểu tượng trong Orb", await c.eval("(document.querySelector('.sorb')?.textContent ?? 'x').trim() === '' && !document.querySelector('.sorb svg, .sorb img')"));
  S.ok("nút Orb có aria-label", await c.eval("!!document.querySelector('.sorb')?.getAttribute('aria-label')"));
  await S.shot("orb-rest.png");

  // 2) thông báo: vòng sóng chạy (CSS animation), chỉ transform/opacity
  await prev({ mode: "orb", attention: 3 });
  await sleep(500);
  S.ok("attention 3: vòng sóng có hoạt ảnh CSS", await c.eval("getComputedStyle(document.querySelector('.sorb-wave-a')).animationName.includes('sorb-ripple')"));
  await prev({ mode: "orb", attention: 0 });

  // 3) bấm → bung lại (cửa sổ về cỡ lớn, island bung)
  await mouse(c, "mouseMoved", r1.x, r1.y);
  await sleep(150);
  await mouse(c, "mousePressed", r1.x, r1.y); await mouse(c, "mouseReleased", r1.x, r1.y);
  await waitFor(c, "!!document.querySelector('.island.expanded')", 8_000, "island bung sau khi bấm orb");
  await sleep(600);
  const w2 = await win();
  S.ok("bấm Orb: cửa sổ trở lại cỡ lớn", w2.w >= 600 && w2.x === w0.x && w2.y === w0.y, JSON.stringify(w2));
  S.ok("bấm Orb: Orb đã gỡ khỏi cây", await c.eval("!document.querySelector('.sorb-root')"));
  await S.shot("orb-expanded.png");

  // 4) trở lại bình thường rồi orb lần nữa
  await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.getAttribute('aria-pressed') === 'true' && document.querySelector('.dock [data-dock-id=pin]').click(); true");
  await prev({ mode: "normal" });
  await sleep(300);
  await prev({ mode: "orb" });
  await waitFor(c, "!!document.querySelector('.sorb-root[data-shown=\"true\"]')", 8_000, "orb hiện lần 2");
  await sleep(500);
  S.ok("vào orb lần 2: cửa sổ lại thu nhỏ", (await win()).w === 104);

  // 5) neo cạnh phải qua IPC thật (main đặt cửa sổ), rồi thả → trượt vào cạnh/góc gần nhất
  const ent = await c.body(`return await window.island.orb.invoke("enter", { edge: "right", t: 0.4 })`);
  S.ok("orb:enter neo cạnh phải trả ok", ent?.ok === true && ent.anchor.edge === "right", JSON.stringify(ent));
  await sleep(200);
  const w3 = await win();
  const sc = await c.body("return { aw: screen.availWidth, ax: screen.availLeft, ah: screen.availHeight, ay: screen.availTop }");
  S.ok("cửa sổ dính mép phải vùng làm việc", Math.abs((w3.x + w3.w) - (sc.ax + sc.aw)) <= 1 && w3.w === 104, JSON.stringify({ w3, sc }));
  const bad = await c.body(`return await window.island.orb.invoke("enter", { edge: "nonsense", t: "x", display: -5 })`);
  S.ok("neo rác bị kiểm chặt: rơi về mặc định (giữa-trên)", bad?.ok === true && bad.anchor.edge === "top" && Math.abs(bad.anchor.t - 0.5) < 1e-6, JSON.stringify(bad));
  const rep = await c.body(`return await window.island.orb.invoke("report", { pinned: true, bogus: 1 })`);
  S.ok("orb:report khóa lạ bị từ chối", rep?.ok === false, JSON.stringify(rep));
  const rep2 = await c.body(`return await window.island.orb.invoke("report", { pinned: false, expanded: false, assistantLive: false, assistant: "idle", orbShown: true })`);
  S.ok("orb:report hợp lệ được nhận", rep2?.ok === true);
  await c.body(`return await window.island.orb.invoke("leave")`);
  await sleep(300);
  const w4 = await win();
  S.ok("orb:leave trả cửa sổ về cỡ island", w4.w >= 600, JSON.stringify(w4));

  S.ok("không có ngoại lệ JS chưa bắt", S.exceptions().length === 0, S.exceptions().join(" | ").slice(0, 400));
});

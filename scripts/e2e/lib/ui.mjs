// Thao tác giao diện island dùng chung cho các kịch bản (M11).
// Lưu ý đã biết: trên Electron ≥ 45 cú bấm CDP giả lập không được Windows cấp foreground nên không ghim được island; cách đã chạy thật
// (scripts/visual/run.mjs): rê/bấm chuột để bung ra rồi bấm nút Ghim `[data-dock-id=pin]` trong DOM để giữ; thu lại bằng nút Ghim + chuột rời.
import { sleep } from "./cdp.mjs";

export const mouse = (c, type, x, y) => c.send("Input.dispatchMouseEvent", type === "mouseMoved" ? { type, x, y } : { type, x, y, button: "left", clickCount: 1 });

/** Đợi viên thuốc yên (≥ 2 s liên tục là viên thuốc) để cú bấm không rơi vào một thông báo. */
export async function waitPillCalm(c, tries = 150) {
  let calm = 0;
  for (let i = 0; i < tries && calm < 20; i++) { calm = (await c.eval("!!document.querySelector('.island.pill')")) ? calm + 1 : 0; await sleep(100); }
  return calm >= 20;
}

/** Bung island ra và ghim; về trang chủ. Trả true nếu thấy dock. */
export async function expandAndPin(c) {
  await waitPillCalm(c);
  const r = JSON.parse(await c.eval("JSON.stringify(document.querySelector('.island').getBoundingClientRect())"));
  const x = r.x + r.width / 2, y = r.y + r.height / 2;
  await mouse(c, "mouseMoved", x, y); await mouse(c, "mousePressed", x, y); await mouse(c, "mouseReleased", x, y);
  const t0 = Date.now();
  while (Date.now() - t0 < 10_000 && !(await c.eval("!!document.querySelector('.island.expanded .dock')"))) await sleep(100);
  if (!(await c.eval("!!document.querySelector('.island.expanded .dock')"))) return false;
  if ((await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.getAttribute('aria-pressed')")) !== "true") { await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.click()"); await sleep(500); }
  if (await c.eval("!!document.querySelector('.island .vhead')")) { await c.eval("document.querySelector('.island .vhead button')?.click()"); await sleep(500); }
  await sleep(400);
  return true;
}

/** Bỏ ghim và đưa chuột ra xa để island thu lại thành viên thuốc. */
export async function collapse(c) {
  await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.click()");
  await mouse(c, "mouseMoved", 5, 700);
  const t0 = Date.now();
  while (Date.now() - t0 < 10_000) { if (await c.eval("!document.querySelector('.island.expanded')")) return true; await sleep(100); }
  return false;
}

#!/usr/bin/env node
// E2E cô lập: trợ lý đang nói chuyện thì thu về orb KHÔNG được gỡ cây AssistantView (mic/TTS/barge-in nằm trong đó).
// Không dùng mic thật (không có thiết bị trong E2E): chèn các nút giả có đúng tên lớp mà LiveView phát ra (`.ai-live`, `.ai-orb.listening`, `--lv`),
// còn cây AssistantView là THẬT (đánh dấu dataset để phát hiện bị dựng lại). Giới hạn này được ghi trong NOTES/ux-smart-ui.md.
//   npm run build && node tests/orb/tools/e2e-orb-assistant.mjs [--out <thư mục ảnh>]
import { startScenario } from "../../../scripts/e2e/lib/app.mjs";
import { collapse, expandAndPin } from "../../../scripts/e2e/lib/ui.mjs";
import { sleep, waitFor } from "../../../scripts/e2e/lib/cdp.mjs";

const argv = process.argv.slice(2);
const outI = argv.indexOf("--out");
if (outI >= 0) process.env.E2E_OUT = argv[outI + 1];
const S = await startScenario("orb-assistant", { config: { motion: "full" } });
await S.run(async (S) => {
  await S.start();
  const c = S.c;
  await waitFor(c, "!!document.querySelector('.island')", 20_000, "island");
  const prev = (d) => c.eval(`window.dispatchEvent(new CustomEvent("ai:smart-preview", { detail: ${JSON.stringify(d)} })); true`);
  const win = () => c.body("return { w: outerWidth, h: outerHeight }");
  const openAssistant = async () => {
    if (!(await expandAndPin(c))) throw new Error("không bung/ghim được island");
    await c.eval("document.querySelector('.dock [data-dock-id=assistant]')?.click(); true");
    await waitFor(c, "!!document.querySelector('.ai-thread')", 15_000, "AssistantView dựng xong");
    await c.eval("document.querySelector('.ai-thread').dataset.mark = 'alive'; true");
  };
  const fakeLive = (on, phase = "listening", lv = "1.3") => c.eval(on
    ? `(() => { if (document.getElementById('fake-live')) return true; const d = document.createElement('div'); d.id = 'fake-live'; d.className = 'ai-live'; d.innerHTML = '<button class="ai-orb ${phase}" style="--lv:${lv}"></button>'; document.querySelector('.stage').appendChild(d); return true; })()`
    : `(() => { document.getElementById('fake-live')?.remove(); return true; })()`);
  const resetNormal = async () => {
    await prev({ mode: "normal", assistant: "idle", level: 0 });
    await waitFor(c, "!document.querySelector('.sorb-root')", 8_000, "orb gỡ");
    await sleep(600);
    await c.eval("document.querySelector('.dock [data-dock-id=pin]')?.getAttribute('aria-pressed') === 'true' && document.querySelector('.dock [data-dock-id=pin]').click(); true");
    await collapse(c);
  };
  const orbState = () => c.eval("(() => { const r = document.querySelector('.sorb-root'); return r ? { motion: r.dataset.motion, shown: r.dataset.shown } : null; })()");

  // ---- A) đối chứng: trợ lý KHÔNG nói chuyện → vào orb gỡ cây trợ lý như cũ ----
  await openAssistant();
  await S.shot("assist-0-open.png");
  await prev({ mode: "orb" });
  await waitFor(c, "!!document.querySelector('.sorb-root[data-shown=\"true\"]')", 10_000, "orb hiện (đối chứng)");
  S.ok("đối chứng: trợ lý rảnh → cây AssistantView được gỡ khi thu về orb", await c.eval("!document.querySelector('.ai-thread')"));
  S.ok("đối chứng: cửa sổ thu về 104×104", (await win()).w === 104);
  await resetNormal();

  // ---- B) đang nghe → thu về orb: cây GIỮ NGUYÊN (cùng nút DOM, không dựng lại) ----
  await openAssistant();
  await fakeLive(true, "listening", "1.3");
  await sleep(400);
  await prev({ mode: "orb" });
  await waitFor(c, "!!document.querySelector('.sorb-root[data-shown=\"true\"]')", 10_000, "orb hiện (đang nghe)");
  await sleep(700);
  S.ok("đang nghe: cây AssistantView còn nguyên (cùng nút DOM, không bị dựng lại)", await c.eval("document.querySelector('.ai-thread')?.dataset.mark === 'alive'"));
  const ob = await orbState();
  S.ok("Orb lấy pha thật từ giao diện trợ lý: đang nghe", ob?.motion === "listen", JSON.stringify(ob));
  S.ok("cửa sổ vẫn thu về cỡ orb (104×104) dù cây trợ lý còn", (await win()).w === 104, JSON.stringify(await win()));
  S.ok("cây giữ lại bị ẩn khỏi người dùng (visibility: hidden → không focus/đọc được)", await c.eval("getComputedStyle(document.querySelector('.iv-frame')).visibility === 'hidden'"));
  S.ok("không có chữ/biểu tượng trong Orb dù cây trợ lý còn", await c.eval("(document.querySelector('.sorb')?.textContent ?? 'x').trim() === ''"));
  await S.shot("assist-1-orb-listening.png");

  // pha đổi sang nói rồi nghĩ: Orb theo kịp
  await c.eval(`document.querySelector('#fake-live .ai-orb').className = 'ai-orb speaking'; true`);
  await sleep(450);
  S.ok("pha đổi sang nói → Orb nói", (await orbState())?.motion === "speak", JSON.stringify(await orbState()));
  await c.eval(`document.querySelector('#fake-live .ai-orb').className = 'ai-orb thinking'; true`);
  await sleep(450);
  S.ok("pha đổi sang nghĩ → Orb nghĩ", (await orbState())?.motion === "think", JSON.stringify(await orbState()));

  // ---- C) trợ lý xong → sau ORB_KEEP_IDLE_MS (2,5 s) cây được gỡ, Orb về nghỉ ----
  await fakeLive(false);
  await sleep(1200);
  S.ok("vừa xong: còn giữ (chưa hết 2,5 s, tránh gỡ giữa hai câu)", await c.eval("!!document.querySelector('.ai-thread')"));
  await waitFor(c, "!document.querySelector('.ai-thread')", 8_000, "cây trợ lý được gỡ sau khi rảnh");
  S.ok("hết việc: cây trợ lý đã gỡ", true);
  S.ok("Orb về nghỉ", (await orbState())?.motion === "rest", JSON.stringify(await orbState()));

  // ---- D) bấm Orb khi trợ lý còn nói chuyện: bung ra, AssistantView vẫn là cây cũ (không mất hội thoại) ----
  await resetNormal();
  await openAssistant();
  await fakeLive(true, "speaking", "1.2");
  await sleep(300);
  await prev({ mode: "orb" });
  await waitFor(c, "!!document.querySelector('.sorb-root[data-shown=\"true\"]')", 10_000, "orb hiện (đang nói)");
  await sleep(500);
  const r = await c.body("const r = document.querySelector('.sorb').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };");
  await c.eval("document.querySelector('.sorb').click(); true");
  await waitFor(c, "!!document.querySelector('.island.expanded')", 10_000, "island bung lại");
  await sleep(500);
  S.ok("bấm Orb khi đang nói: cây trợ lý vẫn là cây cũ (không dựng lại)", await c.eval("document.querySelector('.ai-thread')?.dataset.mark === 'alive'"), JSON.stringify(r));
  S.ok("bấm Orb: cửa sổ về cỡ island", (await win()).w >= 600, JSON.stringify(await win()));
  await S.shot("assist-2-expanded-again.png");

  S.ok("không có ngoại lệ JS chưa bắt", S.exceptions().length === 0, S.exceptions().join(" | ").slice(0, 400));
});

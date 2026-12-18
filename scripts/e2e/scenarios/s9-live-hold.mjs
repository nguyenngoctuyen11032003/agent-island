// E2E 9 (Gói H, h-logic): hội thoại giọng nói "Live" và các hoạt động đang tham gia KHÔNG bị tác nhân phụ ngắt/thu gọn/ẩn.
// Tái hiện trong app cô lập (CDP): bắt đầu Live, rồi từng tác nhân gây thoát (rê chuột ra, mất focus, bấm ra ngoài, thông báo tới,
// hộp quyền tới, chuyển Orb, hết ân hạn), ghi tác nhân nào làm Live thoát. Không cần micro thật: logic giữ/thu gọn không phụ thuộc mic
// (thư mục giọng nói trỏ vào đường dẫn không ghi được để `voice:ensure` KHÔNG tải gì về).
import { join } from "node:path";
import { pressKey } from "../lib/cdp.mjs";
import { mouse, waitPillCalm } from "../lib/ui.mjs";
import { startScenario, sleep } from "../lib/app.mjs";

const S = await startScenario("s9-live-hold", { timeoutMs: 720_000 }); // nhiều bước chờ thật (ân hạn, đếm ngược): hạn rộng để không đỏ giả khi máy tải
await S.run(async () => {
  await S.start({ extraEnv: { AGENT_ISLAND_VOICE_DIR: join(process.platform === "win32" ? "Z:\\" : "/proc/none", "khong-ton-tai", "voice") } });
  await sleep(3500);
  const c = S.c;
  const cwd = join(S.app.tmp, "proj");
  const rect = async (sel) => JSON.parse(await c.eval(`JSON.stringify((()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})())`));
  const live = () => c.eval("!!document.querySelector('.ai-live')");
  const liveVisible = () => c.eval("(()=>{const e=document.querySelector('.ai-live');if(!e)return false;const r=e.getBoundingClientRect();return r.width>40&&r.height>40&&getComputedStyle(e).visibility!=='hidden'&&(()=>{let n=e;while(n){if(getComputedStyle(n).display==='none'||+getComputedStyle(n).opacity===0)return false;n=n.parentElement}return true})()})()");
  const mode = () => c.eval("(()=>{const i=document.querySelector('.island');return i?i.className:''})()");
  const toast = () => c.eval("document.querySelector('.toast')?.textContent ?? ''");
  const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(120); } return false; };

  const endLive = async () => { if (await live()) { await c.eval("document.querySelector('.aix-live-end')?.click()"); await waitFor(async () => !(await live()), 3000); } };
  const collapseAll = async () => {
    await endLive();
    await c.eval("document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')?.click()");
    await mouse(c, "mouseMoved", 5, 700);
    // Hoạt động vừa xong còn được ân hạn ~6 s trước khi island thu lại (để kịp nhìn kết quả).
    await waitFor(() => c.eval("!!document.querySelector('.island.pill, .island.notice')"), 14_000);
    await sleep(1200);
  };
  /** Bắt đầu Live. "hard": qua IPC open:tab (ghim cứng). "soft": bấm viên thuốc (ghim mềm) rồi bấm nút Live trong ô nhập. */
  const startLive = async (how) => {
    await collapseAll();
    await waitPillCalm(c);
    if (how === "hard") { await S.inv("open:tab", "live"); }
    else {
      const r = await rect(".island");
      const x = r.x + r.w / 2, y = r.y + r.h / 2;
      await mouse(c, "mouseMoved", x, y); await mouse(c, "mousePressed", x, y); await mouse(c, "mouseReleased", x, y);
      if (!(await waitFor(() => c.eval("!!document.querySelector('.island.expanded .dock')"), 8000))) return false;
      await c.eval("document.querySelector('.dock [data-dock-id=assistant]')?.click()");
      if (!(await waitFor(() => c.eval("!!document.querySelector('.ai-tool.live')"), 6000))) return false;
      await c.eval("document.querySelector('.ai-tool.live')?.click()");
    }
    return waitFor(live, 8000);
  };
  const outside = () => mouse(c, "mouseMoved", 5, 760);

  const triggers = {
    "rê chuột ra ngoài (pointer-leave/pointer-out)": async () => { await outside(); await c.eval("document.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:null}))"); await sleep(2500); },
    "mất focus cửa sổ (blur)": async () => { await c.eval("window.dispatchEvent(new Event('blur'))"); await sleep(1500); },
    "bấm ra ngoài island": async () => { await mouse(c, "mouseMoved", 5, 760); await mouse(c, "mousePressed", 5, 760); await mouse(c, "mouseReleased", 5, 760); await sleep(1500); },
    "thông báo/hoạt động tới (hook Notification)": async () => { await S.hook(S.hookEv.sessionStart("h9", cwd)); await S.hook(S.hookEv.notification("h9", cwd, "Claude cần bạn xác nhận", "agent_needs_input")); await sleep(2500); },
    "hộp quyền tới (PermissionRequest)": async () => { void S.perm(S.hookEv.permission("h9", cwd, "Bash", { command: "npm test" })).catch(() => undefined); await sleep(3000); },
    "chuyển sang Orb (smart: game)": async () => { await c.eval("window.dispatchEvent(new CustomEvent('ai:smart-preview',{detail:{mode:'orb',reason:'game'}}))"); await sleep(2500); await c.eval("window.dispatchEvent(new CustomEvent('ai:smart-preview',{detail:{mode:'normal',reason:'none'}}))"); await sleep(2000); },
    "hết ân hạn 60 s không thao tác": async () => { await sleep(61_000); },
  };
  const rows = [];
  for (const how of process.env.S9_ONLY === "perm" ? [] : ["hard", "soft"]) {
    for (const [name, act] of Object.entries(triggers)) {
      if ((how === "soft" || !process.env.S9_FULL) && /ân hạn/.test(name)) continue;
      if (!(await startLive(how))) { S.ok(`[${how}] bắt đầu Live được`, false, await mode()); rows.push({ how, name, alive: "n/a" }); continue; }
      await sleep(600);
      const before = await mode();
      await act();
      const alive = await live(), vis = await liveVisible(), m = await mode();
      rows.push({ how, name, alive, vis, mode: m.replace(/\s+/g, " ") });
      S.ok(`Live còn chạy sau: ${name} [ghim ${how === "hard" ? "cứng" : "mềm"}]`, alive, `trước: ${before.replace(/\s+/g, " ")} → sau: ${m.replace(/\s+/g, " ")}; thấy được: ${vis}`);
    }
  }
  // Phím Esc (CÓ CHỦ Ý): kết thúc Live nhưng KHÔNG được thu cả island cùng lúc.
  if (process.env.S9_ONLY !== "perm" && await startLive("hard")) {
    await pressKey(c, "Escape"); await sleep(1200);
    S.ok("Esc kết thúc Live (có chủ ý)", !(await live()));
    S.ok("Esc kết thúc Live nhưng island vẫn mở (không thu thêm)", await c.eval("!!document.querySelector('.island.expanded')"), await mode());
  }
  // Hộp quyền đang chờ HIỆN ngay trên màn Live (không ngắt Live, không tự duyệt).
  if (await startLive("hard")) {
    void S.perm(S.hookEv.permission("h9", cwd, "Bash", { command: "rm -rf /tmp/x" })).catch(() => undefined);
    const shown = await waitFor(() => c.eval("!!document.querySelector('.aix-live-perms')"), 10_000);
    S.ok("hộp quyền chờ hiện ngay trên màn Live, Live vẫn chạy", shown && (await live()), await mode());
    const sn = await S.snap();
    S.ok("quyền vẫn đang CHỜ (không tự allow/deny)", (sn.permissions?.length ?? 0) >= 1, JSON.stringify((sn.permissions ?? []).map((p) => p.tool ?? p.toolName ?? "?")));
    S.ok("hộp quyền có nút quyết định cho người dùng", await c.eval("document.querySelectorAll('.aix-live-perms button').length >= 2"));
    await S.shot("s9-live-perm.png");
  }
  // Bản nháp đang gõ: island KHÔNG thu khi chuột rời; thu có chủ ý rồi mở lại vẫn còn nháp.
  await collapseAll();
  await S.inv("open:tab", "assistant");
  if (await waitFor(() => c.eval("!!document.querySelector('.ai-input')"), 8000)) {
    await c.eval("(()=>{const t=document.querySelector('.ai-input');const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;set.call(t,'bản nháp đang gõ dở');t.dispatchEvent(new Event('input',{bubbles:true}))})()");
    await c.eval("document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')?.click()");
    await outside(); await c.eval("document.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:null}))");
    await sleep(3500);
    S.ok("đang gõ nháp: rê chuột ra ngoài + bỏ ghim KHÔNG làm island thu", await c.eval("!!document.querySelector('.island.expanded')"), await mode());
    S.ok("bản nháp còn nguyên", (await c.eval("document.querySelector('.ai-input')?.value ?? ''")).includes("bản nháp"));
  } else S.ok("mở được tab Trợ lý để thử bản nháp", false);
  S.info("bảng tác nhân × Live", JSON.stringify(rows));
  await S.shot("s9-live-final.png");
});

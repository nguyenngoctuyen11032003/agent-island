// E2E 9 (Gói H, h-logic; Gói I, i-live): hội thoại giọng nói "Live" và các hoạt động đang tham gia KHÔNG bị tác nhân phụ ngắt.
// Gói I: BỎ GHIM / chuột-focus rời lúc không ghim ⇒ giao diện thu về Orb nhưng Live vẫn sống; Live chỉ kết thúc khi bấm Kết thúc/Esc, NÓI ý kết thúc
// ("ok nghỉ ngơi đi", "tạm biệt"...; đưa câu nói vào qua sự kiện kiểm thử `ai:live-transcript`) hoặc im lặng quá ngưỡng.
// (Gói H gốc:) KHÔNG bị tác nhân phụ ngắt/thu gọn/ẩn.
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

  const orbShown = () => c.eval("!!document.querySelector('.sorb-root[data-shown=\"true\"]')");
  const say = (text) => c.eval(`window.dispatchEvent(new CustomEvent('ai:live-transcript',{detail:${JSON.stringify(text)}}))`);
  /** Từ chối mọi yêu cầu quyền đang chờ (môi trường cô lập) để không rò sang ca sau. */
  const clearPerms = async () => { const sn = await S.snap(); for (const p of sn.permissions ?? []) await S.inv("perm:decide", p.id, "deny").catch(() => undefined); await sleep(400); };
  const endLive = async () => { if (await live()) { await c.eval("document.querySelector('.aix-live-end')?.click()"); await waitFor(async () => !(await live()), 3000); } };
  const collapseAll = async () => {
    await clearPerms();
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
    if (how === "soft") { // Gói I: giữ con trỏ NẰM TRONG island đã bung (ghim mềm + chuột rời + Live ⇒ thu về Orb là đúng thiết kế, ca thử phải chủ động đưa chuột ra)
      await sleep(900);
      const r2 = await rect(".island");
      if (r2) await mouse(c, "mouseMoved", r2.x + r2.w / 2, r2.y + Math.min(r2.h - 6, 40));
    }
    return waitFor(live, 8000);
  };
  const outside = () => mouse(c, "mouseMoved", 5, 760);

  const triggers = {
    "rê chuột ra ngoài (pointer-leave/pointer-out)": async () => { await outside(); await c.eval("document.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:null}))"); await sleep(2500); },
    "mất focus cửa sổ (blur)": async () => { await outside(); await c.eval("window.dispatchEvent(new Event('blur'))"); await sleep(1500); }, // người dùng bấm sang cửa sổ khác: con trỏ cũng đã rời island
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
      const orb = await orbShown();
      rows.push({ how, name, alive, vis, orb, mode: m.replace(/\s+/g, " ") });
      S.ok(`Live còn chạy sau: ${name} [ghim ${how === "hard" ? "cứng" : "mềm"}]`, alive, `trước: ${before.replace(/\s+/g, " ")} → sau: ${m.replace(/\s+/g, " ")}; thấy được: ${vis}; Orb: ${orb}`);
      // Gói I: ghim MỀM + chuột/focus rời ⇒ thu về Orb (Live sống, không đè lên việc người dùng); ghim CỨNG thì giữ nguyên giao diện.
      if (how === "soft" && /rê chuột|mất focus|bấm ra ngoài/.test(name)) S.ok(`[ghim mềm] ${name} ⇒ thu về Orb, Live còn sống`, alive && orb && !vis, `Orb: ${orb}; thấy Live: ${vis}`);
      if (how === "hard" && /rê chuột|mất focus|bấm ra ngoài/.test(name)) S.ok(`[ghim cứng] ${name} ⇒ giữ nguyên, không thu`, alive && vis && !orb, `Orb: ${orb}; thấy Live: ${vis}`);
      if (/hộp quyền tới/.test(name)) await clearPerms();
    }
  }
  // Phím Esc (CÓ CHỦ Ý): kết thúc Live nhưng KHÔNG được thu cả island cùng lúc.
  if (process.env.S9_ONLY !== "perm" && await startLive("hard")) {
    await pressKey(c, "Escape"); await sleep(1200);
    S.ok("Esc kết thúc Live (có chủ ý)", !(await live()));
    S.ok("Esc kết thúc Live nhưng island vẫn mở (không thu thêm)", await c.eval("!!document.querySelector('.island.expanded')"), await mode());
  }
  // ---- Gói I: BỎ GHIM lúc Live ⇒ thu về Orb, Live vẫn sống; chạm Orb mở lại ----
  if (await startLive("hard")) {
    await c.eval("document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')?.click()");
    S.ok("bỏ ghim khi Live: giao diện thu về Orb", await waitFor(orbShown, 8000), await mode());
    S.ok("bỏ ghim khi Live: Live vẫn sống (cây trợ lý còn)", await live());
    S.ok("bỏ ghim khi Live: không còn đứng ở màn 'đang nghe'", !(await liveVisible()));
    await S.shot("s9-unpin-orb.png");
    const r = await rect(".sorb");
    if (r) { const x = r.x + r.w / 2, y = r.y + r.h / 2; await mouse(c, "mouseMoved", x, y); await mouse(c, "mousePressed", x, y); await mouse(c, "mouseReleased", x, y); }
    S.ok("chạm Orb: mở lại màn Live (vẫn là cuộc trò chuyện đó)", !!r && (await waitFor(liveVisible, 8000)), await mode());
  } else S.ok("bắt đầu Live để thử bỏ ghim", false);
  // ---- Gói I: NÓI ý kết thúc ----
  if (await startLive("hard")) {
    await say("dừng"); // mơ hồ ⇒ hỏi lại, KHÔNG gửi câu hỏi nào, Live còn
    await sleep(800);
    S.ok("nói 'dừng' (mơ hồ) ⇒ hỏi lại, Live còn", await live());
    await say("không, tiếp tục đi"); await sleep(800);
    S.ok("trả lời 'không' ⇒ ở lại", await live());
    await say("dừng"); await sleep(300); await say("ừ"); await sleep(300);
    S.ok("hỏi lại rồi đồng ý ⇒ Live dừng", await waitFor(async () => !(await live()), 10_000));
  }
  for (const phrase of ["ok nghỉ ngơi đi", "tạm biệt", "kết thúc đi", "that's all", "stop listening"]) {
    if (!(await startLive("hard"))) { S.ok(`bắt đầu Live để thử nói "${phrase}"`, false); continue; }
    await say(phrase);
    S.ok(`nói "${phrase}" ⇒ Live tự dừng sạch`, await waitFor(async () => !(await live()), 10_000), await mode());
    await sleep(500);
  }
  // Orb đang thu + nói "kết thúc đi" ⇒ Live dừng và Orb biến mất (không treo mic/Orb).
  if (await startLive("hard")) {
    await c.eval("document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')?.click()");
    await waitFor(orbShown, 8000);
    await say("kết thúc đi");
    S.ok("đang ở Orb + nói 'kết thúc đi' ⇒ Live dừng", await waitFor(async () => !(await live()), 10_000));
    S.ok("…và Orb thả ra, island trở lại bình thường", await waitFor(async () => !(await orbShown()), 10_000), await mode());
  }
  // Hộp quyền tới lúc Live đang thu ở Orb ⇒ island mở lại để duyệt (không tự duyệt, Live không ngắt).
  if (await startLive("hard")) {
    await c.eval("document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')?.click()");
    await waitFor(orbShown, 8000);
    void S.perm(S.hookEv.permission("h9", cwd, "Bash", { command: "npm test" })).catch(() => undefined);
    S.ok("quyền tới lúc Live ở Orb ⇒ island mở lại thấy hộp quyền", await waitFor(() => c.eval("!!document.querySelector('.aix-live-perms button')"), 10_000), await mode());
    S.ok("…Live vẫn chạy, quyền vẫn chờ (không tự duyệt)", (await live()) && ((await S.snap()).permissions?.length ?? 0) >= 1);
    await clearPerms();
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
  // Bản nháp: bỏ ghim (chủ ý) ⇒ thu ngay, mở lại còn nguyên chữ; đang gõ mà chuột chỉ rời ra ⇒ KHÔNG thu.
  const draftText = "bản nháp đang gõ dở";
  const typeDraft = () => c.eval(`(()=>{const t=document.querySelector('.ai-input');const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;set.call(t,'');t.dispatchEvent(new Event('input',{bubbles:true}));set.call(t,${JSON.stringify(draftText)});t.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  const draftNow = () => c.eval("document.querySelector('.ai-input')?.value ?? ''");
  const expanded = () => c.eval("!!document.querySelector('.island.expanded')");
  await collapseAll();
  await S.inv("open:tab", "assistant");
  if (await waitFor(() => c.eval("!!document.querySelector('.ai-input')"), 8000)) {
    await typeDraft();
    if (await c.eval("!!document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]')")) {
      await outside();
      await c.eval("document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]').click()");
      S.ok("đang có nháp: bấm bỏ ghim ⇒ island thu ngay", await waitFor(async () => !(await expanded()), 5000), await mode());
      await S.inv("open:tab", "assistant");
      await waitFor(() => c.eval("!!document.querySelector('.ai-input')"), 8000);
    }
    S.ok("mở lại vẫn còn nguyên bản nháp", (await draftNow()) === draftText, await draftNow());
    await typeDraft();
    await outside(); await c.eval("document.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:null}))");
    await sleep(3500);
    S.ok("đang gõ nháp: chuột rời ra ngoài KHÔNG làm island thu", await expanded(), await mode());
    S.ok("bản nháp còn nguyên", (await draftNow()) === draftText, await draftNow());
  } else S.ok("mở được tab Trợ lý để thử bản nháp", false);
  S.info("bảng tác nhân × Live", JSON.stringify(rows));
  await S.shot("s9-live-final.png");
});

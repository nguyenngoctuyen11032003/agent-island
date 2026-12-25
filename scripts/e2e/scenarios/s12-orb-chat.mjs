// E2E 12 (Gói I, i-hotkey): phím tắt toàn cục "Trò chuyện với AI (bóng)" → Orb + PHIÊN MỚI; nhấn lại = thu.
// App cô lập (CDP). Phím được gọi qua cơ chế có sẵn của trang Cài đặt ("Thử": IPC hotkeys:test chạy ĐÚNG hàm xử lý đã đăng ký của phím),
// không bơm bàn phím thật. Giọng nói không khả dụng (thư mục giọng không ghi được, không tải gì) nên bóng mở bằng ô nhập gọn; chế độ giọng
// (Live) kiểm bằng sự kiện kiểm thử `ai:orb-chat` (không cần mic thật). Provider giả AGENT_ISLAND_MOCK_CHAT=1 (không gọi mô hình thật, không tốn token).
import { join } from "node:path";
import { startScenario, sleep } from "../lib/app.mjs";

const S = await startScenario("s12-orb-chat", { timeoutMs: 360_000 });
await S.run(async () => {
  await S.start({ extraEnv: { AGENT_ISLAND_MOCK_CHAT: "1", AGENT_ISLAND_VOICE_DIR: join(process.platform === "win32" ? "Z:\\" : "/proc/none", "khong-ton-tai", "voice") } });
  await sleep(3500);
  const c = S.c;
  const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(120); } return false; };
  const has = (sel) => c.eval(`!!document.querySelector(${JSON.stringify(sel)})`);
  const bubbleShown = () => c.eval("document.querySelector('.ocb')?.getAttribute('data-shown') === 'true'");
  const convs = async () => (await S.ns("chat", "list")) ?? [];
  const winW = () => c.eval("window.innerWidth");

  // ---- phím đã đăng ký thật với hệ điều hành? ----
  const hk = await S.inv("hotkeys:status");
  const st = (hk ?? []).find((x) => x.id === "orbChatHotkey");
  S.ok("phím 'Trò chuyện với AI (bóng)' có trong trạng thái phím tắt", !!st, JSON.stringify(st ?? {}));
  S.ok("mặc định Ctrl+Alt+Shift+O, không trùng phím nào khác", st?.accelerator === "CommandOrControl+Alt+Shift+O" && hk.filter((x) => x.accelerator === st.accelerator).length === 1);
  const viaKey = st?.state === "registered";
  S.info("phím đăng ký thật", viaKey ? "registered (gọi qua hotkeys:test)" : `trạng thái ${st?.state}: dùng sự kiện kiểm thử thay thế`);
  const press = async () => {
    if (viaKey) { const r = await S.inv("hotkeys:test", "orbChatHotkey"); return r?.ok && r?.ran; }
    await c.eval("window.dispatchEvent(new CustomEvent('ai:orb-chat',{detail:{op:'toggle',mode:'text'}}))"); return true;
  };
  const fire = (detail) => c.eval(`window.dispatchEvent(new CustomEvent('ai:orb-chat',{detail:${JSON.stringify(detail)}}))`);

  const w0 = await winW();
  const n0 = (await convs()).length;
  S.ok("trước khi nhấn: island ở dạng thu (pill), chưa có bóng", (await has(".island.pill, .island.notice")) && !(await has(".sorb-root")));

  // ---- 1) nhấn phím: Orb + bong bóng + ô nhập, island KHÔNG bung ----
  S.ok("nhấn phím chạy được hàm xử lý", await press());
  S.ok("Orb bóng trò chuyện hiện (cửa sổ orb, chế độ chat)", await waitFor(() => has('.sorb-root[data-chat="true"][data-shown="true"]'), 8000));
  const wChat = await winW();
  S.ok("cửa sổ rộng ra chứa bong bóng nhưng KHÔNG phải cả island lớn", wChat > 200 && wChat < w0, `${w0} → ${wChat}`);
  S.ok("island không bung cồng kềnh", !(await has(".island.expanded .dock")) && (await c.eval("document.querySelector('.island')?.getBoundingClientRect().height ?? 0")) <= 140 || (await has(".island.sorb-disc")));
  S.ok("bong bóng hiện kèm ô nhập gọn (không có giọng)", await waitFor(bubbleShown, 4000) && await has(".ocb-input"));
  S.ok("trạng thái rõ ràng cho trình đọc màn hình (role=status)", await has('.ocb-bar [role="status"]'));
  S.ok("phiên MỚI: khung hội thoại trống, không kéo ngữ cảnh cũ", (await c.eval("document.querySelectorAll('.aix-row').length")) === 0);
  S.ok("Orb có tooltip kèm phím tắt", /Ctrl \+ Alt \+ Shift \+ O/.test(await c.eval("document.querySelector('.sorb')?.title ?? ''")), await c.eval("document.querySelector('.sorb')?.title ?? ''"));
  await sleep(500);
  await S.shot("s12-orb-chat-open.png");

  // ---- 2) gõ câu hỏi ở ô nhập gọn → hội thoại MỚI được tạo và lưu ----
  const type = (text) => c.eval(`(()=>{const el=document.querySelector('.ocb-input');if(!el)return false;el.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(text)});el.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  S.ok("gõ chữ vào ô nhập", await type("Xin chào, đây là phiên bóng thứ nhất"));
  await sleep(200);
  await c.eval("document.querySelector('.ocb-send')?.click()");
  S.ok("hội thoại MỚI được tạo (danh sách tăng 1)", await waitFor(async () => (await convs()).length === n0 + 1, 10_000), `${n0} → ${(await convs()).length}`);
  const first = (await convs())[0];
  S.ok("bong bóng hiện câu trả lời (phụ đề)", await waitFor(() => c.eval("(document.querySelector('.ocb-text')?.textContent ?? '').length > 3"), 10_000), await c.eval("document.querySelector('.ocb-text')?.textContent ?? ''"));
  await S.shot("s12-orb-chat-reply.png");
  // Bố cục: quả cầu → viên trạng thái → khung chữ, xếp dọc và cân giữa; khung ôm sát chữ.
  const rect = (sel) => c.eval(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,cx:r.x+r.width/2}})()`);
  const orbR = await rect(".sorb"), pillR = await rect(".ocb-pill"), cardR = await rect(".ocb-card");
  S.ok("viên trạng thái nằm ngay dưới quả cầu, khung chữ nằm dưới viên", pillR.y >= orbR.y + orbR.h - 14 && cardR.y >= pillR.y + pillR.h, JSON.stringify({ orbR, pillR, cardR }));
  S.ok("cả ba cân giữa cùng một trục", Math.abs(pillR.cx - orbR.cx) <= 1.5 && Math.abs(cardR.cx - orbR.cx) <= 1.5);
  // Quả cầu lớn (chỉ có khi trợ lý đang hoạt động) phải cùng trục với thanh và khung chữ.
  const sphereR = await rect(".sorb-sphere");
  if (sphereR) S.ok("khối cầu cùng trục với thanh và khung chữ (≤ 1 px)", Math.abs(sphereR.cx - pillR.cx) <= 1 && Math.abs(sphereR.cx - cardR.cx) <= 1, JSON.stringify({ sphereR, pillR, cardR }));
  S.ok("khung chữ nằm gọn trong cửa sổ", cardR.x >= 0 && cardR.x + cardR.w <= wChat && cardR.y + cardR.h <= (await c.eval("window.innerHeight")));
  S.ok("có nút ✕ kết thúc với nhãn cho trình đọc màn hình", !!(await c.eval("document.querySelector('.ocb-end')?.getAttribute('aria-label')")));

  // ---- 3) nhấn lại = thu bóng, phiên đã lưu ----
  S.ok("nhấn lần nữa chạy được", await press());
  S.ok("Orb thu lại (bóng biến mất)", await waitFor(async () => !(await has(".sorb-root")), 8000));
  S.ok("cửa sổ trở về cỡ island", await waitFor(async () => (await winW()) === w0, 6000), `${await winW()} vs ${w0}`);
  await sleep(1500);
  S.info("island sau khi thu bóng", await c.eval("[...document.querySelectorAll('.island')].map((e) => e.className + ' ' + Math.round(e.getBoundingClientRect().height)).join(' | ')"));
  S.info("ghim/tab sau khi thu", await c.eval("JSON.stringify({pinHard: !!document.querySelector('.dock [data-dock-id=pin][aria-pressed=true]'), assistant: !!document.querySelector('.assistant'), live: !!document.querySelector('.ai-live'), busyThread: document.querySelector('.ai-thread')?.getAttribute('aria-busy')})"));
  // Con trỏ THẬT của máy đang nằm trên vùng island thì island mở theo cơ chế rê chuột (có sẵn từ trước): chỉ coi là lỗi khi bị GHIM hoặc còn Live.
  const pinnedNow = () => has(".dock [data-dock-id=pin][aria-pressed=true]");
  S.ok("island KHÔNG tự bị ghim/bật lên sau khi thu bóng", !(await pinnedNow()) && !(await has(".ai-live")));
  S.ok("phiên cũ vẫn còn trong danh sách", (await convs()).some((x) => x.id === first.id));

  // ---- 4) nhấn lần nữa: phiên MỚI khác phiên cũ, không dính ngữ cảnh cũ ----
  S.ok("mở lại bằng phím", await press());
  S.ok("bóng hiện lại", await waitFor(() => has('.sorb-root[data-chat="true"][data-shown="true"]'), 8000));
  await waitFor(() => has(".ocb-input"), 4000);
  S.ok("phiên thứ hai trống (không tải lại hội thoại gần nhất)", (await c.eval("document.querySelectorAll('.aix-row').length")) === 0);
  await type("Câu hỏi của phiên bóng thứ hai"); await sleep(200);
  await c.eval("document.querySelector('.ocb-send')?.click()");
  S.ok("danh sách hội thoại tăng lên 2 phiên riêng", await waitFor(async () => (await convs()).length === n0 + 2, 10_000), String((await convs()).length));
  const all = await convs();
  const second = all.find((x) => x.id !== first.id && !/thứ nhất/.test(x.title ?? ""));
  const full = second ? await S.ns("chat", "get", second.id) : null;
  S.ok("phiên 2 chỉ chứa tin của chính nó", !!full && full.messages.length >= 1 && full.messages.every((m) => !/thứ nhất/.test(m.content ?? "")), JSON.stringify((full?.messages ?? []).map((m) => (m.content ?? "").slice(0, 30))));
  S.ok("phiên 1 còn nguyên", (await S.ns("chat", "get", first.id))?.messages?.some((m) => /thứ nhất/.test(m.content ?? "")));
  await S.shot("s12-orb-chat-second.png");

  // ---- 5) Esc trong ô nhập đóng bóng ----
  await c.eval("(()=>{const el=document.querySelector('.ocb-input');el?.focus();el?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))})()");
  S.ok("Esc ở ô nhập đóng bóng", await waitFor(async () => !(await has(".sorb-root")), 6000));
  await sleep(1200);

  // ---- 6) chế độ giọng (Live): bóng mở, Live chạy dưới Orb, nhấn lại dừng Live theo đường chuẩn và thu ----
  await fire({ op: "toggle", mode: "live" });
  S.ok("chế độ giọng: Orb hiện + màn Live dựng (ẩn) dưới Orb", await waitFor(async () => (await has('.sorb-root[data-chat="true"]')) && (await has(".ai-live")), 10_000));
  S.ok("island không bung khi Live bật (Live không ghim island)", !(await has(".island.expanded .dock")) || (await has(".island.sorb-disc")));
  await sleep(1500);
  await S.shot("s12-orb-chat-live.png");
  await fire({ op: "toggle" });
  S.ok("nhấn lại: Live dừng (màn Live gỡ) và Orb thu", await waitFor(async () => !(await has(".ai-live")) && !(await has(".sorb-root")), 10_000));
  await sleep(1800);
  S.ok("sau khi đóng bóng giọng, island KHÔNG bị ghim và không còn Live", !(await pinnedNow()) && !(await has(".ai-live")));

  // ---- 6b) nút ✕ cạnh quả cầu kết thúc cuộc trò chuyện như nhấn lại phím ----
  await fire({ op: "toggle", mode: "live" });
  S.ok("mở lại chế độ giọng", await waitFor(async () => (await has(".ai-live")) && (await has(".ocb-end")), 10_000));
  await c.eval("document.querySelector('.ocb-end').click()");
  S.ok("bấm ✕: Live dừng và Orb thu", await waitFor(async () => !(await has(".ai-live")) && !(await has(".sorb-root")), 10_000));
  await sleep(1200);

  // ---- 7) đang Live ở phiên khác (island thường) rồi nhấn phím → sang phiên mới ----
  await S.inv("open:tab", "live");
  S.ok("Live chạy ở island thường", await waitFor(() => has(".ai-live"), 8000));
  await fire({ op: "toggle", mode: "text" });
  S.ok("nhấn phím: sang bóng phiên mới, Live cũ dừng, không mất phiên", await waitFor(async () => (await has('.sorb-root[data-chat="true"]')) && !(await has(".ai-live")), 10_000));
  await fire({ op: "close" });
  S.ok("đóng bóng", await waitFor(async () => !(await has(".sorb-root")), 8000));

  S.ok("không có ngoại lệ JS trong trang", S.exceptions().length === 0, S.exceptions().join(" | ").slice(0, 300));
});

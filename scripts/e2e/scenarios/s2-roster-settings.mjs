// E2E 2 (từ M7): roster 1 phiên + 10 subagent, "cần bạn" (quyền), Stop khi còn subagent nền, trang Cài đặt (nhóm, Giao diện sáng + cỡ chữ 150%,
// tìm không dấu), IPC vị trí/đầu vào/cấu hình/onboarding. Ghép đôi điện thoại KHÔNG chạy ở đây (cần mở cổng trên giao diện LAN; luật: chỉ 127.0.0.1).
import { startScenario, sleep } from "../lib/app.mjs";

const S = await startScenario("s2-roster-settings");
await S.run(async () => {
  await S.start();
  await sleep(1500);
  const cwd = "D:/proj-r1", hk = S.hookEv;

  // A. Roster
  await S.hook(hk.sessionStart("r1", cwd));
  await S.hook(hk.prompt("r1", cwd, "chia việc"));
  for (let i = 1; i <= 10; i++) await S.hook(hk.subagentStart("r1", cwd, `a${i}`));
  await sleep(900);
  let s = await S.snap();
  const rost = s.data?.roster;
  S.ok("roster: 1 phiên + 10 subagent = 11 agent", rost && rost.active === 11, `active=${rost?.active} sub=${rost?.subagentsActive}`);
  const run = s.arb?.primary;
  // Từ #137 hoạt động "running" đếm theo PHIÊN chính (subagent gộp vào phiên cha, chỉ báo ở data.subagents): 1 phiên + 10 subagent → count=1.
  S.ok("hoạt động agents:running đếm theo phiên: 1 phiên + 10 agent phụ", run?.moduleId === "agents" && run?.data?.count === 1 && run?.data?.subagents === 10, `primary=${run?.key} count=${run?.data?.count} subagents=${run?.data?.subagents}`);
  const badge = await S.ev(`return [...document.querySelectorAll('.island .ros-badge')].map((b) => ({aria:b.getAttribute('aria-label'), text:b.textContent}))`);
  // Trên viên thuốc mỗi trạng thái là một huy hiệu riêng, nhãn đọc là của chính trạng thái đó (RosterBadgeParts, #148), không phải câu tổng "N phiên agent: …".
  S.ok("viên thuốc có huy hiệu theo phiên: 1 đang chạy (agent phụ không cộng thêm)", badge.length === 1 && badge[0].text.trim() === "1" && badge[0].aria === "1 đang chạy", JSON.stringify(badge));
  await S.shot("s2-pill-11.png");
  // Phiên chính độc lập (dự án khác) KHÔNG bị gộp vào nhau: thêm 2 phiên → count=3, agent phụ vẫn 10.
  for (const id of ["r2", "r3"]) { await S.hook(hk.sessionStart(id, `D:/proj-${id}`)); await S.hook(hk.prompt(id, `D:/proj-${id}`, "việc riêng")); }
  await sleep(900);
  const run3 = (await S.snap()).arb?.primary;
  S.ok("3 phiên chính độc lập → count=3 (không gộp nhầm)", run3?.data?.count === 3 && run3?.data?.subagents === 10, `count=${run3?.data?.count} subagents=${run3?.data?.subagents}`);

  // B. Cần bạn
  const pending = S.perm(hk.permission("r1", cwd, "Bash", { command: "npm run build" }));
  await sleep(900);
  s = await S.snap();
  S.ok("roster: có đơn vị cần bạn (quyền)", s.data?.roster?.totals?.needsYou >= 1, `needsYou=${s.data?.roster?.totals?.needsYou}`);
  const dom = await S.ev(`return {chips:[...document.querySelectorAll('.ros-chip')].map(c=>c.dataset.kind+':'+(c.dataset.reason||'')), notice: !!document.querySelector('.notice')}`);
  S.ok("giao diện hiện lý do cần bạn", dom.chips.some((c) => c.startsWith("needs")) || dom.notice, JSON.stringify(dom));
  await S.shot("s2-needs.png");
  await S.inv("perm:decide", s.permissions[0].id, "deny"); await pending;
  await S.hook(hk.stop("r1", cwd, "Xong", [{ id: "a1", type: "subagent" }, { id: "a2", type: "subagent" }, { id: "a3", type: "subagent" }, { id: "a4", type: "subagent" }]));
  await sleep(700);
  S.ok("Stop khi còn 4 subagent nền: vẫn đếm đang chạy (≥ 5)", (await S.snap()).data?.roster?.active >= 5);

  // C. Cài đặt
  const st = await S.openSettings();
  S.ok("cửa sổ Cài đặt mở", !!st);
  if (st) {
    await sleep(1200);
    const pages = await st.body(`return [...document.querySelectorAll('button.nav')].map(n=>n.textContent)`);
    S.ok("thanh bên Cài đặt có đúng 8 trang", pages.length === 8, pages.join("|"));
    await st.body(`const b=[...document.querySelectorAll('button.nav')].find(n=>/Giao diện|Appearance/.test(n.textContent)); b&&b.click(); return !!b`);
    await sleep(900);
    const ap = await st.body(`return {seg: document.querySelectorAll('.ai-segmented, [role=radiogroup]').length, slider: document.querySelectorAll('input[type=range]').length, text: document.body.innerText}`);
    S.ok("trang Giao diện có chọn màu + thanh cỡ chữ", ap.seg >= 1 && ap.slider >= 1, `seg=${ap.seg} slider=${ap.slider}`);
    S.ok("trang Giao diện có Cử chỉ + Vị trí island", /Cử chỉ|Gestures/.test(ap.text ?? "") && /Vị trí|position/i.test(ap.text ?? ""));
    await S.shot("s2-settings-appearance.png", st);
    await S.inv("settings:set", { features: { ui: { scheme: "light", textScale: 150 } } });
    let attrs = {};
    for (let i = 0; i < 30; i++) { attrs = await st.body(`return { scheme: document.documentElement.dataset.scheme, scale: document.documentElement.style.getPropertyValue('--ai-text-scale') }`); if (attrs.scheme === "light" && attrs.scale === "1.5") break; await sleep(300); }
    S.ok("đổi sang sáng + cỡ chữ 150% áp lên Cài đặt", attrs.scheme === "light" && attrs.scale === "1.5", JSON.stringify(attrs));
    await S.shot("s2-settings-light.png", st);
    await st.body(`const i=document.querySelector('input[type=search], input[placeholder*="Tìm"], input[aria-label*="Tìm"]'); if(!i) return false; const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i,'ban phim'); i.dispatchEvent(new Event('input',{bubbles:true})); return true`);
    await sleep(600);
    const hits = await st.body(`const pane=document.querySelector('.pane, main'); return (pane?.innerText||document.body.innerText).slice(0,200)`);
    S.ok("tìm không dấu 'ban phim' ra kết quả Phím tắt", /Phím tắt|Hotkeys|phím/i.test(hits), hits.slice(0, 120));
  }
  S.ok("island vẫn luôn tối (data-scheme = dark)", (await S.ev(`return document.documentElement.dataset.scheme`)) === "dark");

  // D. Ghép đôi: có chủ đích KHÔNG thử (mở cổng LAN trái luật cô lập). Chỉ kiểm lớp IPC an toàn.
  const ifs = await S.ns("pair", "interfaces");
  S.ok("pair:interfaces liệt kê giao diện", Array.isArray(ifs), JSON.stringify(ifs).slice(0, 160));
  S.ok("pair:setIface từ chối 0.0.0.0", (await S.ns("pair", "setIface", "0.0.0.0")) === false);
  S.ok("ghép đôi mặc định TẮT: không nghe cổng", (await S.ns("pair", "status")).listening === false);
  S.info("ghép đôi điện thoại qua LAN", "⚠️ không chạy trong E2E tự động (cần giao diện LAN, luật cô lập chỉ 127.0.0.1); xem tests/pairing và docs/qa-manual.md");

  // E. Vị trí, đầu vào, cấu hình, onboarding
  const disp = await S.ns("place", "displays");
  S.ok("place:displays", Array.isArray(disp) && disp.length >= 1, JSON.stringify(disp).slice(0, 120));
  S.ok("place:preview trả vùng đặt", !!(await S.ns("place", "preview", { align: "center", offsetY: 0, offsetX: 0, avoidNotch: false })));
  S.ok("input:status", !!(await S.ns("input", "status")));
  const secs = await S.ns("cfg", "sections");
  S.ok("cfg:sections có ≥ 10 mục", Array.isArray(secs) && secs.length >= 10, `n=${secs?.length}`);
  const pre = await S.ns("onb", "presets");
  S.ok("onb:presets trả 6", Array.isArray(pre) && pre.length === 6, `n=${pre?.length}`);
  S.ok("không ngoại lệ JS (island + Cài đặt)", S.exceptions().length === 0, S.exceptions().join(" | ").slice(0, 400));
});

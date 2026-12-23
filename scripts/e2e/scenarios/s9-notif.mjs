// E2E 9 (h-notif): thông báo của agent — chặn/cần làm tiếp/thông tin, nhấp = đã đọc, gom quyền subagent, thẻ quyền tự gỡ khi đã trả lời ở terminal.
// Chạy: E2E_LANG=vi|en node scripts/e2e/scenarios/s9-notif.mjs (mặc định vi). Dùng hook/hook.js THẬT cho các ca quyền (tiến trình con; kill theo PID của mình).
import { spawn } from "node:child_process";
import { join } from "node:path";
import { ROOT, startScenario, sleep } from "../lib/app.mjs";

const LANG = process.env.E2E_LANG === "en" ? "en" : "vi";
const S = await startScenario("s9-notif", { language: LANG });

/** Chạy hook/hook.js thật với payload qua stdin (như Claude Code gọi). Trả { child, done } — done resolve { code, out } khi hook thoát. */
function realHook(payload) {
  const child = spawn(process.execPath, [join(ROOT, "hook", "hook.js")], {
    env: { ...process.env, AGENT_ISLAND_HOME: S.app.home, CLAUDE_PID: String(process.pid) }, stdio: ["pipe", "pipe", "ignore"], windowsHide: true,
  });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  const done = new Promise((res) => child.on("exit", (code) => res({ code, out })));
  child.stdin.end(JSON.stringify(payload));
  return { child, done };
}
const withSub = (p, id, type = "Explore") => ({ ...p, agent_id: id, agent_type: type });

await S.run(async () => {
  await S.start();
  const hk = S.hookEv;
  const cwd = (n) => join(S.app.tmp, "work", n);
  await sleep(2500);
  await S.ev(`window.__news = []; window.island.onNews((n) => window.__news.push(n)); return true`);

  const inbox = async () => {
    const r = await S.ns("inbox", "list", { filter: "all", limit: 200 });
    return { unread: r.counts.unread, total: r.counts.total, items: r.items.map((i) => ({ id: i.id, title: i.title, state: i.state })) };
  };
  const newsAll = () => S.ev(`return window.__news.length`);
  const popup = () => S.ev(`const n = document.querySelector('.island.notice .notice'); return n ? n.innerText.replace(/\\s+/g, ' ') : null`);
  const waitPopup = (ms = 6000) => S.waitFor(S.c, "!!document.querySelector('.island.notice .notice')", ms, "thông báo hiện").then(() => true, () => false);
  const clickNotice = () => S.ev(`const n = document.querySelector('.island.notice .notice'); if (!n) return false; n.click(); return true`);
  const sessionOf = async (sid) => (await S.snap()).sessions.find((x) => x.id === sid);
  const drainPopups = async () => { // đóng mọi popup còn sót giữa các ca (nhấp = đã đọc) để ca sau đo sạch
    for (let i = 0; i < 6 && (await popup()) !== null; i++) { await clickNotice(); await sleep(700); }
  };
  const start = async (sid, name, prompt = "làm việc") => { await S.hook(hk.sessionStart(sid, cwd(name))); await S.hook(hk.prompt(sid, cwd(name), prompt)); await sleep(500); };

  // ============ (i) quyền của agent CHÍNH (hook.js thật): thẻ có lựa chọn; nhấp chỉ đánh dấu "đã xem", KHÔNG quyết
  await start("m1", "alpha");
  const base0 = await inbox();
  const P1 = realHook(hk.permission("m1", cwd("alpha"), "Bash", { command: "npm run build" }));
  await sleep(1500);
  let snap = await S.snap();
  S.ok("(i) quyền agent chính vào hàng đợi (hook.js thật)", snap.permissions.length === 1, `n=${snap.permissions.length}`);
  S.ok("(i) island hiện thẻ có nút lựa chọn (Cho phép / Từ chối / Ở terminal)", (await waitPopup()) && (await S.ev(`return !!document.querySelector('.island .notice .btn.allow') && !!document.querySelector('.island .notice .btn.deny')`)), String(await popup()).slice(0, 160));
  await S.shot(`s9-${LANG}-1-perm-main.png`);
  const bI = await inbox();
  S.ok("(i) hộp thư có mục chưa đọc cho yêu cầu quyền", bI.unread > base0.unread, `chưa đọc ${base0.unread}→${bI.unread}`);
  await clickNotice(); await sleep(900);
  const aI = await inbox();
  snap = await S.snap();
  S.ok("(i) nhấp thẻ ⇒ huy hiệu chưa đọc giảm về 0 (đã đọc)", aI.unread === 0, `chưa đọc ${bI.unread}→${aI.unread}; ${JSON.stringify(aI.items.map((i) => i.state))}`);
  S.ok("(i) nhấp KHÔNG quyết định: yêu cầu vẫn chờ, hook chưa nhận gì", snap.permissions.length === 1 && (await Promise.race([P1.done.then(() => "xong"), sleep(300).then(() => "chờ")])) === "chờ");
  const seenChip = await S.ev(`return document.querySelector('.island .pq-seen')?.textContent ?? null`);
  S.ok("(i) hiện nhãn 'đã xem, chưa quyết'", typeof seenChip === "string" && /(Đã xem|Seen)/i.test(seenChip), String(seenChip));
  await S.shot(`s9-${LANG}-1b-perm-seen.png`);
  await S.inv("perm:decide", snap.permissions[0].id, "deny");
  const r1 = await P1.done;
  S.ok("(i) quyết ở island ⇒ hook.js nhận deny", /"behavior":"deny"/.test(r1.out), r1.out.slice(0, 120));
  await sleep(600); await drainPopups();

  // ============ (ii) 3 yêu cầu quyền liên tiếp của SUBAGENT trong cùng phiên: một thẻ gộp, không dồn thông báo/âm
  await start("s2", "beta");
  const n0 = await newsAll(); const b0 = await inbox();
  const subs = ["npm run lint", "npm run typecheck", "npm test"].map((cmd, i) => S.perm(withSub(hk.permission("s2", cwd("beta"), "Bash", { command: cmd }), "agt" + (i + 1))));
  await sleep(1800);
  snap = await S.snap();
  S.ok("(ii) 3 yêu cầu subagent đều giữ trong hàng đợi (không bị nuốt)", snap.permissions.length === 3, `n=${snap.permissions.length}`);
  const inb2 = await inbox();
  S.ok("(ii) hộp thư không phình theo từng yêu cầu (≤ 2 mục mới cho cả 3)", inb2.unread - b0.unread <= 2 && inb2.unread - b0.unread >= 1, `chưa đọc ${b0.unread}→${inb2.unread}`);
  const chimes = (await newsAll()) - n0;
  S.ok("(ii) chỉ một tiếng báo cho cả cụm (không âm từng yêu cầu)", chimes === 1, `số tiếng=${chimes}`);
  await waitPopup();
  const sub = await S.ev(`return [...document.querySelectorAll('.island .notice .pq-tag-sub')].map((e) => e.textContent)`);
  S.ok("(ii) thẻ gắn nhãn 'agent con' + hàng đợi gộp một thẻ", sub.length >= 1 && /(Agent con|Subagent)/i.test(sub[0]) && (await S.ev(`return document.querySelectorAll('.island .notice > .notice-row, .island .notice .notice-row').length`)) === 1, JSON.stringify(sub));
  await S.shot(`s9-${LANG}-2-subagent-group.png`);
  for (const p of snap.permissions) await S.inv("perm:decide", p.id, "deny");
  const subRes = await Promise.all(subs);
  S.ok("(ii) từ chối từng cái ⇒ cả 3 hook nhận deny rõ ràng", subRes.every((r) => /"behavior":"deny"/.test(r.body)), subRes.map((r) => r.body.slice(0, 60)).join(" | "));
  await sleep(600); await drainPopups();

  // ============ (iii) Stop kèm câu hỏi ⇒ thông báo cần làm tiếp (có trích đoạn); (viii) nhấp ⇒ đã đọc
  await start("s3", "gamma");
  const bq = await inbox(); const nq = await newsAll();
  await S.hook(hk.stop("s3", cwd("gamma"), "Mình đã sửa xong lỗi đăng nhập. Bạn có muốn tôi tiếp tục chạy bộ test đầy đủ không?"));
  await sleep(1500);
  const pq = await popup();
  S.ok("(iii) Stop có câu hỏi ⇒ popup nêu câu hỏi", pq !== null && /tiếp tục chạy bộ test|continue/.test(pq), String(pq).slice(0, 200));
  S.ok("(iii) có nút 'Mở terminal' thật (không nút giả)", await S.ev(`return [...document.querySelectorAll('.island .notice .pq-term button')].some((b) => /(Mở terminal|Open terminal)/i.test(b.textContent))`));
  S.ok("(iii) có 1 tiếng báo + 1 mục hộp thư chưa đọc", (await newsAll()) - nq === 1 && (await inbox()).unread - bq.unread === 1, `tiếng=${(await newsAll()) - nq} chưa đọc ${bq.unread}→${(await inbox()).unread}`);
  await sleep(1500); // đợi island dựng xong chiều cao theo nội dung (ResizeObserver) trước khi chụp
  await S.shot(`s9-${LANG}-3-followup.png`);
  const bClick = await inbox();
  await clickNotice(); await sleep(900);
  const aClick = await inbox();
  S.ok("(viii) nhấp thông báo ⇒ huy hiệu −1 và mục hộp thư đã đọc", aClick.unread === bClick.unread - 1, `chưa đọc ${bClick.unread}→${aClick.unread}`);
  S.ok("(viii) nhấp ⇒ popup đóng (không treo)", (await popup()) === null, String(await popup()).slice(0, 80));
  await drainPopups();

  // ============ (vi) idle_prompt sau Stop-hỏi ⇒ không trùng
  const nI = await newsAll(); const bi = await inbox();
  await S.hook(hk.notification("s3", cwd("gamma"), "Claude is waiting for your input", "idle_prompt"));
  await sleep(1200);
  S.ok("(vi) idle_prompt sau khi đã báo câu hỏi ⇒ không thêm tiếng/mục/popup", (await newsAll()) === nI && (await inbox()).total === bi.total && (await popup()) === null, `tiếng ${nI}→${await newsAll()} mục ${bi.total}→${(await inbox()).total}`);

  // ============ (iv) Stop KHÔNG có câu hỏi ⇒ im lặng
  await start("s4", "delta");
  const n4 = await newsAll(); const b4 = await inbox();
  await S.hook(hk.stop("s4", cwd("delta"), "Đã sửa xong lỗi và toàn bộ test đều xanh. Hết."));
  await sleep(1800);
  const s4 = await sessionOf("s4");
  S.ok("(iv) Stop thường: phiên 'done' nhưng KHÔNG popup/âm/mục hộp thư", s4?.state === "done" && (await popup()) === null && (await newsAll()) === n4 && (await inbox()).total === b4.total, `state=${s4?.state} popup=${await popup()} tiếng ${n4}→${await newsAll()} mục ${b4.total}→${(await inbox()).total}`);
  await S.shot(`s9-${LANG}-4-done-silent.png`);

  // ============ (v) SubagentStart/Stop ⇒ im lặng
  await start("s5", "epsilon");
  const n5 = await newsAll(); const b5 = await inbox();
  await S.hook(hk.subagentStart("s5", cwd("epsilon"), "x1", "Explore"));
  await S.hook(withSub(hk.preTool("s5", cwd("epsilon"), "Read", { file_path: "a.ts" }, "tt1"), "x1"));
  await S.hook(withSub(hk.postTool("s5", cwd("epsilon"), "Read", "tt1"), "x1"));
  await S.hook(hk.subagentStop("s5", cwd("epsilon"), "x1", "Explore"));
  await sleep(1500);
  S.ok("(v) SubagentStart/Stop + công cụ của subagent ⇒ im lặng (không popup/âm/hộp thư)", (await popup()) === null && (await newsAll()) === n5 && (await inbox()).total === b5.total, `tiếng ${n5}→${await newsAll()} mục ${b5.total}→${(await inbox()).total} popup=${await popup()}`);

  // ============ (vii) thẻ quyền rồi PostToolUse (đã trả lời ở terminal) ⇒ thẻ tự gỡ
  await start("s7", "zeta");
  const b7 = await inbox();
  const P7 = realHook(hk.permission("s7", cwd("zeta"), "Bash", { command: "npm run build" }));
  await sleep(1500);
  S.ok("(vii) thẻ quyền hiện + có mục chưa đọc", (await S.snap()).permissions.length === 1 && (await inbox()).unread === b7.unread + 1, `chưa đọc ${b7.unread}→${(await inbox()).unread}`);
  await S.hook(hk.preTool("s7", cwd("zeta"), "Bash", { command: "npm run build" }, "bt1"));
  await S.hook(hk.postTool("s7", cwd("zeta"), "Bash", "bt1"));
  const r7 = await Promise.race([P7.done, sleep(8000).then(() => null)]);
  snap = await S.snap();
  S.ok("(vii-a) PostToolUse cùng lệnh ⇒ thẻ tự gỡ, hook.js nhận {} (KHÔNG allow/deny thay người dùng)", snap.permissions.length === 0 && r7 !== null && !/"behavior"/.test(r7.out), `n=${snap.permissions.length} hook=${JSON.stringify(r7)}`);
  await sleep(800);
  S.ok("(vii-a) mục hộp thư của yêu cầu đó không còn 'chưa đọc'", (await inbox()).unread === b7.unread, `chưa đọc ${b7.unread}→${(await inbox()).unread}`);
  await drainPopups();
  // (vii-b) hook bị hủy (Claude Code kill hook.js khi bạn trả lời ở terminal): đóng kết nối ⇒ gỡ thẻ
  const P7b = realHook(hk.permission("s7", cwd("zeta"), "Bash", { command: "git status" }));
  await sleep(1500);
  const had = (await S.snap()).permissions.length;
  P7b.child.kill(); // đúng PID tiến trình do kịch bản này sinh ra
  await P7b.done; await sleep(1200);
  S.ok("(vii-b) hook bị hủy (đóng kết nối) ⇒ thẻ tự gỡ", had === 1 && (await S.snap()).permissions.length === 0, `trước=${had} sau=${(await S.snap()).permissions.length}`);
  await drainPopups();
  // (vii-c) người dùng gõ prompt mới ⇒ thẻ cũ gỡ
  const P7c = realHook(hk.permission("s7", cwd("zeta"), "Bash", { command: "ls" }));
  await sleep(1500);
  await S.hook(hk.prompt("s7", cwd("zeta"), "thôi bỏ qua"));
  const r7c = await Promise.race([P7c.done, sleep(8000).then(() => null)]);
  S.ok("(vii-c) UserPromptSubmit ⇒ thẻ cũ tự gỡ, hook nhận {}", (await S.snap()).permissions.length === 0 && r7c !== null && !/"behavior"/.test(r7c.out), JSON.stringify(r7c));
  await drainPopups();

  // ============ SessionEnd ⇒ gỡ thẻ còn lại
  const P8 = S.perm(hk.permission("s7", cwd("zeta"), "Bash", { command: "echo end" }));
  await sleep(1200);
  await S.hook(hk.sessionEnd("s7", cwd("zeta")));
  const r8 = await Promise.race([P8, sleep(8000).then(() => null)]);
  S.ok("SessionEnd ⇒ thẻ tồn đọng được gỡ, hook nhận {}", (await S.snap()).permissions.length === 0 && r8 !== null && !/"behavior"/.test(r8.body ?? ""), JSON.stringify(r8)?.slice(0, 160));

  // ============ (ix) agent hỏi ngay ở terminal (Notification permission_prompt, KHÔNG có thẻ trả lời được trên island) ⇒ nút "Mở terminal" thật
  await start("s9", "eta");
  await sleep(2500); // cổng chuông chung: 1 tiếng / 2 giây, đợi tiếng của thẻ trước hết hạn
  const n9 = await newsAll();
  await S.hook(hk.notification("s9", cwd("eta"), "Claude needs your permission to use Bash", "permission_prompt"));
  await sleep(1500);
  S.ok("(ix) hỏi ở terminal ⇒ popup có 'Mở terminal' thật, KHÔNG nút Cho phép/Từ chối giả", (await waitPopup()) && (await S.ev(`return [...document.querySelectorAll('.island .notice .pq-term button')].some((b) => /(Mở terminal|Open terminal)/i.test(b.textContent)) && !document.querySelector('.island .notice .btn.allow')`)), String(await popup()).slice(0, 160));
  S.ok("(ix) có đúng 1 tiếng báo", (await newsAll()) - n9 === 1, `tiếng=${(await newsAll()) - n9}`);
  await sleep(1200);
  await S.shot(`s9-${LANG}-9-terminal-ask.png`);
  const b9 = await inbox();
  await clickNotice(); await sleep(900);
  // Phiên VẪN đang chờ bạn (chưa trả lời ở terminal) nên popup không biến mất: chuyển sang "đã xem, chưa quyết" (hết nháy/âm), không giả vờ đã xong.
  // Không có thẻ quyền trên island thì nhãn chỉ dành cho trình đọc màn hình (dòng "Trả lời ở terminal" đã nói thay): kiểm trạng thái thẻ + chữ của nhãn, không kiểm lớp nhìn thấy.
  S.ok("(ix) nhấp ⇒ đã đọc (huy hiệu giảm) + nhãn 'đã xem, chưa quyết' (phiên vẫn chờ)", (await inbox()).unread < b9.unread && (await S.ev(`return /${LANG === "en" ? "Seen, not decided" : "Đã xem, chưa quyết"}/i.test(document.querySelector('.island .notice.pq-seen-root [role=status]')?.textContent ?? "")`)), `chưa đọc ${b9.unread}→${(await inbox()).unread} popup=${await popup()}`);
  await S.hook(hk.sessionEnd("s9", cwd("eta")));

  const ex = S.exceptions();
  S.ok("không có ngoại lệ JS chưa bắt trong renderer", ex.length === 0, ex.slice(0, 2).join(" | "));
});

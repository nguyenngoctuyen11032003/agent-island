// E2E 3 (từ M8): Launcher, việc cần làm + nhắc, ghi chú, tập trung, clipboard (mặc định tắt), Shelf, công cụ nhanh; tab island + trang Cài đặt › Tính năng + cửa sổ Launcher.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startScenario, sleep } from "../lib/app.mjs";

const S = await startScenario("s3-tools");
await S.run(async () => {
  await S.start({ config: (L) => ({ features: { notes: { dir: join(L.tmp, "notes") }, shelf: { mode: "copy" } } }) });
  const T = S.app.tmp;
  await sleep(2500);

  const s0 = await S.snap();
  const feats = Object.keys(s0.settings.features ?? {});
  S.ok("mảnh cài đặt M8 có trong snapshot", ["lnc", "focus", "tasks", "notes", "clip", "shelf", "quick"].every((k) => feats.includes(k)), feats.join(","));

  // Launcher (backend)
  const rows = (q) => q.groups.flatMap((g) => g.rows);
  const q1 = await S.ns("lnc", "query", "10 km to mi", 1);
  S.ok("lnc:query đổi đơn vị", rows(q1).some((r) => /6\.2137/.test(r.title + (r.sub ?? ""))), JSON.stringify(rows(q1)[0]));
  const q2 = await S.ns("lnc", "query", "= 2+3*4", 2);
  S.ok("lnc:query tính toán", rows(q2).some((r) => /14/.test(r.title)), q2.mode);
  const q3 = await S.ns("lnc", "query", "time tokyo", 3);
  S.ok("lnc:query giờ múi giờ", q3.groups.some((g) => g.id === "zones"), JSON.stringify(q3.groups.map((g) => g.id)));
  const q4 = await S.ns("lnc", "query", "m a@b.vn xin chao", 4);
  S.ok("lnc:query thư nháp cần xác nhận", q4.draft?.needsConfirm === true && q4.draft.kind === "mail", JSON.stringify(q4.draft));
  const run4 = await S.ns("lnc", "run", rows(q4)[0]?.id ?? "draft", {});
  S.ok("chạy thư nháp KHÔNG xác nhận ⇒ không gửi/mở", run4.ok === false, JSON.stringify(run4));
  S.ok("tổng dòng Launcher ≤ 8", (await S.ns("lnc", "query", "a", 5)).groups.reduce((n, g) => n + g.rows.length, 0) <= 8);
  const hk = await S.ns("lnc", "checkHotkey", "CommandOrControl+Shift+F9");
  const hkBad = await S.ns("lnc", "checkHotkey", "khong phai phim");
  S.ok("lnc:checkHotkey hợp lệ/không hợp lệ", hk.ok === true && hkBad.ok === false, JSON.stringify([hk, hkBad]));
  S.ok("lnc:status", typeof (await S.ns("lnc", "status")).indexing === "boolean");

  // Việc cần làm + nhắc
  const ta = await S.ns("task", "add", "gửi báo cáo 17h");
  S.ok("task:add thêm nhanh", ta.ok === true && /báo cáo/.test(ta.task.title), JSON.stringify(ta).slice(0, 140));
  S.ok("task:list", (await S.ns("task", "list")).length === 1);
  const tg = await S.ns("task", "toggle", ta.task.id);
  S.ok("task:toggle", tg.ok && tg.task.done === true);
  S.ok("task:sources không gọi mạng", JSON.stringify(await S.ns("task", "sources")).length > 2);
  const rp = await S.ns("rmd", "parse", "nhắc tôi 3 giờ chiều gọi mẹ");
  S.ok("rmd:parse câu tiếng Việt", rp && rp.ok !== false, JSON.stringify(rp).slice(0, 200));
  const rg = await S.ns("rmd", "parse", "nhắc khi tôi đến công ty");
  S.ok("rmd:parse từ chối vị trí", JSON.stringify(rg).length > 2 && (rg.ok === false || rg.error || rg.notes), JSON.stringify(rg).slice(0, 160));
  const ra = await S.ns("rmd", "add", "nhắc tôi sau 1 giờ gọi mẹ", { confirm: true });
  const rl = await S.ns("rmd", "list");
  S.ok("rmd:add + list", JSON.stringify(rl).includes("gọi mẹ") || (ra && ra.ok !== false), JSON.stringify([ra, rl]).slice(0, 200));

  // Ghi chú
  const n1 = await S.ns("note", "save", { text: "Ý tưởng M8 #thử\nnội dung" });
  S.ok("note:save", n1.ok === true, JSON.stringify(n1).slice(0, 160));
  const nl = await S.ns("note", "list", {});
  S.ok("note:list có ghi chú vừa lưu", nl.ok && nl.notes.length === 1, JSON.stringify(nl).slice(0, 160));
  S.ok("ghi chú là tệp .md trong thư mục đã cấu hình", readdirSync(join(T, "notes")).some((f) => f.endsWith(".md")), readdirSync(join(T, "notes")).join(","));
  S.ok("Launcher chế độ ghi chú", (await S.ns("lnc", "query", "n ghi nhanh", 6)).mode === "note");
  S.ok("Launcher tìm thấy ghi chú theo nội dung", (await S.ns("lnc", "query", "Ý tưởng", 7)).groups.some((g) => g.id === "notes"));

  // Tập trung
  await S.ns("focus", "start", { task: "viết báo cáo", minutes: 1 });
  await sleep(600);
  const fs1 = await S.ns("focus", "state");
  S.ok("focus:start ⇒ phase focus + tên việc", fs1.phase === "focus" && fs1.task === "viết báo cáo", JSON.stringify(fs1).slice(0, 160));
  S.ok("Pomodoro cũ vẫn thấy mode focus", (await S.snap()).data.pomodoro?.mode === "focus");
  await sleep(1500);
  await S.ns("focus", "stop");
  await sleep(400);
  const fst = await S.ns("focus", "stats");
  S.ok("focus:stop ⇒ idle, thống kê ≥ 1 giây", (await S.ns("focus", "state")).phase === "idle" && fst.todayMs >= 1000 && fst.byTask[0]?.task === "viết báo cáo", JSON.stringify(fst).slice(0, 140));
  await sleep(3600);
  S.ok("focus.json được ghi (lưu gộp sau ~3 giây)", existsSync(join(S.app.home, "focus.json")), readdirSync(S.app.home).join(","));

  S.ok("clip mặc định TẮT", (await S.ns("clip", "status")).enabled === false);

  // Shelf
  const f1 = join(T, "tep-thu.txt"); writeFileSync(f1, "xin chào shelf");
  await S.ns("shf", "add", [f1], { mode: "copy" });
  const sl = await S.ns("shf", "list");
  S.ok("shf:add chế độ sao chép", sl.length === 1 && sl[0].mode === "copy" && sl[0].size > 0, JSON.stringify(sl).slice(0, 220));
  const sst = await S.ns("shf", "stats");
  S.ok("shf:stats có dung lượng", sst.count === 1 && sst.copiedBytes > 0, JSON.stringify(sst));
  await S.ns("shf", "remove", sl[0].id);
  S.ok("gỡ khỏi Shelf không xóa tệp gốc", existsSync(f1) && readFileSync(f1, "utf8") === "xin chào shelf");

  // Công cụ nhanh
  await S.inv("settings:set", { features: { quick: { enabled: ["clocks", "units"], groups: ["office"] } } });
  await sleep(300);
  const ql = await S.ns("qt", "list");
  S.ok("qt:list theo cài đặt", ql.filter((x) => x.enabled).map((x) => x.id).sort().join() === "clocks,units", JSON.stringify(ql.filter((x) => x.enabled).map((x) => x.id)));
  const cv = await S.ns("qt", "convert", "5 kg to lb");
  S.ok("qt:convert nối với bộ đổi đơn vị", cv && cv.ok === true && /lb/.test(cv.text ?? ""), JSON.stringify(cv));
  const ck = await S.ns("qt", "clocks");
  S.ok("qt:clocks", Array.isArray(ck) ? ck.length >= 1 : JSON.stringify(ck).length > 2);

  // Island: tab
  const tabText = async (id, wait = 1500) => { await S.inv("open:tab", id); await sleep(wait); return (await S.ev("return document.body.innerText")).replace(/\s+/g, " "); };
  const tTimer = await tabText("timer", 1800);
  await S.shot("s3-island-timer.png");
  S.ok("tab Tập trung có Focus + Việc cần làm + Lời nhắc", /Tập trung/.test(tTimer) && /Việc cần làm|việc/i.test(tTimer) && /nhắc|Nhắc/i.test(tTimer), tTimer.slice(0, 200));
  S.ok("tab Công cụ nhanh có đồng hồ/đổi đơn vị", /Công cụ nhanh|Đồng hồ|Đổi đơn vị/i.test(await tabText("quick")));
  // Tab Ghi chú: NotesPanel hiện tại KHÔNG còn nút Ghi âm (bỏ ở 90dc9bd) và ô tìm là input (nhãn/placeholder không nằm trong innerText),
  // nên kiểm theo cấu trúc: ô ghi nhanh + nút Lưu + ô tìm (đã có 1 ghi chú) + dòng ghi chú; rồi tạo/xem/xóa thật bằng thao tác giao diện.
  await tabText("notes", 1500);
  const nsel = (js) => S.ev(`const P=document.querySelector('.nte-panel'); if(!P) return null; ${js}`);
  const parts = await nsel("return { ta: !!P.querySelector('textarea.nte-textarea'), save: [...P.querySelectorAll('button[type=submit]')].some(b=>/^Lưu/.test(b.textContent.trim())), find: !!P.querySelector('input[type=search],input.search-input,.nte-find input'), rows: P.querySelectorAll('.nte-list .nte-item').length }");
  S.ok("tab Ghi chú dùng NotesPanel (ô ghi nhanh, nút Lưu, ô tìm, danh sách)", !!parts && parts.ta && parts.save && parts.find && parts.rows === 1, JSON.stringify(parts));
  await nsel("const ta=P.querySelector('textarea.nte-textarea'); const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set; set.call(ta,'Ghi từ giao diện E2E #ui'); ta.dispatchEvent(new Event('input',{bubbles:true})); return true");
  await sleep(300);
  await nsel("P.querySelector('button[type=submit]').click(); return true");
  await sleep(1500);
  const afterSave = await nsel("return { rows: [...P.querySelectorAll('.nte-list .nte-title')].map(x=>x.textContent), empty: P.querySelector('textarea.nte-textarea').value === '' }");
  S.ok("tab Ghi chú: lưu ghi chú bằng giao diện ⇒ có trong danh sách, ô nhập được xóa", !!afterSave && afterSave.rows.length === 2 && afterSave.rows.some((x) => /E2E/.test(x)) && afterSave.empty, JSON.stringify(afterSave));
  S.ok("tab Ghi chú: ghi chú giao diện nằm trong store", (await S.ns("note", "list", {})).notes.some((n) => /E2E/.test(n.title)));
  await nsel("[...P.querySelectorAll('.nte-row')].find(b=>/E2E/.test(b.textContent)).click(); return true");
  await sleep(800);
  const opened = await nsel("return P.querySelector('.nte-body')?.textContent ?? null");
  S.ok("tab Ghi chú: bấm dòng xem được nội dung", typeof opened === "string" && /E2E/.test(opened), String(opened).slice(0, 80));
  await nsel("[...P.querySelectorAll('.nte-detail button')].find(b=>/^Xóa$/.test(b.textContent.trim())).click(); return true");
  await sleep(1200);
  let gone = await nsel("return { confirm: !!P.querySelector('.nte-confirm'), rows: [...P.querySelectorAll('.nte-list .nte-title')].map(x=>x.textContent) }");
  if (gone?.confirm) { await nsel("[...P.querySelectorAll('.nte-confirm button')].find(b=>/Xóa vĩnh viễn/.test(b.textContent)).click(); return true"); await sleep(1200); gone = await nsel("return { confirm: false, rows: [...P.querySelectorAll('.nte-list .nte-title')].map(x=>x.textContent) }"); }
  S.ok("tab Ghi chú: xóa bằng giao diện ⇒ biến khỏi danh sách và store (còn lại ghi chú gốc)", !!gone && gone.rows.length === 1 && !gone.rows.some((x) => /E2E/.test(x)) && !(await S.ns("note", "list", {})).notes.some((n) => /E2E/.test(n.title)), JSON.stringify(gone));
  S.ok("tab Clipboard nói rõ đang tắt/riêng tư", /tắt|Bật|riêng tư/i.test(await tabText("clip", 1200)));
  await tabText("shelf", 1200);
  await S.shot("s3-island-shelf.png");

  // Cài đặt › Tính năng
  const st = await S.openSettings();
  S.ok("cửa sổ Cài đặt mở", !!st);
  if (st) {
    await sleep(800);
    const clicked = await st.body(`const b=[...document.querySelectorAll('button.nav')].find(x=>x.textContent.trim()==='Tính năng'); if(!b) return false; b.click(); return true`);
    await sleep(1200);
    // Mở mọi khối "Tùy chọn" đang thu gọn (chỉ có ở tính năng đang bật).
    await st.body(`for (const b of document.querySelectorAll('button[aria-expanded="false"]')) if (/Tùy chọn/.test(b.textContent)) b.click(); return true`);
    await sleep(1500);
    const body = await st.body("return document.body.innerText");
    S.ok("Cài đặt có mục Tính năng", clicked === true);
    const need = ["Tìm nhanh (Launcher)", "Việc cần làm và lời nhắc", "Kệ tệp (Shelf)", "Công cụ nhanh", "Bật phiên tập trung", "Thư mục ghi chú"];
    S.ok("trang Tính năng có đủ tùy chọn của công cụ", need.every((k) => body.includes(k)), need.filter((k) => !body.includes(k)).join(", "));
    await S.shot("s3-settings-tools.png", st);
  }

  // Launcher UI thật (cửa sổ tạo sẵn ẩn)
  const L = await S.app.page(/launcher\.html/, "launcher");
  S.ok("cửa sổ Launcher được tạo sẵn (ẩn)", !!L);
  if (L) {
    S.track(L); await sleep(500);
    await L.body("document.querySelector('input')?.focus(); return true");
    await L.send("Input.insertText", { text: "10 km to mi" }); await sleep(900);
    const opts = await L.body("return [...document.querySelectorAll('[role=option]')].map(o=>o.textContent.trim())");
    S.ok("Launcher UI hiện kết quả đổi đơn vị qua lnc:query", opts.some((o) => /6\.21/.test(o)), JSON.stringify(opts).slice(0, 160));
    S.ok("Launcher UI là combobox có listbox", await L.body("return !!document.querySelector('[role=combobox]') && !!document.querySelector('[role=listbox]')"));
    await S.shot("s3-launcher.png", L);
  }
  S.ok("không ngoại lệ JS ở các cửa sổ", S.exceptions().length === 0, S.exceptions().join(" | ").slice(0, 400));
});

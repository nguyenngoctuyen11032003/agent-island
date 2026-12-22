// Chụp khung bung khi CÓ dữ liệu (lịch, hộp thư, clipboard, ghi chú, việc…) trong app cô lập, để soi độ dày/đẹp của từng tab.
//   npm run build && node scripts/visual/rich-shots.mjs <thư mục ra> [--lang vi]
// Lịch, hộp thư, clipboard: thay hàm trả lời IPC ở tiến trình chính bằng dữ liệu giả (qua --inspect), không đụng dữ liệu thật.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Cdp, freePort, httpGet, launchApp, pageClient, postJson, sleep, waitFor } from "./lib.mjs";
const OUT = resolve(process.argv[2] ?? "rich-out"); mkdirSync(OUT, { recursive: true });
const li = process.argv.indexOf("--lang"), LANG = li > 0 ? process.argv[li + 1] : "vi";
const inspect = await freePort();
const app = await launchApp({ language: LANG, config: { motion: "reduced", staleSec: 3600 }, extraArgs: [`--inspect=${inspect}`] });
try {
  const main = await Cdp.connect(JSON.parse(await httpGet(inspect, "/json/list"))[0].webSocketDebuggerUrl);
  const c = await pageClient(app, /index\.html/);
  await waitFor(c, "!!document.querySelector('.island')", 20000, "island");
  await main.send("Runtime.evaluate", { includeCommandLineAPI: true, expression: `(() => {
    const { ipcMain } = require("electron"); const N = Date.now(), M = 60000;
    const put = (ch, f) => { ipcMain.removeHandler(ch); ipcMain.handle(ch, f); };
    const it = (id, title, from, len, x = {}) => ({ key: "c|" + id + "|1", calId: "c", uid: id, start: N + from * M, end: N + (from + len) * M, allDay: false, title, location: "", color: "#4285f4", busy: true, ...x });
    const items = [it("a", "Họp nhóm sản phẩm", 12, 45, { join: { url: "https://meet.example/a", provider: "meet" } }), it("b", "Phỏng vấn ứng viên Frontend", 90, 60, { color: "#0f9d58", location: "Phòng 3A" }), it("d", "Xem lại thiết kế island", 110, 30, { color: "#f4b400" }), it("e", "Báo cáo tuần", 1500, 60)];
    const conf = [{ a: items[1].key, b: items[2].key, overlapStart: items[2].start, overlapEnd: items[2].end }];
    put("calendar:state", () => ({ calendars: [{ id: "c", name: "Công việc", color: "#4285f4", enabled: true, stale: false, count: 4 }], items, reminders: [], inMeeting: false, loading: false, encryption: true, running: true, now: N, conflicts: conf, missed: [], tzChange: null, accounts: [] }));
    put("calendar:today", () => [...items.slice(0, 3).map((i, k) => ({ type: "event", key: i.key, at: i.start, end: i.end, title: i.title, allDay: false, color: i.color, join: !!i.join, conflict: k > 0, tentative: false, response: "accepted" })), { type: "task", id: "t1", accountId: "g", at: null, title: "Gửi báo giá cho khách", done: false, list: "Việc của tôi" }]);
    const v = (id, label, who, title, preview, ago, pr, x = {}) => ({ id: id.repeat(32).slice(0, 32), kind: "message", logicalSource: label.toLowerCase(), sourceLabel: label, conversationId: who, conversationTitle: who, senderName: who, vip: false, title, preview, sensitive: false, receivedAt: N - ago * M, priority: pr, state: "unread", silenced: false, reliability: "high", actions: ["open", "mark-read", "snooze"], ...x });
    const list = [v("a", "Zalo", "Minh Anh", "Minh Anh", "Chiều nay họp lúc mấy giờ vậy bạn?", 2, 3), v("b", "Gmail", "Phòng nhân sự", "Lịch nghỉ Tết 2027", "Gửi toàn thể nhân viên lịch nghỉ Tết chính thức…", 18, 2, { kind: "email" }), v("c", "Teams", "Nhóm Thiết kế", "Nhóm Thiết kế", "Đã cập nhật bản vẽ mới, mọi người xem giúp nhé", 45, 2), v("d", "GitHub", "agent-island", "Build hoàn tất", "main đã build xong, 0 lỗi", 130, 1, { kind: "system", state: "read" })];
    put("inbox:list", (_e, q) => ({ items: list, counts: { total: 4, unread: 3, urgentUnread: 1, silenced: 0, held: 0 }, query: q }));
    const clips = [["Mã đơn hàng: DH-20261222-0093", 1, true], ["https://github.com/example/agent-island", 6, false], ["npm run build && node scripts/visual/frames.mjs --cycles 8", 14, false], ["Kính gửi anh Nam, em gửi lại bản báo giá đã cập nhật theo trao đổi sáng nay.", 40, false]].map(([text, ago, pinned], i) => ({ id: i + 1, text, ts: N - ago * M, pinned, kind: "text" }));
    put("clip:list", () => clips); put("clip:status", () => ({ enabled: true, count: 4, pinned: 1, persisted: false, encrypted: false }));
  })()` });
  const set = (p) => c.eval(`window.island.invoke("settings:set", ${JSON.stringify(p)}).then(() => 1)`);
  await set({ hiddenTabs: [], modules: { controls: true, calendar: true, notifications: true, inbox: true, study: true, media: true, clipboard: true, notes: true, system: true }, features: { clip: { enabled: true }, quick: { enabled: ["units", "clocks", "color", "shot"] } } });
  await c.eval(`(async () => { const w = window.island; for (const s of ["Gửi báo cáo tuần 17h", "Mua sữa ngày mai", "Đọc lại hợp đồng thứ hai"]) await w.task.invoke("add", s).catch(() => 0);
    for (const s of ["Ý tưởng: island tự thu khi đang trình chiếu #ý-tưởng", "Số phòng họp mới là 3A", "Danh sách việc cần hỏi khách"]) await w.note.invoke("save", { text: s }).catch(() => 0); return 1; })()`);
  const shot = async (name) => { const r = JSON.parse(await c.eval("(() => { const r = document.querySelector('.island').getBoundingClientRect(); return JSON.stringify({ x: r.x, y: r.y, width: r.width, height: r.height, scale: 1.5 }); })()")); const { data } = await c.send("Page.captureScreenshot", { format: "png", clip: r }); writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, "base64")); };
  const openUp = async () => { await c.eval("document.querySelector('.island button, .island .notice').click(); setTimeout(() => document.querySelector('.dock [data-dock-id=pin]')?.click(), 60)"); await waitFor(c, "!!document.querySelector('.dock')", 8000, "khung bung"); await sleep(1000); };
  await openUp(); await shot("empty");
  const T = Date.now(), ev = (id, cwd, p, ago) => postJson(app.port, app.token, "/event", { v: 1, ts: T - ago, env: { entrypoint: "cli" }, payload: { session_id: id, cwd: "C:\\work\\" + cwd, ...p } });
  for (const [id, cwd, t] of [["s1", "web-app", "Sửa lỗi đăng nhập"], ["s2", "api-server", "Thêm API thanh toán"], ["s3", "docs-site", "Viết hướng dẫn cài đặt"]]) { await ev(id, cwd, { hook_event_name: "SessionStart", source: "startup" }, 300000); await ev(id, cwd, { hook_event_name: "UserPromptSubmit", prompt: t }, 200000); }
  await ev("s3", "docs-site", { hook_event_name: "Stop" }, 5000);
  await sleep(1500);
  await shot("pill");
  await shot("home");
  for (const id of ["agents", "timer", "notes", "clip", "system", "today", "calendar", "study", "inbox", "controls", "quick", "assistant"]) {
    await c.eval(`window.island.invoke("open:tab", "${id}").then(() => 1, () => 0)`); await sleep(900); await shot(id);
  }
  // Đang chạy phiên tập trung: thẻ trên trang chủ, trang Tập trung, viên thuốc.
  await c.eval('window.island.invoke("pomodoro:begin", "focus", 25, "Viết báo cáo").then(() => 1)'); await c.eval(`window.island.invoke("open:tab", "timer").then(() => 1, () => 0)`); await sleep(1200); await shot("timer-run");
  await c.eval('window.island.invoke("open:tab", "home").then(() => 1, () => 0)'); await sleep(900); await shot("home-run");
  console.log("xong", OUT);
} finally { await app.close(); }
process.exit(0);

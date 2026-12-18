// BỘ TÁC VỤ THỬ điều khiển máy (gói I-cu): các ứng dụng GIẢ (scripts/cu/target/tasks.html) + hai chính sách TỪ KỊCH BẢN chạy qua người gác THẬT
// (HTTP + token, cùng đường với MCP) để đo — lặp lại được, không tốn model — số lời gọi công cụ (≈ số lượt model), số ảnh, token ước lượng, thời gian công cụ
// và tỉ lệ hoàn thành (trạng thái trang, không phải lời tự khai).
//   before = cách làm của lời nhắc cũ: chụp ảnh trước, rồi MỖI thao tác là một lời gọi riêng (mỗi lời gọi trả ảnh mới); toạ độ lấy từ "oracle" (như một model nhìn ảnh hoàn hảo).
//   after  = cách làm của lời nhắc mới: ui_elements (chữ, không ảnh) lấy toạ độ theo TÊN rồi gộp các thao tác chắc chắn vào `batch`, chỉ ảnh cuối.
// ⚠️ Số đo này là của ĐƯỜNG CÔNG CỤ với chính sách giả; độ thông minh thật của model chỉ kiểm bằng vài lượt `claude` thật (ghi riêng trong NOTES/i-cu.md).
// Chạy: `npm run build` rồi `node scripts/cu/tasks.mjs [--policy before|after|both] [--only a,b] [--reps n] [--json <tệp>]`.
// An toàn: giống verify.mjs (app dữ liệu tạm, cửa sổ đích riêng, không đụng ứng dụng/dữ liệu thật).
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { httpCall } from "../e2e/lib/cdp.mjs";
import { freePort, launchApp } from "../e2e/lib/app.mjs";
import { connectMain, launchTarget, sleep } from "./lib/harness.mjs";

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const POLICY = arg("policy", "both");
const ONLY = arg("only", "") ? new Set(arg("only", "").split(",")) : null;
const REPS = Math.max(1, Number(arg("reps", "1")) || 1);
const JSON_OUT = arg("json", "") ? resolve(arg("json", "")) : join(tmpdir(), "ai-cu-tasks-result.json");
mkdirSync(resolve(JSON_OUT, ".."), { recursive: true });

// ------------------------------------------------------------------------------------------------------ ngữ cảnh gọi công cụ + đo
function makeCtx(C, st, target, resume, restart) {
  const m = { calls: 0, images: 0, imgTokens: 0, textTokens: 0, toolMs: 0, errors: [], log: [], resumes: 0 };
  const sc = () => st.imgW / st.dipW; // px ảnh / DIP
  const call = async (tool, args) => {
    let t0 = Date.now();
    const post = () => httpCall({ port: C.port, path: "/v1/action", method: "POST", headers: { authorization: `Bearer ${C.token}` }, body: { tool, args }, timeoutMs: 40000 });
    let r;
    try { r = await post(); } catch { await restart(); t0 = Date.now(); r = await post(); } // phiên bị dừng (vd. người dùng bấm Dừng/hết hạn): bắt đầu phiên mới như người dùng rồi gọi lại
    // Máy này đang có NGƯỜI dùng: người gác (đúng thiết kế) tạm dừng khi người thật chạm chuột/phím. Harness đợi họ rảnh tay, bấm "Tiếp tục" như người dùng rồi gọi lại (không tính vào số đo).
    for (let k = 0; k < 4 && r.json?.code === "paused"; k++) { m.resumes++; await resume(); t0 = Date.now(); r = await post(); }
    const ms = Date.now() - t0;
    m.calls++; m.toolMs += ms;
    const j = r.json ?? {};
    const text = j.ok ? j.text ?? "" : `[${j.code}] ${j.message ?? ""}`;
    m.textTokens += Math.ceil(text.length / 3.5);
    if (j.image) { m.images++; m.imgTokens += Math.ceil((j.image.width * j.image.height) / 750); }
    if (!j.ok) m.errors.push(`${tool}${args?.action ? "." + args.action : ""}: ${text.slice(0, 120)}`);
    m.log.push(`${tool}${args?.action ? "." + args.action : ""} ${ms}ms ${j.ok ? "ok" : "ERR"}${j.image ? " +img" : ""}`);
    return { ok: !!j.ok, text, image: j.image ?? null, ms, code: j.code };
  };
  const computer = (a) => call("computer", a);
  // oracle: tâm phần tử (id) theo toạ độ ảnh
  const c = async (id) => {
    const s = await target.eval("window.__task()");
    const r = s.rects[id]; if (!r) throw new Error(`oracle: không có phần tử ${id}`);
    return [Math.round((s.win.sx + r.x + r.w / 2) * sc()), Math.round((s.win.sy + r.y + r.h / 2) * sc())];
  };
  return { m, call, computer, c, sc };
}

/** Phân tích đầu ra của ui_elements: `#n role "tên" @(cx,cy) WxH [cờ…]` → mảng phần tử (toạ độ ảnh). */
export function parseElements(text) {
  const out = [];
  for (const line of String(text).split("\n")) {
    const mm = /^#(\d+) (\S+) "((?:[^"\\]|\\.)*)" @\((\d+),(\d+)\) (\d+)x(\d+)(.*)$/.exec(line);
    if (mm) out.push({ n: +mm[1], role: mm[2], name: mm[3].replace(/\\"/g, '"'), x: +mm[4], y: +mm[5], w: +mm[6], h: +mm[7], flags: mm[8] });
  }
  return out;
}
const byName = (els, name, role) => {
  const q = name.toLowerCase();
  return els.find((e) => e.name.toLowerCase() === q && (!role || e.role === role)) ?? els.find((e) => e.name.toLowerCase().startsWith(q + ",") || e.name.toLowerCase().startsWith(q + " "));
};
const lc = (e) => ({ action: "left_click", coordinate: [e.x, e.y] });

// ------------------------------------------------------------------------------------------------------ các tác vụ
const TASKS = [
  {
    id: "notepad", goal: "Mở Notepad, gõ «Xin chào thế giới» và lưu thành ghi-chu.txt",
    async before({ computer, c }) {
      await computer({ action: "screenshot" });
      await computer({ action: "left_click", coordinate: await c("np-ta") });
      await computer({ action: "type", text: "Xin chào thế giới" });
      await computer({ action: "key", text: "ctrl+s" });
      await computer({ action: "type", text: "ghi-chu.txt" });
      await computer({ action: "key", text: "Return" });
    },
    async after({ call, computer }) {
      const els = parseElements((await call("ui_elements", {})).text);
      const ta = byName(els, "Nội dung"); if (!ta) return;
      await call("batch", { actions: [lc(ta), { action: "type", text: "Xin chào thế giới" }, { action: "key", text: "ctrl+s" }] });
      await call("batch", { actions: [{ action: "type", text: "ghi-chu.txt" }, { action: "key", text: "Return" }] });
    },
  },
  {
    id: "paint", goal: "Mở Paint, chọn màu đỏ, vẽ một đường chéo từ góc trên-trái đến góc dưới-phải của khung vẽ",
    async before({ computer, c, sc }) {
      await computer({ action: "screenshot" });
      await computer({ action: "left_click", coordinate: await c("pt-red") });
      const [cx, cy] = await c("pt-cv");
      await computer({ action: "left_click_drag", start_coordinate: [cx - 200, cy - 100], coordinate: [cx + 200, cy + 100] });
    },
    async after({ call }) {
      const els = parseElements((await call("ui_elements", {})).text);
      const red = byName(els, "Đỏ"), cv = byName(els, "Khung vẽ"); if (!red || !cv) return;
      await call("batch", { actions: [lc(red), { action: "left_click_drag", start_coordinate: [cv.x - Math.round(cv.w * 0.3), cv.y - Math.round(cv.h * 0.3)], coordinate: [cv.x + Math.round(cv.w * 0.3), cv.y + Math.round(cv.h * 0.3)] }] });
    },
  },
  {
    id: "calc", goal: "Mở Máy tính và tính 12 × 7",
    async before({ computer, c }) {
      await computer({ action: "screenshot" });
      for (const id of ["cl-1", "cl-2", "cl-*", "cl-7", "cl-="]) await computer({ action: "left_click", coordinate: await c(id) });
    },
    async after({ call, computer }) {
      await call("ui_elements", { query: "Màn hình" }); // xác nhận đúng cửa sổ + chỗ hiện kết quả (chữ)
      await computer({ action: "type", text: "12*7=" });
    },
  },
  {
    id: "settings", goal: "Trong Cài đặt: bật Chế độ tối và tắt Thông báo",
    async before({ computer, c }) {
      await computer({ action: "screenshot" });
      await computer({ action: "left_click", coordinate: await c("st-dark") });
      await computer({ action: "left_click", coordinate: await c("st-notif") });
    },
    async after({ call }) {
      const els = parseElements((await call("ui_elements", {})).text);
      const a = byName(els, "Chế độ tối"), b = byName(els, "Thông báo"); if (!a || !b) return;
      await call("batch", { actions: [lc(a), lc(b)] });
    },
  },
  {
    id: "browser", goal: "Trong trình duyệt: tìm «thời tiết Hà Nội»",
    async before({ computer, c }) {
      await computer({ action: "screenshot" });
      await computer({ action: "left_click", coordinate: await c("br-q") });
      await computer({ action: "type", text: "thời tiết Hà Nội" });
      await computer({ action: "key", text: "Return" });
    },
    async after({ call }) {
      const els = parseElements((await call("ui_elements", {})).text);
      const q = byName(els, "Ô tìm kiếm"); if (!q) return;
      await call("batch", { actions: [lc(q), { action: "type", text: "thời tiết Hà Nội" }, { action: "key", text: "Return" }] });
    },
  },
  {
    id: "dnd", goal: "Kéo tệp bao-cao.docx vào thư mục «Lưu trữ»",
    async before({ computer, c }) {
      await computer({ action: "screenshot" });
      await computer({ action: "left_click_drag", start_coordinate: await c("dn-f1"), coordinate: await c("dn-d1") });
    },
    async after({ call, computer }) {
      const els = parseElements((await call("ui_elements", {})).text);
      const f = byName(els, "bao-cao.docx"), d = byName(els, "Lưu trữ"); if (!f || !d) return;
      await computer({ action: "left_click_drag", start_coordinate: [f.x, f.y], coordinate: [d.x, d.y] });
    },
  },
  {
    id: "rename", goal: "Trong Explorer: đổi tên tai-lieu.txt thành bao-cao.txt",
    async before({ computer, c }) {
      await computer({ action: "screenshot" });
      await computer({ action: "right_click", coordinate: await c("rn-f") });
      await computer({ action: "left_click", coordinate: await c("rn-ren") });
      await computer({ action: "key", text: "ctrl+a" });
      await computer({ action: "type", text: "bao-cao.txt" });
      await computer({ action: "key", text: "Return" });
    },
    async after({ call }) {
      const els = parseElements((await call("ui_elements", {})).text);
      const f = byName(els, "tai-lieu.txt"); if (!f) return;
      await call("batch", { actions: [lc(f), { action: "key", text: "F2" }, { action: "key", text: "ctrl+a" }, { action: "type", text: "bao-cao.txt" }, { action: "key", text: "Return" }] });
    },
  },
  {
    id: "chess", goal: "Cờ vua (cầm Trắng): đi tốt e2→e4, rồi mã g1→f3",
    async before({ computer, c }) {
      await computer({ action: "screenshot" });
      for (const sq of ["e2", "e4", "g1", "f3"]) await computer({ action: "left_click", coordinate: await c("sq-" + sq) });
    },
    async after({ call }) {
      const els = parseElements((await call("ui_elements", { max: 120 })).text);
      const s = (q) => byName(els, q); if (!s("e2") || !s("e4") || !s("g1") || !s("f3")) return;
      await call("batch", { actions: [lc(s("e2")), lc(s("e4"))] });   // đối phương đáp trả → kiểm ảnh rồi mới đi tiếp
      await call("batch", { actions: [lc(s("g1")), lc(s("f3"))] });
    },
  },
];

// ------------------------------------------------------------------------------------------------------ chạy
const T0 = Date.now();
const rows = [];
let app = null, mainc = null, island = null;
try {
  const inspectPort = await freePort();
  app = await launchApp({ config: { features: { cu: { enabled: true, level: "ask-high", maxMinutes: 10, hotkey: "Ctrl+Alt+Shift+S", maxActionsPerMin: 120 } } }, extraArgs: [`--inspect=${inspectPort}`], log: () => {} });
  mainc = await connectMain(inspectPort);
  island = await app.waitPage(/index\.html/, 20000, "island");
  const ipc = (name, o) => island.eval(`window.island.cu.invoke(${JSON.stringify(name)}, ${JSON.stringify(o ?? null)})`);
  const idleSec = () => mainc.ev(`return R("electron").powerMonitor.getSystemIdleTime();`);
  const waitIdle = async (minSec = 1, maxMs = 120000) => { const t = Date.now(); while (Date.now() - t < maxMs) { if ((await idleSec()) >= minSec) return true; await sleep(250); } return false; };
  const resume = async () => {
    await waitIdle(1);
    for (let i = 0; i < 40; i++) {
      const s = await ipc("status");
      if (s?.session?.state === "stopped") throw new Error("phiên đã dừng: " + s.session.stopReason);
      if (s?.prompt?.kind === "resume") { await sleep(900); await ipc("approve", { id: s.prompt.id, decision: "allow" }); return; }
      if (s?.session?.state === "running" || s?.session?.state === "armed") return;
      await sleep(150);
    }
  };
  const C = { port: 0, token: "" };
  const restart = async () => {
    const s0 = await ipc("status");
    if (!["running", "armed", "paused"].includes(s0?.session?.state)) {
      const s1 = await ipc("session-start", { level: "ask-high", minutes: 10 });
      if (!s1?.ok) throw new Error("không bắt đầu được phiên: " + JSON.stringify(s1));
    }
    const c = await mainc.ev(`const c = R("./cu").cuService()?.connection(); return c ? { port: c.port, token: c.token } : null;`);
    if (!c) throw new Error("không có kết nối của phiên");
    Object.assign(C, c);
  };
  await restart();
  const health = await httpCall({ port: C.port, path: "/v1/health", method: "GET", headers: { authorization: `Bearer ${C.token}` } });
  const imgW = health.json?.display?.width, imgH = health.json?.display?.height;
  console.log(`ảnh ${imgW}x${imgH}; ${TASKS.length} tác vụ; chính sách ${POLICY}; lặp ${REPS}`);

  for (const t of TASKS) {
    if (ONLY && !ONLY.has(t.id)) continue;
    for (const pol of POLICY === "both" ? ["before", "after"] : [POLICY]) {
      for (let rep = 0; rep < REPS; rep++) {
        await waitIdle(1);
        await restart();
        const target = await launchTarget({ page: "tasks.html", hash: t.id, w: 700, h: 560, ready: "typeof window.__task==='function'" });
        try {
          await sleep(500);
          const s0 = await target.eval("window.__task()");
          const st = { imgW, imgH, dipW: s0.win.sw };
          const ctx = makeCtx(C, st, target, resume, restart);
          const w0 = Date.now();
          let crash = null;
          try { await t[pol](ctx); } catch (e) { crash = String(e?.message ?? e).slice(0, 160); }
          await sleep(300);
          const end = await target.eval("window.__task()");
          const wall = Date.now() - w0;
          const row = { task: t.id, policy: pol, done: !!end.done, resumes: ctx.m.resumes, calls: ctx.m.calls, images: ctx.m.images, imgTokens: ctx.m.imgTokens, textTokens: ctx.m.textTokens, toolMs: ctx.m.toolMs, wallMs: wall, errors: ctx.m.errors, crash, detail: end.detail };
          rows.push(row);
          console.log(`${row.done ? "OK  " : "FAIL"} ${t.id.padEnd(9)} ${pol.padEnd(6)} lời gọi=${row.calls} ảnh=${row.images} tokenẢnh≈${row.imgTokens} tokenChữ≈${row.textTokens} công cụ=${row.toolMs}ms${row.resumes ? ` (tạm dừng do người dùng ${row.resumes} lần)` : ""}${row.errors.length ? " LỖI: " + row.errors.join(" | ") : ""}${crash ? " CRASH " + crash : ""}`);
        } finally { await target.close(); }
      }
    }
  }
} catch (e) {
  console.log("FAIL harness:", e?.stack?.split("\n").slice(0, 4).join(" | "));
  process.exitCode = 2;
} finally {
  try { mainc?.c.close(); } catch { /* */ }
  try { island?.close(); } catch { /* */ }
  try { await app?.close(); } catch { /* */ }
  // Tổng hợp theo chính sách
  const agg = {};
  for (const r of rows) {
    const a = (agg[r.policy] ??= { n: 0, done: 0, calls: 0, images: 0, imgTokens: 0, textTokens: 0, toolMs: 0 });
    a.n++; a.done += r.done ? 1 : 0; a.calls += r.calls; a.images += r.images; a.imgTokens += r.imgTokens; a.textTokens += r.textTokens; a.toolMs += r.toolMs;
  }
  for (const [p, a] of Object.entries(agg)) console.log(`TỔNG ${p}: hoàn thành ${a.done}/${a.n}; lời gọi ${a.calls}; ảnh ${a.images}; token ảnh≈${a.imgTokens}; token chữ≈${a.textTokens}; thời gian công cụ ${a.toolMs} ms`);
  writeFileSync(JSON_OUT, JSON.stringify({ at: new Date().toISOString(), seconds: Math.round((Date.now() - T0) / 1000), rows, agg }, null, 1));
  console.log(`Kết quả: ${JSON_OUT} (${Math.round((Date.now() - T0) / 1000)} s)`);
  if (rows.some((r) => !r.done)) process.exitCode ||= 1;
}

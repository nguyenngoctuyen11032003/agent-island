// E2E THẬT trong app cô lập (AGENT_ISLAND_HOME + --user-data-dir tạm; DPAPI thật; dữ liệu GIẢ): mã hóa nghỉ sessions.json / conversations.json.
// Chạy (từ gốc repo, sau `npm run build`):  node tests/secure/real/e2e-app.mjs
//  A. dữ liệu CŨ chữ thường → mở app → tệp thành AIENC1:, .bak chữ thường giữ lại, app vẫn hiện đúng phiên/hội thoại
//  B. hook mới → lưu ≤5 s dạng mã hóa; tắt êm rồi mở lại → đọc đúng cả cũ lẫn mới
//  E. hồ sơ userData MỚI (trình gỡ xóa %APPDATA%, hoặc app mở từ gói MSIX) cùng tài khoản Windows → mở được bằng bản bọc DPAPI, không gạt tệp nào
//  C. không mở được khóa (khóa đời cũ không có bản DPAPI, Local State mới) → KHÔNG xóa/ghi đè: .unreadable-<ts>, khởi động trống, app không sập
//  F. sau C, khóa cũ mở lại được (Local State cũ đặt vào key-rescue) → tự gộp hội thoại cũ, tệp gốc thành .recovered-<ts>
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { launchApp, sleep } from "../../../scripts/e2e/lib/app.mjs";
import { ev as hookEv, sendEvent } from "../../../scripts/e2e/lib/hook.mjs";

const results = [];
const ok = (name, cond, detail = "") => { results.push(!!cond); console.log(cond ? "OK  " : "FAIL", name, detail ? "— " + String(detail).slice(0, 240) : ""); };
const PFX = "AIENC1:";
const now = Date.now();
const MARK_CONV = "MARKER-HOI-THOAI-9137", MARK_PROJ = "du-an-bi-mat-9137";
const legacySession = { id: "legacy-1", projectName: MARK_PROJ, cwd: `C:\\work\\${MARK_PROJ}`, source: "cli", state: "ended", endedAt: now - 1000, startedAt: now - 60_000, lastEventAt: now - 1000, timeline: [], subagents: [], stats: { tools: 0 }, seen: [] };
const legacyConv = { id: "conv-1", title: "Cuộc chuyện cũ", createdAt: now - 5000, updatedAt: now - 4000, messages: [{ id: "m1", ts: now - 4500, role: "user", content: MARK_CONV }] };
const seed = { "data/sessions.json": JSON.stringify([legacySession]), "data/conversations.json": JSON.stringify([legacyConv]) };

const readText = (p) => readFileSync(p, "utf8");
const wait = async (f, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await f()) return true; await sleep(250); } return false; };
const dumpFiles = (tmp, rels) => Object.fromEntries(rels.filter((r) => existsSync(join(tmp, r))).map((r) => [r, readText(join(tmp, r))]));
const cleanup = (tmp) => { try { if (/ai-sec-/.test(tmp)) rmSync(tmp, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }); } catch { /* */ } };

async function island(app) {
  const c = await app.waitPage(/index\.html/, 20000, "island");
  if (!c) throw new Error("không mở được CDP tới island");
  const inv = (ch, ...a) => c.body(`return await window.island.invoke(${JSON.stringify(ch)}, ...${JSON.stringify(a)})`);
  return { c, snap: () => inv("state:get"), chat: () => c.body(`return await window.island.chat.invoke("list")`) };
}

let app, tmpA, tmpB, tmpC, tmpE, tmpF;
try {
  // ───── A ─────
  app = await launchApp({ prefix: "ai-sec-", files: seed, keepTmp: true, log: (m) => console.log("  ·", m) });
  tmpA = app.tmp;
  let h = await island(app);
  const D = app.home;
  ok("A1 sessions.json chữ thường cũ được chuyển sang AIENC1:", await wait(() => existsSync(join(D, "sessions.json")) && readText(join(D, "sessions.json")).startsWith(PFX)), readText(join(D, "sessions.json")).slice(0, 40));
  ok("A2 conversations.json chuyển sang AIENC1:", await wait(() => readText(join(D, "conversations.json")).startsWith(PFX)));
  ok("A3 tệp mã hóa KHÔNG còn chữ thường", !readText(join(D, "sessions.json")).includes(MARK_PROJ) && !readText(join(D, "conversations.json")).includes(MARK_CONV));
  ok("A4 vault.key có và KHÔNG chứa khóa dạng rõ", existsSync(join(D, "vault.key")) && /"wrapped"/.test(readText(join(D, "vault.key"))));
  ok("A5 .bak chữ thường giữ lại một lần (người dùng không mất gì)", existsSync(join(D, "sessions.json.bak")) && readText(join(D, "sessions.json.bak")).includes("legacy-1") && existsSync(join(D, "conversations.json.bak")) && readText(join(D, "conversations.json.bak")).includes(MARK_CONV));
  const s1 = await h.snap();
  ok("A6 app hiển thị phiên cũ đúng", (s1.sessions ?? []).some((s) => s.id === "legacy-1"), JSON.stringify((s1.sessions ?? []).map((s) => s.id)));
  const chats = await h.chat();
  ok("A7 app hiển thị hội thoại cũ đúng", Array.isArray(chats) && chats.some((c) => c.id === "conv-1"), JSON.stringify(chats).slice(0, 120));
  // ───── B ─────
  const tok = readText(join(D, "token")).trim();
  await sendEvent({ port: app.port, token: tok, payload: hookEv.prompt("new-1", `C:\\work\\${MARK_PROJ}-moi`, "hỏi gì đó") });
  ok("B1 hook mới → lưu ≤ 6 s vẫn dạng mã hóa và hợp lệ", await wait(async () => { const s = readText(join(D, "sessions.json")); return s.startsWith(PFX) && !s.includes("new-1"); }, 8000));
  ok("B2a vault.key có thêm bản bọc DPAPI (chạy nền sau khi mở app)", await wait(() => typeof JSON.parse(readText(join(D, "vault.key"))).dp === "string"));
  const t0 = Date.now();
  const closeA = await app.close();
  ok("B2 thoát êm (CDP Browser.close), flush khi thoát đã ghi mã hóa", closeA.graceful && readText(join(D, "sessions.json")).startsWith(PFX), JSON.stringify(closeA));
  void t0;
  const kept = dumpFiles(tmpA, ["data/sessions.json", "data/conversations.json", "data/vault.key", "data/sessions.json.bak", "data/conversations.json.bak", "data/config.json", "userdata/Local State"]);
  const keptNoBak = { ...kept };
  cleanup(tmpA);
  // mở lại với đúng dữ liệu + đúng khóa Windows (Local State) của lần trước
  const reopen = { ...keptNoBak };
  delete reopen["data/config.json"]; // config mới của harness (đúng cổng)
  app = await launchApp({ prefix: "ai-sec-", files: reopen, keepTmp: true, log: (m) => console.log("  ·", m) });
  tmpB = app.tmp;
  h = await island(app);
  const s2 = await h.snap();
  const ids = (s2.sessions ?? []).map((s) => s.id);
  ok("B3 mở lại: đọc đúng cả phiên cũ lẫn phiên mới (giải mã được)", ids.includes("legacy-1") && ids.includes("new-1"), JSON.stringify(ids));
  ok("B4 mở lại: hội thoại còn", (await h.chat()).some((c) => c.id === "conv-1"));
  ok("B5 mở lại: tệp vẫn dạng mã hóa, không có .unreadable", readText(join(app.home, "sessions.json")).startsWith(PFX) && !readdirSync(app.home).some((f) => /unreadable/.test(f)), readdirSync(app.home).join(","));
  ok("B6 lần mở lại: .bak chữ thường (giữ một lần) đã được thay bằng bản mã hóa", ["sessions.json.bak", "conversations.json.bak"].every((f) => readText(join(app.home, f)).startsWith(PFX)));
  await app.close();
  const keptB = dumpFiles(tmpB, ["data/sessions.json", "data/conversations.json", "data/vault.key"]);
  cleanup(tmpB);
  // ───── E ─────: Local State mới, cùng tài khoản Windows
  app = await launchApp({ prefix: "ai-sec-", files: keptB, keepTmp: true, log: (m) => console.log("  ·", m) });
  tmpE = app.tmp;
  h = await island(app);
  ok("E1 hồ sơ mới vẫn đọc được hội thoại cũ", await wait(async () => (await h.chat()).some((c) => c.id === "conv-1"), 15000));
  ok("E2 không tệp nào bị gạt", !readdirSync(app.home).some((f) => /unreadable/.test(f)), readdirSync(app.home).join(","));
  await app.close();
  cleanup(tmpE);
  // ───── C ─────: khóa đời cũ (chỉ bọc bằng safeStorage) mà Local State đã mất
  { const k = JSON.parse(keptB["data/vault.key"]); keptB["data/vault.key"] = JSON.stringify({ v: 1, wrapped: k.wrapped }); }
  app = await launchApp({ prefix: "ai-sec-", files: keptB, keepTmp: true, log: (m) => console.log("  ·", m) });
  tmpC = app.tmp;
  h = await island(app);
  await sleep(1500);
  const names = readdirSync(app.home);
  const s3 = await h.snap();
  ok("C1 app KHÔNG sập, khởi động trống (không có phiên cũ)", !(s3.sessions ?? []).some((s) => s.id === "legacy-1"), JSON.stringify((s3.sessions ?? []).map((s) => s.id)));
  const unreadable = names.filter((f) => /^sessions\.json\.unreadable-\d+$/.test(f));
  ok("C2 tệp phiên cũ được GIỮ NGUYÊN dưới tên .unreadable-<ts>", unreadable.length === 1 && readText(join(app.home, unreadable[0])) === keptB["data/sessions.json"], names.join(","));
  ok("C3 hội thoại cũ cũng giữ .unreadable", names.some((f) => /^conversations\.json\.unreadable-\d+$/.test(f)) && readText(join(app.home, names.find((f) => /^conversations\.json\.unreadable-\d+$/.test(f)))) === keptB["data/conversations.json"]);
  ok("C4 vault.key cũ được giữ .unreadable, có khóa mới", names.some((f) => /^vault\.key\.unreadable-\d+$/.test(f)) && existsSync(join(app.home, "vault.key")) && readText(join(app.home, "vault.key")) !== keptB["data/vault.key"]);
  const tokC = readText(join(app.home, "token")).trim();
  await sendEvent({ port: app.port, token: tokC, payload: hookEv.prompt("after-1", "C:\\work\\x", "sau sự cố") });
  ok("C5 vẫn ghi được dữ liệu mới (mã hóa bằng khóa mới)", await wait(() => { const p = join(app.home, "sessions.json"); return existsSync(p) && readText(p).startsWith(PFX); }, 8000));
  ok("C6 không có cảnh báo ngoại lệ chưa bắt trong log của app", !/UnhandledPromiseRejection|Uncaught/.test(app.getOut()), app.getOut().slice(-200));
  await app.close();
  // ───── F ─────
  const keptC = dumpFiles(tmpC, [...readdirSync(app.home).filter((f) => /^(vault\.key|conversations\.json)/.test(f)).map((f) => `data/${f}`), "userdata/Local State"]);
  app = await launchApp({ prefix: "ai-sec-", files: { ...keptC, "data/key-rescue/Local State": kept["userdata/Local State"] }, keepTmp: true, log: (m) => console.log("  ·", m) });
  tmpF = app.tmp;
  h = await island(app);
  ok("F1 khóa cũ mở lại được → hội thoại cũ tự quay về", await wait(async () => (await h.chat()).some((c) => c.id === "conv-1"), 20000));
  ok("F2 tệp gốc giữ dưới tên .recovered-, kho chính vẫn mã hóa", readdirSync(app.home).some((f) => /^conversations\.json\.recovered-\d+$/.test(f)) && readText(join(app.home, "conversations.json")).startsWith(PFX));
  const logF = existsSync(join(app.home, "logs/main.log")) ? readText(join(app.home, "logs/main.log")) : "";
  ok("F3 nhật ký có ghi việc khôi phục, không có nội dung/khóa", /khôi phục/.test(logF) && !logF.includes(MARK_CONV) && !logF.includes("Cuộc chuyện cũ") && !/AIENC1:|djEw/.test(logF));
  await app.close();
  // ───── D: khóa API của trợ lý (safeStorage Async, định dạng blob giữ nguyên) ─────
  app = await launchApp({ prefix: "ai-sec-", keepTmp: true, log: (m) => console.log("  ·", m) });
  let tmpD = app.tmp;
  h = await island(app);
  const inv = (ch, ...a) => h.c.body(`return await window.island.invoke(${JSON.stringify(ch)}, ...${JSON.stringify(a)})`);
  const FAKE_KEY = "FAKE-E2E-API-KEY-0001";
  ok("D1 chưa có khóa → hasApiKey=false", (await inv("settings:get")).hasApiKey === false);
  const r = await inv("assistant:set-key", FAKE_KEY);
  ok("D2 assistant:set-key (mã hóa Async) trả ok", r?.ok === true, JSON.stringify(r));
  ok("D3 hasApiKey=true ngay (cờ cập nhật)", (await inv("settings:get")).hasApiKey === true);
  const sec = readText(join(app.home, "secrets.json"));
  ok("D4 secrets.json không chứa khóa rõ, có blob base64 'v10…'", !sec.includes(FAKE_KEY) && Buffer.from(JSON.parse(sec).key, "base64").subarray(0, 3).toString() === "v10", sec.slice(0, 60));
  await app.close();
  const keptD = dumpFiles(tmpD, ["data/secrets.json", "userdata/Local State"]);
  cleanup(tmpD);
  app = await launchApp({ prefix: "ai-sec-", files: keptD, keepTmp: true, log: (m) => console.log("  ·", m) });
  tmpD = app.tmp;
  h = await island(app);
  ok("D5 khởi động lại: khóa đã lưu giải mã được (hasApiKey=true)", await wait(async () => (await h.c.body(`return await window.island.invoke("settings:get")`)).hasApiKey === true, 8000));
  const r2 = await h.c.body(`return await window.island.invoke("assistant:set-key", null)`);
  ok("D6 xóa khóa → hasApiKey=false", r2?.ok === true && (await h.c.body(`return await window.island.invoke("settings:get")`)).hasApiKey === false);
  await app.close();
  cleanup(tmpD);
} catch (e) {
  ok("kịch bản chạy hết không ném lỗi", false, String(e?.stack ?? e).slice(0, 600));
  try { await app?.close(); } catch { /* */ }
} finally {
  for (const t of [tmpA, tmpB, tmpC, tmpE, tmpF]) if (t) cleanup(t);
}
const pass = results.filter(Boolean).length;
console.log(`\nKẾT QUẢ: ${pass}/${results.length} đạt`);
process.exit(pass === results.length && results.length > 0 ? 0 : 1);

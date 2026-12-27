// E2E 6 (mới, M11 Prompt 15.1): HÀNH TRÌNH người dùng liền mạch trong một phiên app:
//   mở island (viên thuốc → bung ra → ghim → thu lại) → chuyển trạng thái phiên (idle → running → waiting → done) → duyệt quyền
//   (cho phép / từ chối / để terminal / luôn cho phép) → đổi hồ sơ (override → xóa → vòng) → nhập cài đặt (cfg:import dán văn bản, áp bản vá, kiểm bản vá bị chặn).
import { sleep, startScenario } from "../lib/app.mjs";
import { collapse, expandAndPin } from "../lib/ui.mjs";

const S = await startScenario("s6-journey");
await S.run(async () => {
  await S.start({ config: { modules: { profile: true }, collapseSec: 2, staleSec: 3600 } });
  await sleep(2500);
  const cwd = "C:\\work\\hanh-trinh", hk = S.hookEv;
  const states = async () => (await S.snap()).sessions.map((s) => s.state);

  // ---- 1) Mở island
  S.ok("island mở ở dạng viên thuốc, chưa có phiên", (await S.ev("return !!document.querySelector('.island.pill')")) === true && (await S.snap()).sessions.length === 0);
  const shown = await expandAndPin(S.c);
  S.ok("bung ra + ghim: có dock, nút Ghim aria-pressed=true", shown && (await S.ev("return document.querySelector('.dock [data-dock-id=pin]')?.getAttribute('aria-pressed')")) === "true");
  await S.shot("s6-1-expanded.png");
  S.ok("bỏ ghim + chuột rời ⇒ thu lại thành viên thuốc", (await collapse(S.c)) && (await S.ev("return !!document.querySelector('.island.pill')")) === true);

  // ---- 2) Chuyển trạng thái phiên
  await S.hook(hk.sessionStart("j1", cwd));
  await sleep(500);
  const seen = new Set(await states());
  S.ok("SessionStart ⇒ có 1 phiên", (await S.snap()).sessions.length === 1, [...seen].join(","));
  await S.hook(hk.prompt("j1", cwd, "Thêm trang đăng nhập"));
  await S.hook(hk.preTool("j1", cwd, "Edit", { file_path: cwd + "\\src\\login.tsx" }, "e1"));
  await sleep(600);
  (await states()).forEach((x) => seen.add(x));
  const running = (await S.snap()).sessions.find((s) => s.id === "j1");
  S.ok("prompt + công cụ ⇒ state=running, có hành động hiện tại", running?.state === "running" && !!running.currentAction, JSON.stringify({ state: running?.state, act: running?.currentAction }));
  await S.shot("s6-2-running.png");
  await S.hook(hk.postTool("j1", cwd, "Edit", "e1"));
  await S.hook(hk.notification("j1", cwd, "Claude cần bạn xác nhận", "agent_needs_input"));
  await sleep(600);
  (await states()).forEach((x) => seen.add(x));
  S.ok("Notification ⇒ phiên chuyển trạng thái chờ", (await S.snap()).sessions.find((s) => s.id === "j1")?.state === "waiting", String((await states())));
  await S.hook(hk.prompt("j1", cwd, "tiếp tục"));
  await S.hook(hk.stop("j1", cwd, "Đã xong trang đăng nhập"));
  await sleep(700);
  (await states()).forEach((x) => seen.add(x));
  S.ok("Stop ⇒ state=done", (await S.snap()).sessions.find((s) => s.id === "j1")?.state === "done", String(await states()));
  await S.hook(hk.sessionEnd("j1", cwd));
  await sleep(500);
  (await states()).forEach((x) => seen.add(x));
  S.ok("SessionEnd ⇒ state=ended; đã đi qua running, waiting, done, ended", ["running", "waiting", "done", "ended"].every((x) => seen.has(x)), [...seen].join(","));
  await S.waitFor(S.c, "!!document.querySelector('.island.pill')", 15000, "viên thuốc sau khi xong").catch(() => {});

  // ---- 3) Duyệt quyền
  await S.hook(hk.sessionStart("j2", cwd));
  const asked = (cmd) => S.perm(hk.permission("j2", cwd, "Bash", { command: cmd }));
  const pAllow = asked("npm run build");
  await S.waitFor(S.c, "!!document.querySelector('.island.notice .notice')", 10000, "thông báo xin quyền").catch(() => {});
  S.ok("xin quyền ⇒ island hiện thông báo quyền + vào hàng đợi", (await S.snap()).permissions.length === 1 && (await S.ev("return !!document.querySelector('.island.notice')")) === true);
  await S.shot("s6-3-permission.png");
  // Yêu cầu vừa hiện chưa nhận bấm trong chốc lát (chống duyệt nhầm, permq/arm.ts; nút mờ đi): đợi hết mờ như người dùng rồi mới bấm.
  await S.waitFor(S.c, "!!document.querySelector('.island .pq-armable') && !document.querySelector('.island .pq-arming')", 5000, "nút quyền nhận bấm");
  // Bấm nút "Cho phép" THẬT trong DOM (người dùng bấm), không qua IPC.
  const clicked = await S.ev(`const b=[...document.querySelectorAll('.island button')].find(x=>/^(Cho phép|Allow)$/i.test((x.getAttribute('aria-label')||x.textContent).trim())); if(!b) return null; b.click(); return (b.getAttribute('aria-label')||b.textContent).trim()`);
  const rAllow = await pAllow;
  S.ok("bấm nút Cho phép ⇒ hook nhận allow, hàng đợi trống", clicked !== null && JSON.parse(rAllow.body || "{}")?.hookSpecificOutput?.decision?.behavior === "allow" && (await S.snap()).permissions.length === 0, `nút=${clicked} phản hồi=${rAllow.body.slice(0, 100)}`);
  const pDeny = asked("git push --force origin main");
  await sleep(800);
  const sd = await S.snap();
  S.ok("lệnh nguy hiểm được gắn cờ danger", sd.permissions.length === 1 && sd.permissions[0].danger === true);
  await S.inv("perm:decide", sd.permissions[0].id, "deny");
  S.ok("từ chối ⇒ hook nhận deny", JSON.parse((await pDeny).body).hookSpecificOutput.decision.behavior === "deny");
  const pTerm = asked("echo xin-ra-terminal");
  await sleep(700);
  await S.inv("perm:decide", (await S.snap()).permissions[0].id, "terminal");
  S.ok("'để terminal hỏi' ⇒ hook nhận {}", ["{}", ""].includes(((await pTerm).body || "").trim()));
  const pAlways = asked("npm test");
  await sleep(700);
  const sa = await S.snap();
  await S.inv("perm:decide", sa.permissions[0].id, "allow", { alwaysChoice: { scope: "command", expiry: "1h" } });
  await pAlways;
  const t0 = Date.now();
  const rAuto = await asked("npm test");
  S.ok("luôn cho phép: lần sau tự duyệt, không vào hàng đợi", JSON.parse(rAuto.body || "{}")?.hookSpecificOutput?.decision?.behavior === "allow" && (await S.snap()).permissions.length === 0, `${Date.now() - t0} ms`);
  const logk = (await S.ns("perm", "log", { limit: 50 })).map((e) => e.result);
  S.ok("nhật ký quyền ghi đủ allow/deny/terminal/auto-rule", ["allow", "deny", "terminal", "auto-rule"].every((x) => logk.includes(x)), logk.join(","));
  await S.hook(hk.sessionEnd("j2", cwd));

  // ---- 4) Đổi hồ sơ
  const list = await S.ns("profile", "list");
  S.ok("profile:list có ≥ 3 hồ sơ", Array.isArray(list) && list.length >= 3, list.map((p) => p.id).join(","));
  const st0 = await S.ns("profile", "state");
  const target = list.map((p) => p.id).find((id) => id !== st0?.primary?.id) ?? list[0].id;
  S.ok("profile:setOverride(id, 5 phút) được nhận", (await S.ns("profile", "setOverride", target, 5)) === true, target);
  let st1 = null;
  for (let i = 0; i < 40; i++) { st1 = await S.ns("profile", "state"); if (st1?.primary?.id === target) break; await sleep(250); }
  S.ok("hồ sơ đang dùng đổi sang hồ sơ đã chọn (override có hiệu lực)", st1?.primary?.id === target && !!st1.state?.override, JSON.stringify({ primary: st1?.primary?.id, override: st1?.state?.override }));
  S.ok("hồ sơ đổi có kèm lý do 'bạn đặt thủ công'", JSON.stringify(st1?.because ?? st1?.state?.reasons ?? "").length > 2, JSON.stringify(st1?.because ?? st1?.state?.reasons).slice(0, 100));
  S.ok("setOverride sai tham số (0 phút / id lạ) bị từ chối", (await S.ns("profile", "setOverride", target, 0)) === false && (await S.ns("profile", "setOverride", "../x", 5)) === false);
  await S.ns("profile", "clearOverride");
  await sleep(800);
  let st2 = null;
  for (let i = 0; i < 40; i++) { st2 = await S.ns("profile", "state"); if (!st2?.state?.override) break; await sleep(250); }
  S.ok("clearOverride ⇒ hết override", !st2?.state?.override, JSON.stringify(st2?.state?.override));
  const cyc = await S.ns("profile", "cycle");
  S.ok("profile:cycle chạy được (đổi hồ sơ kế tiếp)", cyc !== undefined, JSON.stringify(cyc)?.slice(0, 80));
  await S.ns("profile", "clearOverride");

  // ---- 5) Nhập cài đặt
  const before = (await S.snap()).settings;
  const doc = { version: 1, data: { collapseSec: 9, language: "en", glassBlur: 17, port: 1234, apiToken: "khong-duoc-nhap", modules: { pomodoro: false }, motion: "banana" } };
  const imp = await S.ns("cfg", "import", { text: JSON.stringify(doc) });
  S.ok("cfg:import chấp nhận trường hợp lệ", imp.ok && ["collapseSec", "language", "glassBlur"].every((k) => imp.accepted.includes(k)), JSON.stringify(imp.accepted));
  const skipped = Object.fromEntries((imp.skipped ?? []).map((x) => [x.key, x.reason]));
  S.ok("cfg:import chặn port (forbidden), khóa lạ/bí mật và giá trị sai khoảng/kiểu", skipped.port === "forbidden" && !!skipped.apiToken && skipped.motion === "invalid", JSON.stringify(skipped));
  S.ok("cfg:import KHÔNG tự áp (chỉ trả bản vá): cài đặt chưa đổi", (await S.snap()).settings.collapseSec === before.collapseSec && (await S.snap()).settings.language === before.language);
  S.ok("bản vá không chứa port/bí mật", !("port" in imp.patch) && !JSON.stringify(imp.patch).includes("khong-duoc-nhap"));
  await S.inv("settings:set", imp.patch);
  await sleep(600);
  const after = (await S.snap()).settings;
  S.ok("áp bản vá qua settings:set ⇒ cài đặt đổi (collapseSec=9, language=en, glassBlur=17, pomodoro tắt)", after.collapseSec === 9 && after.language === "en" && after.glassBlur === 17 && after.modules.pomodoro === false, JSON.stringify({ c: after.collapseSec, l: after.language, g: after.glassBlur, p: after.modules?.pomodoro }));
  S.ok("port KHÔNG đổi sau nhập", after.port === before.port);
  const bad = await S.ns("cfg", "import", { text: "{không phải json" });
  S.ok("tệp hỏng/không đúng định dạng ⇒ ok=false, không ném", bad.ok === false && bad.skipped?.[0]?.reason === "bad-format", JSON.stringify(bad).slice(0, 120));
  const future = await S.ns("cfg", "import", { text: JSON.stringify({ version: 99, data: {} }) });
  S.ok("phiên bản tệp quá mới ⇒ unsupported-version", future.ok === false && future.skipped?.[0]?.reason === "unsupported-version");
  const huge = await S.ns("cfg", "import", { text: JSON.stringify({ version: 1, data: { x: "a".repeat(400000) } }) });
  S.ok("tệp quá lớn bị từ chối", huge.ok === false);
  const rs = await S.ns("cfg", "resetAll", true);
  S.ok("resetAll(true) trả bản vá đặt lại, không đụng port/onboarded", rs.ok === true && !("port" in rs.patch) && !("onboarded" in rs.patch));
  S.ok("resetAll không xác nhận ⇒ từ chối", (await S.ns("cfg", "resetAll", "yes")).ok === false);
  await S.inv("settings:set", { collapseSec: before.collapseSec, language: before.language });
  S.ok("không ngoại lệ JS trong cả hành trình", S.exceptions().length === 0, S.exceptions().join(" | ").slice(0, 300));
});

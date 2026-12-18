// E2E 5 (từ M10/Electron 45): máy chủ hook từ chối Host/Origin/Sec-Fetch/thiếu token, CSP, IPC chỉ từ trang tin cậy, trung tâm Riêng tư
// (kết nối, kiểm kê dữ liệu, xuất, xóa 2 bước KHÔNG xác nhận), quyền trình duyệt (camera/định vị), window.open.
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { startScenario, sleep } from "../lib/app.mjs";

const S = await startScenario("s5-privacy");
await S.run(async () => {
  await S.start({ extraEnv: { AGENT_ISLAND_SETTINGS: "#privacy" }, files: { "data/marker-secret.txt": "TOPSECRET-E2E" } });
  const { home: HOME, tmp: T } = S.app;
  await sleep(2500);
  const tok = readFileSync(join(HOME, "token"), "utf8").trim();
  const denied = [403, 401];

  // --- Máy chủ hook ---
  const good = await S.hook(S.hookEv.prompt("s1", "D:/p", "hi"));
  S.ok("hook hợp lệ vẫn được nhận", [200, 204].includes(good.status), String(good.status));
  S.ok("thiếu token → 401", (await S.raw({})).status === 401);
  S.ok("Origin ngoài → từ chối", denied.includes((await S.raw({ origin: "https://evil.example", "x-agent-island-token": tok })).status));
  S.ok("Origin rỗng → từ chối", denied.includes((await S.raw({ origin: "", "x-agent-island-token": tok })).status));
  S.ok("Sec-Fetch-Site (trình duyệt) → từ chối", denied.includes((await S.raw({ "sec-fetch-site": "cross-site", "x-agent-island-token": tok })).status));
  S.ok("Host lạ → từ chối", [403, 400, 401].includes((await S.raw({ host: "evil.example", "x-agent-island-token": tok })).status));

  // --- CSP + IPC từ trang tin cậy ---
  const csp = await S.ev(`const m=document.querySelector('meta[http-equiv="Content-Security-Policy"]'); return m ? m.content : ''`);
  const inl = await S.ev(`window.__inl=0; const sc=document.createElement('script'); sc.textContent='window.__inl=1'; document.head.appendChild(sc); await new Promise(r=>setTimeout(r,300)); return window.__inl`);
  S.ok("CSP: script nội tuyến không chạy; không unsafe-* cho script", inl === 0 && !/script-src[^;]*unsafe/.test(csp) && /default-src 'self'/.test(csp), csp.slice(0, 120));
  S.ok("state:get chạy được từ trang app", !!(await S.snap()));

  // --- priv:* ---
  const conns = await S.ns("priv", "connections");
  S.ok("priv:connections trả danh sách kết nối", Array.isArray(conns) && conns.length >= 10, "n=" + conns?.length);
  S.ok("mỗi kết nối chỉ có tên máy chủ (không đường dẫn/token)", conns.every((c) => (c.hosts ?? []).every((h) => !/[\/?#:]/.test(h))), JSON.stringify(conns[0]).slice(0, 160));
  const inv1 = await S.ns("priv", "dataInventory");
  S.ok("priv:dataInventory liệt kê tệp dữ liệu", Array.isArray(inv1) && inv1.some((x) => /config\.json/.test(x.path ?? x.name ?? "")), JSON.stringify(inv1).slice(0, 200));
  const prev = await S.ns("priv", "wipePreview");
  S.ok("priv:wipePreview chỉ xem trước, chưa xóa gì", existsSync(join(HOME, "config.json")) && prev != null);
  let rej = "";
  try { await S.ns("priv", "wipe", {}); } catch (e) { rej = String(e.message); }
  const w2 = rej ? null : await S.ns("priv", "wipe", { confirm: false }).catch((e) => ({ err: String(e) }));
  S.ok("priv:wipe không có confirm:true → bị từ chối, dữ liệu còn", existsSync(join(HOME, "config.json")) && (rej !== "" || w2?.ok === false || w2?.err), (rej || JSON.stringify(w2)).slice(0, 160));
  const exp = join(T, "export");
  mkdirSync(exp, { recursive: true });
  const er = await S.ns("priv", "exportData", { dir: exp });
  const files = existsSync(exp) ? readdirSync(exp, { recursive: true }).map(String) : [];
  S.ok("priv:exportData ghi bản xuất kèm manifest.json", er && files.some((f) => /manifest\.json$/.test(f)), JSON.stringify(er).slice(0, 120) + " | " + files.join(",").slice(0, 120));
  const allText = files.map((f) => { try { return readFileSync(join(exp, f), "utf8"); } catch { return ""; } }).join("\n");
  S.ok("bản xuất KHÔNG chứa token hook", !allText.includes(tok));
  S.ok("bản xuất không có tệp token/khóa", !files.some((f) => /(^|[\\/])token$|\.pem$|secrets?/i.test(f)), files.join(",").slice(0, 160));

  // --- Cài đặt › Riêng tư ---
  await sleep(1500);
  const st = await S.app.waitPage(/settings\.html/, 15000, "settings");
  S.ok("cửa sổ Cài đặt mở ở #privacy", !!st);
  if (st) {
    S.track(st); await sleep(2500);
    S.ok("trang Riêng tư có PrivacyCenter", (await st.body("return !!document.querySelector('.prv-root')")) === true);
    const body = await st.body("return document.body.innerText");
    S.ok("hiện kết nối + xuất + xóa", /kết nối|connect/i.test(body) && /Xuất|Export/.test(body) && /Xóa|Delete/i.test(body), body.replace(/\s+/g, " ").slice(0, 200));
    S.ok("máy chủ GitHub (cập nhật) được liệt kê", /github/i.test(body));
    await S.shot("s5-settings-privacy.png", st);
    const opened = await st.body("const b=[...document.querySelectorAll('button')].find(x=>/Xóa toàn bộ|Delete all/i.test(x.textContent)); if(!b) return false; b.click(); return true");
    await sleep(1200);
    const dlg1 = await st.body("return document.body.innerText");
    const nxt = await st.body("const b=[...document.querySelectorAll('button')].find(x=>/^Tiếp tục$|^Continue$/i.test(x.textContent.trim())); if(!b) return false; b.click(); return true");
    await sleep(800);
    const dlg = await st.body("return document.body.innerText");
    S.ok("hộp thoại xóa 2 bước (xem lại → gõ XÓA); chưa xóa gì", opened === true && /Bước 1 trên 2/.test(dlg1) && nxt === true && /Bước 2 trên 2/.test(dlg) && /XÓA/.test(dlg) && existsSync(join(HOME, "config.json")), JSON.stringify({ opened, nxt }));
    await S.shot("s5-wipe-dialog.png", st);
  }

  // --- Quyền trình duyệt + điều hướng ---
  const perms = await S.ev(`const r={}; try{ await navigator.mediaDevices.getUserMedia({video:true}); r.cam='granted' }catch(e){ r.cam=e.name } try{ r.geo=await new Promise(x=>navigator.geolocation.getCurrentPosition(()=>x('granted'),e=>x('denied'+e.code))) }catch(e){ r.geo=e.name } return r`);
  S.ok("camera/định vị bị từ chối", perms.cam !== "granted" && !/granted/.test(perms.geo), JSON.stringify(perms));
  S.ok("window.open bị chặn", (await S.ev("const w = window.open('https://example.com'); return w === null")) === true);
  S.ok("không ngoại lệ JS ở các cửa sổ", S.exceptions().length === 0, S.exceptions().join(" | ").slice(0, 400));

  // --- IPC chỉ nhận từ trang tin cậy: đẩy cửa sổ sang trang lạ rồi gọi IPC ---
  await S.c.send("Page.navigate", { url: "data:text/html,<title>x</title>" });
  await sleep(1500);
  const bad = await S.c.eval(`(async()=>{ try { const r = await window.island.invoke('state:get'); return r ? 'ALLOWED' : 'empty' } catch(e){ return 'rejected:'+String(e.message).slice(0,60) } })()`).catch((e) => "evalfail:" + String(e.message).slice(0, 60));
  S.ok("trang lạ (data:) gọi IPC bị từ chối ở main", !/ALLOWED/.test(bad), bad);
});

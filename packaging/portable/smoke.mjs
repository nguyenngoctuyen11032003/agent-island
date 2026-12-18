// Kiểm khói bản portable/win-unpacked trong môi trường CÔ LẬP (Gói 12). Không chạy bộ cài, không đụng dữ liệu thật:
// dùng scripts/e2e/lib (AGENT_ISLAND_HOME, --user-data-dir, APPDATA, USERPROFILE, CLAUDE_CONFIG_DIR, CODEX_HOME đều là thư mục tạm).
//
//   node packaging/portable/smoke.mjs --zip <Agent-Island-Portable-x.y.z-win-x64.zip>     giải nén vào thư mục tạm rồi chạy
//   node packaging/portable/smoke.mjs --dir <win-unpacked>                               chạy thẳng thư mục đã dựng (chỉ đọc)
//   thêm  --without dxcompiler.dll,vk_swiftshader.dll  để THỬ bỏ tệp khỏi BẢN SAO (thí nghiệm dung lượng; không sửa bản gốc)
//
// Đạt khi: có README-portable.txt (chỉ với --zip), cửa sổ island lên, token được tạo, hook.js có mặt cạnh exe, thoát êm bằng
// CDP Browser.close. Thoát 0 = đạt, 1 = hỏng, 2 = lỗi hạ tầng.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { launchApp } from "../../scripts/e2e/lib/app.mjs";
import { waitFor } from "../../scripts/e2e/lib/cdp.mjs";

function parse(argv) {
  const o = { zip: null, dir: null, without: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--zip") o.zip = argv[++i];
    else if (argv[i] === "--dir") o.dir = argv[++i];
    else if (argv[i] === "--without") o.without = String(argv[++i]).split(",").map((s) => s.trim()).filter(Boolean);
    else throw new Error(`Tham số lạ: ${argv[i]}`);
  }
  if (!!o.zip === !!o.dir) throw new Error("Cần đúng một trong --zip hoặc --dir.");
  return o;
}

const checks = [];
const ok = (name, cond, detail = "") => { checks.push({ name, ok: !!cond }); console.log(cond ? "OK  " : "FAIL", name, detail ? `— ${detail}` : ""); return !!cond; };

const o = parse(process.argv.slice(2));
const work = mkdtempSync(join(tmpdir(), "ai-portable-"));
let app = null, code = 0;
try {
  let root;
  if (o.zip) {
    const zip = resolve(o.zip);
    if (!existsSync(zip)) throw new Error(`Không thấy ${zip}`);
    root = join(work, "unzipped");
    mkdirSync(root, { recursive: true });
    const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar"; // bsdtar của Windows (tar của Git Bash hiểu "C:" là máy từ xa)
    const r = spawnSync(tar, ["-xf", zip, "-C", root], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`Giải nén lỗi: ${r.stderr}`);
    ok("zip giải nén được bằng tar của Windows", true, `${readdirSync(root).length} mục ở gốc`);
    ok("có README-portable.txt cạnh .exe", existsSync(join(root, "README-portable.txt")));
  } else {
    if (o.without.length) { root = join(work, "copy"); cpSync(resolve(o.dir), root, { recursive: true }); }
    else root = resolve(o.dir);
  }
  for (const f of o.without) { rmSync(join(root, f), { force: true }); console.log(`INFO đã bỏ ${f} khỏi bản sao`); }
  const exe = join(root, "Agent Island.exe");
  ok("có Agent Island.exe", existsSync(exe));
  ok("có resources/hook/hook.js (hook agent trỏ vào đây)", existsSync(join(root, "resources", "hook", "hook.js")));
  ok("có app.asar", existsSync(join(root, "resources", "app.asar")));
  const locales = existsSync(join(root, "locales")) ? readdirSync(join(root, "locales")).sort().join(",") : "";
  ok("locale chỉ en-US + vi", locales === "en-US.pak,vi.pak", locales);

  app = await launchApp({ exe, prefix: "ai-portable-run-", log: (m) => console.log("INFO", m) });
  const pages = (await app.targets()).filter((t) => t.type === "page").map((t) => t.url.split("/").pop());
  ok("cửa sổ island (index.html) đã lên", pages.some((p) => /^index\.html/.test(p)), pages.join(","));
  ok("token được tạo trong thư mục dữ liệu cô lập", app.token.length >= 16);
  const c = await app.waitPage(/index\.html/, 10000);
  if (c) {
    let mounted = false, why = "";
    try { await waitFor(c, "!!document.querySelector('#root') && document.querySelector('#root').querySelectorAll('*').length > 3", 20000, "React đã dựng giao diện"); mounted = true; } catch (e) { why = String(e.message ?? e).slice(0, 120); }
    ok("renderer đã dựng giao diện (React gắn vào #root)", mounted, why);
    // Gói H: app nhận ra bản portable (tệp đánh dấu cạnh exe) và trang Cài đặt › Cập nhật hiện đúng chế độ. Không gọi mạng.
    const hasMarker = existsSync(join(root, "portable.marker"));
    const info = await c.body(`return await window.island.platform.invoke("info")`).catch(() => null);
    ok(`platform:info.portable = ${hasMarker} (có portable.marker cạnh exe: ${hasMarker})`, !!info && info.portable === hasMarker, JSON.stringify(info && { portable: info.portable, packaged: info.packaged }));
    if (o.zip) ok("zip portable: có portable.marker cạnh exe", hasMarker);
    await c.body(`return await window.island.invoke("app:settings")`).catch(() => null);
    const st = await app.waitPage(/settings\.html/, 20000, "settings");
    if (st) {
      try {
        await waitFor(st, "!!document.querySelector('button.nav')", 20000, "thanh bên Cài đặt");
        await st.body(`const b=[...document.querySelectorAll('button.nav')].find(n=>/Cập nhật|Updates/.test(n.textContent)); if(b) b.click(); return !!b`);
        await waitFor(st, "/Cập nhật|Updates/.test(document.body.innerText) && !!document.querySelector('.upd-card')", 15000, "trang Cập nhật");
        const txt = await st.body(`return document.body.innerText`);
        const btns = await st.body(`return [...document.querySelectorAll('.upd-card button')].map(b=>b.textContent.trim())`);
        ok("Cập nhật: dòng riêng tư nói rõ chế độ portable (chỉ có khi nhận ra portable)", /Bản portable|portable build/i.test(txt) === hasMarker, `portableText=${/Bản portable|portable build/i.test(txt)}`);
        ok("Cập nhật: chưa tự gọi mạng (chỉ nút Kiểm tra ngay, không có Tải về/Cài đặt giả)", btns.length === 1 && /Kiểm tra|Check/.test(btns[0]) , btns.join("|"));
        if (process.env.SMOKE_SHOT) await st.screenshot(process.env.SMOKE_SHOT);
      } catch (e) { ok("trang Cài đặt › Cập nhật dựng được", false, String(e.message ?? e).slice(0, 160)); }
      st.close();
    } else ok("mở được cửa sổ Cài đặt", false);
    c.close();
  } else ok("kết nối được renderer", false);
  const closed = await app.close();
  app = null;
  ok("thoát êm bằng CDP Browser.close", closed.graceful, JSON.stringify(closed));
} catch (e) {
  console.error("smoke:", e.message);
  code = /Không thấy|Cần đúng|Tham số|Giải nén|Chưa build|thoát sớm|Hết giờ/.test(e.message) ? 2 : 1;
} finally {
  if (app) await app.close().catch(() => {});
  try { rmSync(work, { recursive: true, force: true }); } catch { /* Windows còn giữ tệp: bỏ qua, thư mục tạm của hệ điều hành */ }
}
const bad = checks.filter((c) => !c.ok);
console.log(`\nKẾT QUẢ smoke: ${checks.length - bad.length}/${checks.length} đạt`);
process.exit(code || (bad.length ? 1 : 0));

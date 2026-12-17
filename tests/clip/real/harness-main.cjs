// Harness chạy trong Electron THẬT (không cửa sổ): dựng đúng module clipboard của app (bản tsc trong dist/), với safeStorage thật,
// bộ dò ứng dụng tiền cảnh thật (PowerShell) và clipboard thật của Windows. Điều khiển bởi run.mjs. Chỉ dùng dữ liệu GIẢ.
const { app, clipboard, safeStorage } = require("electron");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const dist = process.env.CLIP_DIST, work = process.env.CLIP_WORK, outFile = process.env.CLIP_OUT, setter = process.env.CLIP_SETTER;
const results = [];
const rec = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? " :: " + detail : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(150); } return fn(); }

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const original = clipboard.readText(); // khôi phục ở cuối (văn bản)
  let reads = 0;
  const rt = clipboard.readText.bind(clipboard), af = clipboard.availableFormats.bind(clipboard);
  clipboard.readText = (...a) => { reads++; return rt(...a); };
  clipboard.availableFormats = (...a) => { reads++; return af(...a); };
  try {
    const { createClipboard } = require(path.join(dist, "main/modules/clipboard.js"));
    const { ModuleHost } = require(path.join(dist, "main/modules/host.js"));
    const { createClipForegroundApp } = require(path.join(dist, "main/clip/foreground-app.js"));
    const { DEFAULT_CLIP_SETTINGS } = require(path.join(dist, "core/m8-types.js"));

    const clipSettings = { ...DEFAULT_CLIP_SETTINGS, enabled: true, persist: false };
    const settings = { features: { clip: clipSettings } };
    const host = new ModuleHost(() => settings, () => {});
    let encAvailable = safeStorage.isEncryptionAvailable();
    const box = { encrypt: (s) => safeStorage.encryptString(s), decrypt: (b) => safeStorage.decryptString(b), available: () => encAvailable && safeStorage.isEncryptionAvailable() };
    const fg = createClipForegroundApp({ dir: work });
    const file = path.join(work, "clip.bin");
    const mk = () => { const m = createClipboard(host, { secretBox: box, foreground: fg, file }); return m; };
    let mod = mk();
    host.register(mod);
    rec("safeStorage khả dụng trên máy này", encAvailable, "");
    const app0 = await fg.appName();
    console.log("INFO ứng dụng tiền cảnh (tên tiến trình):", app0 || "(không đọc được)");
    rec("dò ứng dụng tiền cảnh trả về tên tiến trình .exe", typeof app0 === "string" && /\.exe$/i.test(app0), "");
    await host.startModule("clipboard");
    let changes = 0;
    const watch = () => { mod.onChange(() => { changes++; }); };
    watch();
    const texts = (m = mod) => m.list().map((i) => i.text);
    const put = (text, mode) => {
      const f = path.join(work, "t.txt"); fs.writeFileSync(f, text, "utf8");
      const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", setter, "-TextFile", f, "-Mode", mode], { encoding: "utf8", windowsHide: true });
      if (r.status !== 0) throw new Error("setter lỗi: " + (r.stderr || r.stdout));
    };
    /** Đặt clipboard rồi đợi bộ theo dõi THẬT SỰ nhìn thấy (sự kiện onChange) — tránh "đạt giả" khi bản copy bị ghi đè trước nhịp dò. */
    const copyAndSee = async (text, mode) => { const before = changes; put(text, mode); return waitFor(() => changes > before, 25000); };

    // ---- A. bản copy thường: được lưu
    let seen = await copyAndSee("AI-REAL-TEST bản copy thường alpha", "none");
    rec("A. bản copy thường được thấy và LƯU", seen && texts().includes("AI-REAL-TEST bản copy thường alpha"), "");

    // ---- B/C/D. định dạng riêng tư như KeePass / Bitwarden / 1Password: KHÔNG lưu
    const priv = [
      ["B. ExcludeClipboardContentFromMonitorProcessing (KeePass/Bitwarden/1Password)", "AI-REAL-TEST giả-lập-mật-khẩu-từ-trình-quản-lý beta", "exclude"],
      ["C. Clipboard Viewer Ignore", "AI-REAL-TEST giả-lập viewer-ignore gamma", "viewerignore"],
      ["D. CanIncludeInClipboardHistory = 0", "AI-REAL-TEST giả-lập can-include-zero delta", "canzero"],
    ];
    for (const [name, text, mode] of priv) {
      seen = await copyAndSee(text, mode);
      const st = mod.status();
      rec(name + ": bộ theo dõi đã thấy và BỎ QUA", seen && !texts().includes(text) && st.lastSkip === "private-format", `lastSkip=${st.lastSkip}`);
    }
    // ---- E. CanIncludeInClipboardHistory = 1 (cho phép): được lưu
    seen = await copyAndSee("AI-REAL-TEST can-include-one epsilon", "canone");
    rec("E. CanIncludeInClipboardHistory = 1 vẫn LƯU", seen && texts().includes("AI-REAL-TEST can-include-one epsilon"), "");
    seen = await copyAndSee("AI-REAL-TEST bản copy thường zeta", "none");
    rec("F. sau các bản riêng tư, bản thường vẫn được lưu", seen && texts().includes("AI-REAL-TEST bản copy thường zeta"), "");
    const leak = texts().filter((t) => /giả-lập/.test(t));
    rec("G. danh sách cuối cùng KHÔNG chứa mục riêng tư nào", leak.length === 0, `số mục lọt=${leak.length}`);

    // ---- H/I/J. heuristic: mật khẩu, OTP, khóa
    const heur = [["H. chuỗi giống mật khẩu", "xK9#mP2$vLq7", "password-like"], ["I. mã OTP", "482913", "otp"], ["J. khóa API giả", "API_KEY = abc123def456ghi", "secret"]];
    for (const [name, text, why] of heur) {
      seen = await copyAndSee(text, "none");
      rec(name + ": thấy và BỎ QUA", seen && !texts().includes(text) && mod.status().lastSkip === why, `lastSkip=${mod.status().lastSkip}`);
    }

    // ---- K. ứng dụng nguồn bị loại trừ (dùng đúng tên tiến trình đang ở tiền cảnh)
    // Lấy tên ứng dụng tiền cảnh NGAY trước khi chép (người dùng có thể đã đổi cửa sổ từ đầu phiên).
    const appK = await fg.appName();
    console.log("INFO ứng dụng tiền cảnh lúc thử K:", appK || "(không đọc được)");
    if (appK) {
      clipSettings.excludedApps = [...DEFAULT_CLIP_SETTINGS.excludedApps, appK.toLowerCase()];
      mod.refresh();
      seen = await copyAndSee("AI-REAL-TEST từ ứng dụng bị loại trừ eta", "none");
      rec("K. ứng dụng tiền cảnh nằm trong danh sách loại trừ → BỎ QUA", seen && !texts().includes("AI-REAL-TEST từ ứng dụng bị loại trừ eta") && mod.status().lastSkip === "excluded-app", `lastSkip=${mod.status().lastSkip}`);
      clipSettings.excludedApps = DEFAULT_CLIP_SETTINGS.excludedApps;
      mod.refresh();
      seen = await copyAndSee("AI-REAL-TEST ứng dụng không bị loại trừ theta", "none");
      const it = mod.list().find((i) => i.text === "AI-REAL-TEST ứng dụng không bị loại trừ theta");
      rec("L. bỏ loại trừ → lưu, có gắn nguồn ứng dụng", seen && !!it && typeof it.app === "string" && it.app.length > 0, `app=${it && it.app}`);
    }

    // ---- M. lưu đĩa MÃ HÓA (safeStorage thật)
    clipSettings.persist = true;
    mod.refresh();
    const marker = "AI-REAL-TEST marker-luu-dia-iota-9Qz";
    seen = await copyAndSee(marker, "none");
    const wrote = await waitFor(() => fs.existsSync(file), 6000);
    rec("M1. persist=true + safeStorage → có clip.bin", seen && wrote, "");
    if (wrote) {
      const raw = fs.readFileSync(file);
      const plain = raw.includes(Buffer.from("iota-9Qz", "utf8")) || raw.includes(Buffer.from("iota-9Qz", "utf16le")) || raw.includes(Buffer.from("AI-REAL-TEST", "utf8"));
      rec("M2. clip.bin KHÔNG chứa chữ rõ (đã mã hóa bằng safeStorage)", !plain, `${raw.length} byte`);
      await host.stopModule("clipboard"); // lưu nốt, xóa RAM
      mod = mk(); host.register(mod); watch();
      await host.startModule("clipboard");
      rec("M3. khởi động lại: nạp lại và giải mã đúng lịch sử đã lưu", texts().includes(marker), `${mod.list().length} mục`);
      // file hỏng → bắt đầu rỗng
      await host.stopModule("clipboard");
      fs.writeFileSync(file, Buffer.from("rác không phải dữ liệu mã hóa"));
      mod = mk(); host.register(mod); watch();
      await host.startModule("clipboard");
      rec("M4. file hỏng → bỏ qua, bắt đầu rỗng, không văng lỗi", mod.list().length === 0 && mod.status().enabled === true, "");
    }
    // tắt persist → xóa file
    clipSettings.persist = false;
    mod.refresh();
    rec("M5. tắt persist → xóa clip.bin", !fs.existsSync(file), "");
    // không mã hóa được → KHÔNG ghi đĩa
    encAvailable = false; clipSettings.persist = true; mod.refresh();
    seen = await copyAndSee("AI-REAL-TEST khong-ma-hoa-kappa", "none");
    await sleep(1500);
    rec("N. không có mã hóa → KHÔNG ghi file, giữ RAM, persisted=false", seen && !fs.existsSync(file) && mod.status().persisted === false && texts().includes("AI-REAL-TEST khong-ma-hoa-kappa"), `seen=${seen} file=${fs.existsSync(file)} persisted=${mod.status().persisted}`);
    encAvailable = true; clipSettings.persist = false; mod.refresh();

    // ---- O. tắt → không đọc clipboard, không timer
    clipSettings.enabled = false;
    mod.refresh();
    await sleep(300);
    const r0 = reads;
    put("AI-REAL-TEST khi-tat-lambda", "none");
    await sleep(7000);
    rec("O1. enabled=false → 0 lần đọc clipboard trong 7 s", reads === r0, `đọc thêm=${reads - r0}`);
    rec("O2. enabled=false → watching=false, RAM trống", mod.status().watching === false && mod.list().length === 0, "");
    clipSettings.enabled = true; mod.refresh();
    const r1 = reads; await sleep(3500);
    rec("O3. bật lại → bộ theo dõi đọc clipboard", reads > r1, `đọc thêm=${reads - r1}`);
    await host.stopModule("clipboard");
    const r2 = reads; await sleep(3500);
    rec("O4. dừng module → 0 lần đọc", reads === r2, "");
    fg.stop();
  } catch (e) {
    rec("harness không văng lỗi", false, String(e && e.stack || e).split("\n").slice(0, 4).join(" | "));
  } finally {
    try { clipboard.writeText(original); } catch { /* bỏ qua */ }
    fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
    app.exit(results.every((r) => r.ok) ? 0 : 1);
  }
});

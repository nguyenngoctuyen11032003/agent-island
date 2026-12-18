// Chạy trong Electron THẬT (safeStorage/DPAPI thật, dữ liệu GIẢ). Kiểm: blob đồng bộ ↔ Async đọc lẫn nhau; Vault thật; chi phí mã hóa 130 KB.
const { app, safeStorage } = require("electron");
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const dist = process.env.SEC_DIST, out = process.env.SEC_OUT;
const res = [];
const ok = (name, pass, extra) => { res.push({ name, ok: !!pass, ...(extra ? { extra } : {}) }); console.log(`${pass ? "ĐẠT" : "HỎNG"}  ${name}${extra ? "  " + JSON.stringify(extra) : ""}`); };
const ms = (t0) => Math.round((performance.now() - t0) * 100) / 100;

app.whenReady().then(async () => {
  try {
    const { createSeal } = require(join(dist, "main", "secure", "seal.js"));
    const { Vault, ENC_PREFIX } = require(join(dist, "main", "secure", "vault.js"));
    const { writeJsonAtomic, readJsonSafe } = require(join(dist, "main", "safe-fs.js"));
    const work = mkdtempSync(join(tmpdir(), "sec-real-"));
    const seal = createSeal(() => safeStorage);

    ok("safeStorage.isAsyncEncryptionAvailable() = true", await safeStorage.isAsyncEncryptionAvailable());
    ok("seal.available() = true", await seal.available());
    const hasSync = typeof safeStorage.encryptString === "function";
    ok("bản đồng bộ cũ " + (hasSync ? "còn" : "đã bị gỡ") + " trong Electron " + process.versions.electron + " (nếu bị gỡ, các bước tương thích đồng bộ bị bỏ qua)", true, { hasSync });

    // 1) đồng bộ → Async
    const text = "bí mật 🔑 thử nghiệm " + "x".repeat(100);
    if (hasSync) {
      const legacy = safeStorage.encryptString(text);
      const r = await safeStorage.decryptStringAsync(legacy);
      ok("blob encryptString (đồng bộ) → decryptStringAsync", r.result === text, { shouldReEncrypt: r.shouldReEncrypt, prefix: legacy.subarray(0, 3).toString() });
      ok("seal.open(base64 của blob đồng bộ cũ)", (await seal.open(legacy.toString("base64"))) === text);
      // 2) Async → đồng bộ (đường lùi)
      const modern = await safeStorage.encryptStringAsync(text);
      ok("blob encryptStringAsync → decryptString (đồng bộ)", safeStorage.decryptString(modern) === text, { prefix: modern.subarray(0, 3).toString(), sameFormat: modern.subarray(0, 3).toString() === legacy.subarray(0, 3).toString() });
    }
    // 3) khác dữ liệu hỏng → ném, không trả rác
    let threw = false; try { await seal.open(Buffer.from("v10garbagegarbagegarbage").toString("base64")); } catch { threw = true; }
    ok("blob rác → seal.open ném (không trả dữ liệu)", threw);

    // 4) Vault thật
    const keyFile = join(work, "vault.key");
    let t0 = performance.now();
    const v = new Vault({ seal, keyFile });
    const st = await v.init();
    const tInit = ms(t0);
    ok("Vault.init lần đầu → ready", st === "ready" && v.origin === "created", { initMs: tInit });
    const big = JSON.stringify(Array.from({ length: 260 }, (_, i) => ({ id: "s" + i, projectName: "du-an", cwd: "C:\\\\Users\\\\x", t: "y".repeat(470) })));
    ok("dữ liệu thử ~130 KB", big.length > 125_000 && big.length < 140_000, { bytes: big.length });
    const N = 50; const encT = [], decT = [];
    let enc = "";
    for (let i = 0; i < N; i++) { t0 = performance.now(); enc = v.encode(big); encT.push(performance.now() - t0); t0 = performance.now(); v.decode(enc); decT.push(performance.now() - t0); }
    const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
    ok("encode/decode 130 KB khứ hồi đúng", v.decode(enc) === big && enc.startsWith(ENC_PREFIX), { encodeMedianMs: +med(encT).toFixed(3), encodeMaxMs: +Math.max(...encT).toFixed(3), decodeMedianMs: +med(decT).toFixed(3), encBytes: enc.length });
    // ghi nguyên tử đầy đủ có/không mã hóa
    const f1 = join(work, "plain.json"), f2 = join(work, "enc.json");
    const tw = (f, codec) => { const a = []; for (let i = 0; i < N; i++) { t0 = performance.now(); writeJsonAtomic(f, JSON.parse(big), codec ? { codec: v.codec, backup: false } : { backup: false }); a.push(performance.now() - t0); } return med(a); };
    const wPlain = tw(f1, false), wEnc = tw(f2, true);
    ok("writeJsonAtomic 130 KB (trung vị): chữ thường vs mã hóa", true, { plainMs: +wPlain.toFixed(2), encryptedMs: +wEnc.toFixed(2), overheadMs: +(wEnc - wPlain).toFixed(2) });
    const back = readJsonSafe(f2, { codec: v.codec });
    ok("readJsonSafe đọc lại tệp mã hóa", Array.isArray(back.value) && back.value.length === 260 && !back.restored);

    // 5) khởi động lại: Vault mới cùng thư mục mở đúng khóa cũ (DPAPI thật)
    t0 = performance.now();
    const v2 = new Vault({ seal, keyFile });
    await v2.init();
    ok("Vault mới (khởi động lại) mở cùng khóa, giải mã dữ liệu cũ", v2.origin === "existing" && v2.decode(enc) === big, { reopenMs: ms(t0) });

    // 6) chi phí DPAPI Async (một lần)
    const aT = [];
    for (let i = 0; i < 10; i++) { t0 = performance.now(); const b = await seal.seal("k".repeat(44)); await seal.open(b); aT.push(performance.now() - t0); }
    ok("seal+open DPAPI Async (khóa 44 ký tự)", true, { medianMs: +med(aT).toFixed(2) });
    rmSync(work, { recursive: true, force: true });
  } catch (e) { ok("NGOẠI LỆ: " + (e && e.stack || e), false); }
  writeFileSync(out, JSON.stringify(res, null, 2));
  app.exit(res.every((r) => r.ok) ? 0 : 1);
});

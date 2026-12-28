#!/usr/bin/env node
// Kiểm tra trước khi phát hành (CI release.yml chạy với tag, ví dụ v0.2.0):
//   node scripts/release-check.mjs v0.2.0
// - tag đúng dạng vX.Y.Z[-pre] và trùng "version" trong package.json
// - có ghi chú phát hành docs/releases/<tag>.md, không rỗng, không còn chỗ trống của mẫu (TODO)
// Gói H (h-portable): `--packaging` kiểm thêm cấu hình portable (tên tài sản, tệp đánh dấu, release.yml dựng + đính zip);
//   `--artifacts <thư mục> [--require-portable]` kiểm thêm zip portable (tên, phiên bản khớp bộ cài, có portable.marker/README/exe ở gốc).
// Sau khi tạo latest.json (CI chạy thêm):
//   node scripts/release-check.mjs --manifest release/latest.json
// - UPDATE_PUBLIC_KEY trong src/main/updater.ts đã điền → latest.json BẮT BUỘC có sig và sig phải khớp khóa đó
//   (chặn phát hành bản "chưa ký"/ký nhầm khóa mà mọi app đã cài sẽ từ chối).
// - UPDATE_PUBLIC_KEY còn trống → cho qua (app chưa kiểm chữ ký), chỉ in cảnh báo.
// - Manifest v2 ("agent-island-update/2"): kiểm seq/releasedAt/expiresAt đúng như app sẽ kiểm (hạn dùng ≤ 90 ngày, chưa hết hạn),
//   chữ ký khớp khóa CHÍNH hoặc khóa PHỤ (UPDATE_BACKUP_PUBLIC_KEY); ký bằng khóa phụ = đang XOAY khóa → cảnh báo to.
//   Khóa phụ khai báo mà hỏng/trùng khóa chính → dừng.
import { createPublicKey, verify } from "node:crypto";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { VCRT_DLLS } from "./fetch-vcrt.mjs";
import { canonicalPayload, SCHEME_V1, SCHEME_V2 } from "./make-update-manifest.mjs";
import { readTemplates, validateManifests } from "./make-winget-manifest.mjs";
import { buildReport, DEFAULT_BUDGET_MB } from "./size-report.mjs";

const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;

/** Trả về danh sách lỗi (rỗng = đạt). */
export function checkRelease(tag, root = process.cwd()) {
  const errors = [];
  if (!TAG.test(String(tag))) errors.push(`Tag "${tag}" không đúng dạng vX.Y.Z`);
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (`v${pkg.version}` !== tag) errors.push(`Tag ${tag} khác version trong package.json (${pkg.version})`);
  const notes = join(root, "docs", "releases", `${tag}.md`);
  if (!existsSync(notes)) errors.push(`Thiếu ghi chú phát hành ${notes}`);
  else {
    const text = readFileSync(notes, "utf8");
    if (text.trim().length < 20) errors.push(`${notes} gần như rỗng`);
    if (/\bTODO\b/.test(text)) errors.push(`${notes} còn TODO của mẫu`);
  }
  return errors;
}

/** Đọc hằng UPDATE_PUBLIC_KEY từ mã nguồn app (null nếu không tìm thấy khai báo). */
export function readConfiguredPublicKey(root = process.cwd()) {
  const src = readFileSync(join(root, "src", "main", "updater.ts"), "utf8");
  const m = /export const UPDATE_PUBLIC_KEY\s*=\s*"([^"]*)"/.exec(src);
  return m ? m[1] : null;
}

/** Đọc hằng UPDATE_BACKUP_PUBLIC_KEY (null nếu mã nguồn chưa có khai báo: cây mã cũ). */
export function readConfiguredBackupKey(root = process.cwd()) {
  const src = readFileSync(join(root, "src", "main", "updater.ts"), "utf8");
  const m = /export const UPDATE_BACKUP_PUBLIC_KEY\s*=\s*"([^"]*)"/.exec(src);
  return m ? m[1] : null;
}

function strictB64(s) {
  if (typeof s !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return null;
  const b = Buffer.from(s, "base64");
  return b.toString("base64") === s ? b : null;
}

const SPKI = Buffer.from("302a300506032b6570032100", "hex");
const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;
const DAY_MS = 86_400_000;

function isoMs(s) {
  if (typeof s !== "string") return null;
  const m = ISO_UTC.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1, 7).map(Number);
  const t = Date.UTC(y, mo - 1, d, h, mi, se, m[7] ? Number(m[7].padEnd(3, "0")) : 0);
  const dt = new Date(t);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && dt.getUTCHours() === h ? t : null;
}

function pubKeyObject(b64) {
  const raw = strictB64(b64);
  if (!raw || raw.length !== 32) return null;
  try { return createPublicKey({ key: Buffer.concat([SPKI, raw]), format: "der", type: "spki" }); } catch { return null; }
}

function verifyWith(m, pub) {
  try {
    const sig = strictB64(m.sig);
    return !!sig && sig.length === 64 && verify(null, Buffer.from(canonicalPayload(m), "utf8"), pub, sig);
  } catch { return false; }
}

/** Kiểm cấu trúc/hạn dùng của manifest v2 giống app (lỗi ở đây = mọi app sẽ từ chối bản này). */
function checkV2(m, now) {
  const errors = [], warnings = [];
  if (!Number.isSafeInteger(m.seq) || m.seq < 1) errors.push("latest.json v2: seq phải là số nguyên ≥ 1");
  const rel = isoMs(m.releasedAt), exp = isoMs(m.expiresAt);
  if (rel === null) errors.push("latest.json v2: releasedAt không phải ISO-8601 UTC (đuôi Z)");
  if (exp === null) errors.push("latest.json v2: expiresAt không phải ISO-8601 UTC (đuôi Z)");
  if (rel !== null && exp !== null) {
    if (exp <= rel) errors.push("latest.json v2: expiresAt không sau releasedAt: app sẽ từ chối (bad-validity)");
    else if (exp - rel > 90 * DAY_MS) errors.push("latest.json v2: hạn dùng quá 90 ngày sau releasedAt: app sẽ từ chối (bad-validity)");
    if (exp <= now) errors.push("latest.json v2: expiresAt đã qua: app sẽ từ chối (expired)");
    else if (exp - now < 14 * DAY_MS) warnings.push("latest.json v2: hạn dùng còn dưới 14 ngày: cần chạy làm mới manifest (make-update-manifest --refresh) trước khi hết hạn");
    if (rel > now + DAY_MS) errors.push("latest.json v2: releasedAt ở tương lai quá 1 ngày (đồng hồ máy ký lệch?): app sẽ từ chối (clock-skew)");
  }
  if (typeof m.notes === "string" && m.notes.length > 20000) errors.push("latest.json v2: notes dài quá 20000 ký tự: app sẽ từ chối");
  return { errors, warnings };
}

/** Trả về { errors, warnings } cho latest.json đã tạo. `now` chỉ để thử. */
export function checkSigning(manifestPath, root = process.cwd(), now = Date.now()) {
  const errors = [], warnings = [];
  const key = readConfiguredPublicKey(root);
  if (key === null) return { errors: ["Không tìm thấy UPDATE_PUBLIC_KEY trong src/main/updater.ts"], warnings };
  const backup = readConfiguredBackupKey(root);
  let m;
  try { m = JSON.parse(readFileSync(manifestPath, "utf8")); } catch (e) { return { errors: [`Không đọc được ${manifestPath}: ${e.message}`], warnings }; }
  if (m.scheme !== undefined && m.scheme !== SCHEME_V1 && m.scheme !== SCHEME_V2) return { errors: [`latest.json có lược đồ lạ "${String(m.scheme).slice(0, 40)}": app sẽ từ chối`], warnings };
  const v2 = m.scheme === SCHEME_V2;
  if (!v2 && (m.seq !== undefined || m.expiresAt !== undefined)) errors.push("latest.json v1 mang seq/expiresAt: lược đồ nhập nhằng, app sẽ từ chối");
  if (v2) { const r = checkV2(m, now); errors.push(...r.errors); warnings.push(...r.warnings); }

  if (key === "") {
    if (backup) errors.push("UPDATE_BACKUP_PUBLIC_KEY đã điền nhưng UPDATE_PUBLIC_KEY còn trống: app sẽ từ chối mọi bản cập nhật (bad-key)");
    warnings.push(m.sig ? "latest.json có chữ ký nhưng UPDATE_PUBLIC_KEY còn trống: app chưa kiểm chữ ký (xem docs/releases/SIGNING.md)" : "UPDATE_PUBLIC_KEY còn trống và latest.json chưa ký: app chỉ kiểm SHA-256 qua HTTPS");
    return { errors, warnings };
  }
  const pub = pubKeyObject(key);
  if (!pub) return { errors: [...errors, "UPDATE_PUBLIC_KEY trong src/main/updater.ts hỏng (cần base64 của đúng 32 byte): app sẽ từ chối mọi bản cập nhật"], warnings };
  let backupPub = null;
  if (backup) {
    backupPub = pubKeyObject(backup);
    if (!backupPub) return { errors: [...errors, "UPDATE_BACKUP_PUBLIC_KEY hỏng (cần base64 của đúng 32 byte): app sẽ từ chối mọi bản cập nhật"], warnings };
    if (backup === key) return { errors: [...errors, "UPDATE_BACKUP_PUBLIC_KEY trùng UPDATE_PUBLIC_KEY (khóa phụ vô dụng): app sẽ từ chối mọi bản cập nhật"], warnings };
  } else if (backup === "") {
    warnings.push("Chưa có khóa phụ (UPDATE_BACKUP_PUBLIC_KEY trống): nếu khóa chính bị lộ sẽ KHÔNG xoay được mà không bắt người dùng cài tay (xem docs/releases/SIGNING.md)");
  }
  if (!m.sig) return { errors: [...errors, "UPDATE_PUBLIC_KEY đã điền nhưng latest.json KHÔNG có chữ ký (thiếu secret UPDATE_SIGNING_KEY?): mọi app đã cài sẽ từ chối bản này"], warnings };
  const byPrimary = verifyWith(m, pub);
  const byBackup = !byPrimary && backupPub !== null && verifyWith(m, backupPub);
  if (!byPrimary && !byBackup) errors.push(`Chữ ký trong latest.json KHÔNG khớp UPDATE_PUBLIC_KEY${backupPub ? " cũng không khớp khóa phụ" : ""} (secret UPDATE_SIGNING_KEY là khóa khác?): mọi app đã cài sẽ từ chối bản này`);
  if (byBackup) warnings.push("latest.json được ký bằng KHÓA PHỤ: app sẽ thu hồi khóa chính ngay khi nhận bản này (quy trình xoay khóa, xem docs/releases/SIGNING.md). Chỉ làm khi đã chủ ý xoay khóa");
  if (!v2) warnings.push("latest.json dùng lược đồ cũ v1 (không có seq/hạn dùng): không chống được phát lại. Dùng --scheme 2 (mặc định) khi không cần tương thích app cũ");
  return { errors, warnings };
}

// ---------------------------------------------------------------------------------------------------------------------
// Gói 12: kiểm đóng gói
// ---------------------------------------------------------------------------------------------------------------------
/** Đọc danh sách "  - mục" ngay dưới khóa cấp 1 (YAML phẳng của electron-builder.yml; không cần thư viện YAML). */
export function yamlTopList(text, key) {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (i < 0) return null;
  const out = [];
  for (let j = i + 1; j < lines.length; j++) {
    const m = /^\s+-\s+(.*?)\s*$/.exec(lines[j]);
    if (m) out.push(m[1].replace(/^["']|["']$/g, ""));
    else if (lines[j].trim() === "" || lines[j].trim().startsWith("#")) continue;
    else break;
  }
  return out;
}

/** Mô-đun trần (không phải node:/electron/tương đối) mà mã chạy trong tiến trình chính/CLI/core `import` hoặc `require`. */
export function runtimeExternals(root) {
  const found = new Set();
  const skip = new Set(["renderer"]);
  const visit = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) { if (!(dir === join(root, "src") && skip.has(e.name))) visit(full); }
      else if (/\.(ts|mts|cts|js|mjs)$/.test(e.name)) {
        const t = readFileSync(full, "utf8");
        for (const m of t.matchAll(/(?:from\s+|import\s*\(\s*|require\(\s*)["']([^"']+)["']/g)) {
          const spec = m[1];
          if (spec.startsWith(".") || spec.startsWith("node:") || spec === "electron") continue;
          const parts = spec.split("/");
          found.add(spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]);
        }
      }
    }
  };
  if (existsSync(join(root, "src"))) visit(join(root, "src"));
  return [...found].sort();
}

/** Tên tài sản Release (PHẢI khớp src/core/update-portable.ts: portableAssetName/installerAssetName; có test đối chiếu). */
export const PORTABLE_ZIP_RE = /^Agent-Island-Portable-(.+)-win-x64\.zip$/;
export const PORTABLE_MARKER_NAME = "portable.marker";

/**
 * Liệt kê tên mục trong zip bằng cách đọc thư mục trung tâm (không giải nén, không phụ thuộc ngoài).
 * Chỉ hỗ trợ zip thường (không zip64): đủ cho bản portable (~150 MB, vài trăm tệp). Lỗi định dạng → ném Error tiếng Việt.
 */
export function listZipEntries(file) {
  const size = statSync(file).size;
  const fd = openSync(file, "r");
  try {
    const tailLen = Math.min(size, 65_557);
    const tail = Buffer.alloc(tailLen);
    readSync(fd, tail, 0, tailLen, size - tailLen);
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("không phải tệp zip (thiếu bản ghi cuối)");
    const count = tail.readUInt16LE(eocd + 10), cdSize = tail.readUInt32LE(eocd + 12), cdOff = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) throw new Error("zip64 chưa được hỗ trợ khi kiểm tên mục");
    if (cdOff + cdSize > size) throw new Error("thư mục trung tâm của zip nằm ngoài tệp (zip cụt?)");
    const cd = Buffer.alloc(cdSize);
    readSync(fd, cd, 0, cdSize, cdOff);
    const names = [];
    for (let p = 0, n = 0; n < count; n++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw new Error("thư mục trung tâm của zip hỏng");
      const nameLen = cd.readUInt16LE(p + 28), extraLen = cd.readUInt16LE(p + 30), commentLen = cd.readUInt16LE(p + 32);
      names.push(cd.toString("utf8", p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commentLen;
    }
    return names;
  } finally { closeSync(fd); }
}

/** Kiểm các zip portable trong `dir`. `version` = phiên bản của bộ cài (nếu có) để đối chiếu. */
export function checkPortableZip(dir, { version = null, required = false, capMB = 170 } = {}) {
  const errors = [], warnings = [];
  const zips = existsSync(dir) ? readdirSync(dir).filter((f) => /^Agent-Island-Portable-.*\.zip$/.test(f)) : [];
  if (!zips.length) {
    (required ? errors : warnings).push("Không thấy Agent-Island-Portable-<ver>-win-x64.zip trong thư mục bản dựng");
    return { errors, warnings };
  }
  if (zips.length > 1) errors.push(`Có ${zips.length} zip portable (${zips.join(", ")}): chỉ được một`);
  for (const z of zips) {
    const m = PORTABLE_ZIP_RE.exec(z);
    if (!m) { errors.push(`Tên zip portable "${z}" không đúng quy ước Agent-Island-Portable-<ver>-win-x64.zip (app và workflow tìm theo tên này)`); continue; }
    if (version && m[1] !== version) errors.push(`Zip portable ${z} khác phiên bản bộ cài (${version})`);
    const full = join(dir, z), mb = statSync(full).size / 1_000_000;
    if (mb > capMB) errors.push(`Zip portable ${mb.toFixed(1)} MB vượt trần chống thoái lui ${capMB} MB`);
    try {
      const names = new Set(listZipEntries(full));
      for (const need of ["Agent Island.exe", PORTABLE_MARKER_NAME, "README-portable.txt", "resources/hook/hook.js", "resources/app.asar"]) {
        if (!names.has(need)) errors.push(`Zip portable thiếu "${need}" ở đúng vị trí (app nhận biết bản portable bằng ${PORTABLE_MARKER_NAME} cạnh exe)`);
      }
      if (names.has("Uninstall Agent Island.exe")) errors.push("Zip portable có trình gỡ cài NSIS: app sẽ không nhận ra là portable");
    } catch (e) { errors.push(`Không đọc được ${z}: ${e.message}`); }
  }
  return { errors, warnings };
}

/** release.yml phải dựng + kiểm + đính zip portable. Trả danh sách lỗi. */
export function checkReleaseWorkflow(root) {
  const wf = join(root, ".github", "workflows", "release.yml");
  if (!existsSync(wf)) return ["Thiếu .github/workflows/release.yml"];
  const t = readFileSync(wf, "utf8");
  const errors = [];
  if (!/node scripts\/fetch-vcrt\.mjs\b/.test(t)) errors.push("release.yml chưa lấy thư viện Visual C++ (node scripts/fetch-vcrt.mjs)");
  if (!/npm run dist:portable\b/.test(t)) errors.push("release.yml chưa dựng bản portable (npm run dist:portable)");
  if (!/release-check\.mjs --packaging\b/.test(t)) errors.push("release.yml chưa chạy release-check.mjs --packaging");
  if (!/release-check\.mjs --artifacts\b/.test(t)) errors.push("release.yml chưa chạy release-check.mjs --artifacts");
  if (!/Agent-Island-Portable-\$\{version\}-win-x64\.zip/.test(t)) errors.push("release.yml chưa nhắc tệp Agent-Island-Portable-${version}-win-x64.zip (đính Release/SHA256SUMS)");
  return errors;
}

/** Danh sách lỗi cấu hình đóng gói (rỗng = đạt). */
export function checkPackaging(root = process.cwd()) {
  const errors = [];
  const cfgPath = join(root, "electron-builder.yml");
  if (!existsSync(cfgPath)) return ["Thiếu electron-builder.yml"];
  const cfg = readFileSync(cfgPath, "utf8");
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

  const langs = yamlTopList(cfg, "electronLanguages");
  if (!langs) errors.push("electron-builder.yml thiếu electronLanguages (mọi ~55 locale Chromium sẽ bị đóng gói, +~49 MB chưa nén)");
  else {
    for (const need of ["en-US", "vi"]) if (!langs.includes(need)) errors.push(`electronLanguages phải có ${need} (giao diện vi/en)`);
    if (langs.length > 4) errors.push(`electronLanguages có ${langs.length} mục: chỉ giữ locale giao diện thật sự dùng (vi, en-US)`);
  }
  if (!/^\s+perMachine:\s*false\s*$/m.test(cfg)) errors.push("nsis.perMachine phải là false (cài theo người dùng, không cần quản trị)");
  if (!/^\s+target:\s*nsis\s*$/m.test(cfg)) errors.push("win.target của cấu hình chính phải là nsis");
  if (!/^asar:\s*true\s*$/m.test(cfg)) errors.push("asar phải bật (asar: true)");
  if (!/^electronFuses:/m.test(cfg)) errors.push("electron-builder.yml thiếu khối electronFuses");
  if (!/from:\s*hook\b/.test(cfg)) errors.push("extraResources phải kèm thư mục hook");
  if (!/from:\s*build\/vcrt\b/.test(cfg)) errors.push("extraResources phải kèm build/vcrt (DLL Visual C++ cho nhận dạng giọng nói)");

  const files = yamlTopList(cfg, "files") ?? [];
  if (!files.includes("!**/*.map")) errors.push('files phải loại bản đồ nguồn: "!**/*.map"');
  if (!files.includes("!**/*.d.ts")) errors.push('files phải loại khai báo kiểu: "!**/*.d.ts"');
  // Gói chạy THẬT ở tiến trình chính phải còn trong asar; gói còn lại (đã được Vite gộp vào renderer) phải bị loại.
  const used = new Set(runtimeExternals(root));
  for (const dep of Object.keys(pkg.dependencies ?? {})) {
    const excluded = files.some((f) => f === `!node_modules/${dep}/**`);
    if (used.has(dep) && excluded) errors.push(`"${dep}" được mã chạy trong tiến trình chính/CLI nạp nhưng files đang LOẠI nó khỏi asar: app sẽ lỗi khi chạy`);
    if (!used.has(dep) && !excluded) errors.push(`"${dep}" chỉ nằm trong bundle renderer nhưng chưa bị loại khỏi asar (files nên có "!node_modules/${dep}/**")`);
  }

  const portable = join(root, "packaging", "portable", "electron-builder.portable.yml");
  if (!existsSync(portable)) errors.push("Thiếu packaging/portable/electron-builder.portable.yml (bản portable zip)");
  else {
    const p = readFileSync(portable, "utf8");
    if (!/^extends:\s*electron-builder\.yml\s*$/m.test(p)) errors.push("cấu hình portable phải extends: electron-builder.yml (không nhân đôi cấu hình)");
    if (!/target:\s*zip\b/.test(p)) errors.push("cấu hình portable phải có target zip");
    if (!existsSync(join(root, "packaging", "portable", "files", "README-portable.txt"))) errors.push("Thiếu packaging/portable/files/README-portable.txt");
    if (!/artifactName:\s*Agent-Island-Portable-\$\{version\}-win-x64\.zip\s*$/m.test(p)) errors.push("artifactName portable phải là Agent-Island-Portable-${version}-win-x64.zip (app và workflow tìm theo tên này)");
    if (!existsSync(join(root, "packaging", "portable", "files", PORTABLE_MARKER_NAME))) errors.push(`Thiếu packaging/portable/files/${PORTABLE_MARKER_NAME} (app nhận biết bản portable bằng tệp này)`);
  }
  errors.push(...checkReleaseWorkflow(root));
  try {
    for (const e of validateManifests(readTemplates(join(root, "packaging", "winget")))) errors.push(`winget mẫu: ${e}`);
  } catch (e) { errors.push(`winget mẫu: ${e.message}`); }
  if (!existsSync(join(root, "docs", "packaging.md"))) errors.push("Thiếu docs/packaging.md");
  return errors;
}

/**
 * Kiểm bản đã dựng trong `dir` (chứa Agent-Island-Setup-*.exe và/hoặc win-unpacked, hoặc chính là win-unpacked).
 * Lỗi cứng: locale thừa, asar lẫn gói renderer/bản đồ nguồn, bộ cài vượt trần chống thoái lui.
 * Cảnh báo: vượt ngân sách mục tiêu (85 MB) nhưng còn dưới trần.
 */
export function checkArtifacts(dir, { capMB = 125, budgetMB = DEFAULT_BUDGET_MB, requirePortable = false } = {}) {
  const errors = [], warnings = [];
  const unpacked = existsSync(join(dir, "win-unpacked")) ? join(dir, "win-unpacked") : dir;
  if (!existsSync(join(unpacked, "resources"))) return { errors: [`${unpacked} không phải thư mục win-unpacked (thiếu resources/)`], warnings, report: null };
  const exes = existsSync(dir) ? readdirSync(dir).filter((f) => /^Agent-Island-Setup-.+\.exe$/.test(f)) : [];
  const installer = exes.length ? join(dir, exes[0]) : null;
  const r = buildReport({ root: unpacked, installer, budgetMB });
  const extra = r.locales.filter((l) => !["en-US", "vi"].includes(l));
  if (extra.length) errors.push(`Locale Chromium thừa trong bản dựng: ${extra.slice(0, 6).join(", ")}${extra.length > 6 ? "…" : ""}`);
  if (!r.locales.includes("en-US")) errors.push("Thiếu locale en-US");
  if (!existsSync(join(unpacked, "resources", "app.asar"))) errors.push("Thiếu resources/app.asar");
  if (r.asar) {
    if (r.asar.sourceMaps) errors.push(`app.asar còn ${r.asar.sourceMaps} tệp .map`);
    if (r.asar.declarations) errors.push(`app.asar còn ${r.asar.declarations} tệp .d.ts`);
    const bundled = r.asar.modules.filter((m) => /^(react|react-dom|scheduler|motion|motion-dom|motion-utils|framer-motion)$/.test(m));
    if (bundled.length) errors.push(`app.asar còn gói đã gộp vào renderer: ${bundled.join(", ")}`);
  }
  if (!existsSync(join(unpacked, "resources", "hook", "hook.js"))) errors.push("Thiếu resources/hook/hook.js");
  for (const f of VCRT_DLLS) if (!existsSync(join(unpacked, "resources", "vcrt", f))) errors.push(`Thiếu resources/vcrt/${f} (máy mới cài sẽ không nhận dạng được giọng nói)`);
  if (r.installerBytes != null) {
    const mb = r.installerBytes / 1_000_000;
    if (mb > capMB) errors.push(`Bộ cài ${mb.toFixed(1)} MB vượt trần chống thoái lui ${capMB} MB`);
    else if (r.overBudget) warnings.push(`Bộ cài ${mb.toFixed(1)} MB chưa đạt mục tiêu ${budgetMB} MB (lý do và số đo: NOTES/g12-pkg.md, docs/packaging.md)`);
  } else warnings.push("Không thấy Agent-Island-Setup-*.exe: bỏ qua kiểm kích thước bộ cài");
  const ver = exes.length ? /^Agent-Island-Setup-(.+)\.exe$/.exec(exes[0])?.[1] ?? null : null;
  const pz = checkPortableZip(dir, { version: ver, required: requirePortable });
  errors.push(...pz.errors); warnings.push(...pz.warnings);
  return { errors, warnings, report: r };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.argv[2] === "--packaging") {
    const errors = checkPackaging();
    for (const e of errors) console.error(`✗ ${e}`);
    if (errors.length) process.exit(1);
    console.log("✓ cấu hình đóng gói (locale, asar, portable, winget mẫu) đạt");
  } else if (process.argv[2] === "--artifacts") {
    const dirArg = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : "release";
    const { errors, warnings } = checkArtifacts(dirArg, { requirePortable: process.argv.includes("--require-portable") });
    for (const w of warnings) console.warn(`! ${w}`);
    for (const e of errors) console.error(`✗ ${e}`);
    if (errors.length) process.exit(1);
    console.log("✓ bản dựng đạt kiểm tra đóng gói");
  } else if (process.argv[2] === "--manifest") {
    const { errors, warnings } = checkSigning(process.argv[3] ?? "release/latest.json");
    for (const w of warnings) console.warn(`! ${w}`);
    for (const e of errors) console.error(`✗ ${e}`);
    if (errors.length) process.exit(1);
    console.log("✓ chữ ký latest.json phù hợp với cấu hình khóa trong app");
  } else {
    const errors = checkRelease(process.argv[2] ?? process.env.GITHUB_REF_NAME ?? "");
    for (const e of errors) console.error(`✗ ${e}`);
    if (errors.length) process.exit(1);
    console.log("✓ tag, version và ghi chú phát hành khớp nhau");
  }
}

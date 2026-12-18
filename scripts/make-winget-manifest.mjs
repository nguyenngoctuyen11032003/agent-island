// Sinh manifest winget (3 tệp: version / installer / defaultLocale, schema 1.9.0) từ BỘ CÀI THẬT (Gói 12).
// KHÔNG nộp gì lên winget-pkgs: chỉ ghi tệp vào thư mục --out (hướng dẫn nộp: docs/packaging.md).
//
//   node scripts/make-winget-manifest.mjs --installer release/Agent-Island-Setup-0.2.0.exe --version 0.2.0 \
//        --url https://github.com/<owner>/<repo>/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe \
//        --out <thư-mục-tạm> [--date 2026-12-18] [--require-real]
//   node scripts/make-winget-manifest.mjs --check   # chỉ kiểm hợp lệ 3 tệp mẫu trong packaging/winget (không cần bộ cài)
//
// Không thêm phụ thuộc npm: mẫu là YAML phẳng, thay giá trị theo khóa bằng biểu thức chính quy một dòng.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const WINGET_DIR = resolve(HERE, "..", "packaging", "winget");
export const MANIFEST_VERSION = "1.9.0";
export const PLACEHOLDER_SHA = "0".repeat(64);
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;
const IDENT = /^[^.\s\\/:*?"<>|]{2,32}(\.[^.\s\\/:*?"<>|]{1,32}){1,7}$/;

/** SHA-256 (HOA) của tệp, đọc theo dòng chảy (bộ cài trăm MB không nạp cả vào RAM). */
export function sha256File(file) {
  return new Promise((res, rej) => {
    const h = createHash("sha256");
    createReadStream(file).on("data", (d) => h.update(d)).on("error", rej).on("end", () => res(h.digest("hex").toUpperCase()));
  });
}

/** Tên 3 tệp theo PackageIdentifier. */
export function manifestNames(id) {
  return { version: `${id}.yaml`, installer: `${id}.installer.yaml`, locale: `${id}.locale.en-US.yaml` };
}

function setKey(text, key, value, { all = false, indent = "" } = {}) {
  const re = new RegExp(`^(${indent}${key}:[ \\t]*).*$`, all ? "gm" : "m");
  if (!re.test(text)) throw new Error(`Mẫu thiếu khóa ${key}`);
  return text.replace(re, (_m, p) => `${p}${value}`);
}
function getKey(text, key) {
  const m = new RegExp(`^(?:- |  )?${key}:[ \\t]*(.*?)[ \\t]*$`, "m").exec(text);
  return m ? m[1] : null;
}

/** Thay phiên bản/URL/SHA/ngày vào 3 mẫu. Thuần (không đụng đĩa). */
export function fillManifests(templates, { version, url, sha256, date, identifier }) {
  if (!SEMVER.test(version)) throw new Error(`Phiên bản không hợp lệ: ${version}`);
  if (!/^https:\/\/[^\s]+\.exe$/i.test(url)) throw new Error("URL bộ cài phải là https và kết thúc bằng .exe");
  if (!/^[0-9A-Fa-f]{64}$/.test(sha256)) throw new Error("SHA-256 phải gồm 64 ký tự hex");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Ngày phải dạng YYYY-MM-DD");
  const out = {};
  for (const [k, text0] of Object.entries(templates)) {
    let t = text0.replace(/^(#(?! yaml-language-server)[^\n]*\n)+/gm, ""); // bỏ chú thích mẫu: bản sinh ra là bản thật
    if (identifier) t = setKey(t, "PackageIdentifier", identifier);
    t = setKey(t, "PackageVersion", version);
    if (k === "installer") {
      t = setKey(t, "ReleaseDate", date);
      t = setKey(t, "InstallerUrl", url, { indent: "  " });
      t = setKey(t, "InstallerSha256", sha256.toUpperCase(), { indent: "  " });
    }
    if (k === "locale") t = t.replace(/(ReleaseNotesUrl:.*\/releases\/tag\/)v[^\s]+/, `$1v${version}`);
    out[k] = t;
  }
  return out;
}

/** Danh sách lỗi (rỗng = hợp lệ). `requireReal`: cấm SHA giữ chỗ (trước khi nộp). */
export function validateManifests(m, { requireReal = false } = {}) {
  const e = [];
  const idV = getKey(m.version, "PackageIdentifier"), idI = getKey(m.installer, "PackageIdentifier"), idL = getKey(m.locale, "PackageIdentifier");
  const vV = getKey(m.version, "PackageVersion"), vI = getKey(m.installer, "PackageVersion"), vL = getKey(m.locale, "PackageVersion");
  if (!idV || !IDENT.test(idV)) e.push(`PackageIdentifier không hợp lệ: ${idV}`);
  if (idV !== idI || idV !== idL) e.push("PackageIdentifier không khớp giữa 3 tệp");
  if (!vV || !SEMVER.test(vV)) e.push(`PackageVersion không hợp lệ: ${vV}`);
  if (vV !== vI || vV !== vL) e.push("PackageVersion không khớp giữa 3 tệp");
  for (const [k, t] of Object.entries(m)) {
    if (getKey(t, "ManifestVersion") !== MANIFEST_VERSION) e.push(`${k}: ManifestVersion phải là ${MANIFEST_VERSION}`);
    if (/\t/.test(t)) e.push(`${k}: có ký tự TAB (YAML cấm)`);
  }
  if (getKey(m.version, "ManifestType") !== "version") e.push("version: ManifestType phải là version");
  if (getKey(m.installer, "ManifestType") !== "installer") e.push("installer: ManifestType phải là installer");
  if (getKey(m.locale, "ManifestType") !== "defaultLocale") e.push("locale: ManifestType phải là defaultLocale");
  if (getKey(m.version, "DefaultLocale") !== getKey(m.locale, "PackageLocale")) e.push("DefaultLocale (version) phải trùng PackageLocale (locale)");
  if (getKey(m.installer, "InstallerType") !== "nullsoft") e.push("InstallerType phải là nullsoft (NSIS)");
  if (getKey(m.installer, "Scope") !== "user") e.push("Scope phải là user (cài theo người dùng, không cần quản trị)");
  const url = getKey(m.installer, "InstallerUrl");
  if (!url || !/^https:\/\/\S+\.exe$/i.test(url)) e.push(`InstallerUrl phải là https .exe: ${url}`);
  else if (vV && !url.includes(vV)) e.push(`InstallerUrl không chứa phiên bản ${vV}`);
  const sha = getKey(m.installer, "InstallerSha256");
  if (!sha || !/^[0-9A-F]{64}$/.test(sha)) e.push(`InstallerSha256 phải là 64 ký tự hex HOA: ${sha}`);
  else if (requireReal && sha === PLACEHOLDER_SHA) e.push("InstallerSha256 vẫn là giá trị giữ chỗ (toàn số 0)");
  const date = getKey(m.installer, "ReleaseDate");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) e.push(`ReleaseDate phải dạng YYYY-MM-DD: ${date}`);
  for (const key of ["PackageName", "Publisher", "License", "ShortDescription"]) if (!getKey(m.locale, key)) e.push(`locale: thiếu ${key}`);
  const sd = getKey(m.locale, "ShortDescription");
  if (sd && sd.length > 256) e.push("ShortDescription dài quá 256 ký tự");
  return e;
}

/** Đọc 3 mẫu từ thư mục (mặc định packaging/winget) theo PackageIdentifier trong tệp version. */
export function readTemplates(dir = WINGET_DIR, identifier = "NguyenNgocTuyen.AgentIsland") {
  const n = manifestNames(identifier);
  const out = {};
  for (const [k, f] of Object.entries(n)) {
    const p = join(dir, f);
    if (!existsSync(p)) throw new Error(`Thiếu mẫu ${p}`);
    out[k] = readFileSync(p, "utf8");
  }
  return out;
}

/** Đường dẫn con theo cấu trúc kho winget-pkgs: manifests/<chữ cái đầu thường>/<Publisher>/<Package>/<Version>. */
export function repoSubdir(identifier, version) {
  const parts = identifier.split(".");
  return join("manifests", parts[0][0].toLowerCase(), ...parts, version);
}

function parseArgs(argv) {
  const o = { installer: null, version: null, url: null, out: null, date: null, identifier: null, requireReal: false, check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--installer") o.installer = argv[++i];
    else if (a === "--version") o.version = argv[++i];
    else if (a === "--url") o.url = argv[++i];
    else if (a === "--out") o.out = argv[++i];
    else if (a === "--date") o.date = argv[++i];
    else if (a === "--identifier") o.identifier = argv[++i];
    else if (a === "--require-real") o.requireReal = true;
    else if (a === "--check") o.check = true;
    else throw new Error(`Tham số lạ: ${a}`);
  }
  return o;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const id = o.identifier ?? "NguyenNgocTuyen.AgentIsland";
  const templates = readTemplates(WINGET_DIR, "NguyenNgocTuyen.AgentIsland");
  if (o.check) {
    const errs = validateManifests(templates, { requireReal: o.requireReal });
    if (errs.length) { console.error("Mẫu winget KHÔNG hợp lệ:\n- " + errs.join("\n- ")); process.exit(1); }
    console.log("Mẫu winget hợp lệ (3 tệp)."); return;
  }
  for (const k of ["installer", "version", "url", "out"]) if (!o[k]) throw new Error(`Thiếu --${k}`);
  const file = resolve(o.installer);
  if (!existsSync(file)) throw new Error(`Không thấy bộ cài ${file}`);
  const sha256 = await sha256File(file);
  const date = o.date ?? new Date().toISOString().slice(0, 10);
  const filled = fillManifests(templates, { version: o.version, url: o.url, sha256, date, identifier: o.identifier ?? undefined });
  const errs = validateManifests(filled, { requireReal: true });
  if (errs.length) throw new Error("Manifest sinh ra không hợp lệ:\n- " + errs.join("\n- "));
  const dir = join(resolve(o.out), repoSubdir(id, o.version));
  mkdirSync(dir, { recursive: true });
  const names = manifestNames(id);
  for (const [k, text] of Object.entries(filled)) writeFileSync(join(dir, names[k]), text, "utf8");
  console.log(`Đã ghi 3 tệp vào ${dir}\nSHA-256 bộ cài: ${sha256}\nChưa nộp gì. Kiểm thêm bằng: winget validate --manifest "${dir}" (xem docs/packaging.md).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(`make-winget-manifest: ${e.message}`); process.exit(2); });
}

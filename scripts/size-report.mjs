// Báo cáo dung lượng bản đóng gói (Gói 12): cái gì chiếm chỗ trong `win-unpacked` và trong `app.asar`,
// so với ngân sách. KHÔNG thêm phụ thuộc npm, chỉ đọc (không ghi gì ngoài stdout).
//
//   node scripts/size-report.mjs <thư-mục-win-unpacked> [--installer <Setup.exe>] [--budget 85] [--top 15] [--json] [--strict]
//
// - Bảng 1: top tệp/thư mục lớn nhất ở thư mục gốc `win-unpacked` (gộp theo mục cấp 1).
// - Bảng 2: top mục lớn trong app.asar (đọc phần đầu asar, không cần giải nén; gộp theo `node_modules/<gói>` / `dist/<thư mục>`).
// - Ngân sách bộ cài mặc định 85 MB (Prompt 16.1/16.6). Vượt: in cảnh báo, thoát 0; thêm --strict để thoát 1.
// MB ở đây = 1.000.000 byte, khớp cách Windows/GitHub hiển thị dung lượng tệp tải về.
import { existsSync, readdirSync, readFileSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_BUDGET_MB = 85;
const MB = 1_000_000;

export function toMB(bytes) { return bytes / MB; }
export function formatMB(bytes, digits = 1) { return `${toMB(bytes).toFixed(digits)} MB`; }

/** Duyệt thư mục, trả mảng { rel, size } (rel dùng dấu "/"). Không theo liên kết tượng trưng. */
export function walkDir(root) {
  const out = [];
  const visit = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) visit(full);
      else if (e.isFile()) out.push({ rel: relative(root, full).split(sep).join("/"), size: statSync(full).size });
    }
  };
  visit(root);
  return out;
}

/** Đọc phần đầu của tệp asar (định dạng pickle của Electron): trả cây `files` hoặc ném lỗi. */
export function parseAsarHeader(buf) {
  if (buf.length < 16) throw new Error("asar quá ngắn");
  const jsonLen = buf.readUInt32LE(12);
  if (16 + jsonLen > buf.length) throw new Error("asar: phần đầu bị cụt");
  return JSON.parse(buf.subarray(16, 16 + jsonLen).toString("utf8"));
}

/** Đọc phần đầu của tệp asar trên đĩa (chỉ đọc đủ phần đầu, không nạp cả tệp). */
export function readAsarHeaderFile(file) {
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(16);
    readSync(fd, head, 0, 16, 0);
    const len = 16 + head.readUInt32LE(12);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, 0);
    return parseAsarHeader(buf);
  } finally { closeSync(fd); }
}

/** Làm phẳng cây asar thành { rel, size, unpacked }. */
export function flattenAsar(header) {
  const out = [];
  const visit = (node, prefix) => {
    for (const [name, child] of Object.entries(node.files ?? {})) {
      const rel = prefix ? `${prefix}/${name}` : name;
      if (child.files) visit(child, rel);
      else out.push({ rel, size: Number(child.size) || 0, unpacked: child.unpacked === true });
    }
  };
  visit(header, "");
  return out;
}

/** Khóa gộp trong asar: node_modules/<gói> (hỗ trợ @scope), dist/<thư mục>, còn lại là tệp gốc. */
export function asarGroupKey(rel) {
  const p = rel.split("/");
  if (p[0] === "node_modules") return p[1]?.startsWith("@") ? `node_modules/${p[1]}/${p[2] ?? ""}` : `node_modules/${p[1] ?? ""}`;
  if (p[0] === "dist" && p.length > 2) return p.length > 3 ? `dist/${p[1]}/${p[2]}` : `dist/${p[1]}`;
  return p.length > 1 ? p[0] : rel;
}

/** Gộp theo khóa, sắp giảm dần theo dung lượng. */
export function groupSizes(entries, keyFn) {
  const map = new Map();
  for (const e of entries) {
    const k = keyFn(e.rel);
    const cur = map.get(k) ?? { key: k, size: 0, files: 0 };
    cur.size += e.size; cur.files += 1;
    map.set(k, cur);
  }
  return [...map.values()].sort((a, b) => b.size - a.size || a.key.localeCompare(b.key));
}

const topLevel = (rel) => rel.split("/")[0] + (rel.includes("/") ? "/" : "");

/** Dựng báo cáo (thuần, không in). `root` = thư mục win-unpacked. */
export function buildReport({ root, installer, budgetMB = DEFAULT_BUDGET_MB, top = 15 }) {
  const files = walkDir(root);
  const total = files.reduce((s, f) => s + f.size, 0);
  const rootGroups = groupSizes(files, topLevel).slice(0, top);
  const locales = files.filter((f) => /^locales\/.+\.pak$/.test(f.rel)).map((f) => f.rel.slice("locales/".length, -4)).sort();
  const asarPath = join(root, "resources", "app.asar");
  let asar = null;
  if (existsSync(asarPath)) {
    const entries = flattenAsar(readAsarHeaderFile(asarPath));
    asar = {
      fileBytes: statSync(asarPath).size,
      files: entries.length,
      entriesBytes: entries.reduce((s, e) => s + e.size, 0),
      top: groupSizes(entries, asarGroupKey).slice(0, top),
      sourceMaps: entries.filter((e) => e.rel.endsWith(".map")).length,
      declarations: entries.filter((e) => e.rel.endsWith(".d.ts")).length,
      modules: [...new Set(entries.filter((e) => e.rel.startsWith("node_modules/")).map((e) => asarGroupKey(e.rel).slice("node_modules/".length)))].sort(),
    };
  }
  const installerBytes = installer && existsSync(installer) ? statSync(installer).size : null;
  const budgetBytes = budgetMB * MB;
  return {
    root, unpackedBytes: total, fileCount: files.length, rootGroups, locales, asar,
    installerBytes, budgetMB, overBudget: installerBytes != null ? installerBytes > budgetBytes : null,
    overByBytes: installerBytes != null ? Math.max(0, installerBytes - budgetBytes) : null,
  };
}

const pad = (s, n) => String(s).padEnd(n);
const padL = (s, n) => String(s).padStart(n);

/** Bảng chữ cho người đọc (tiếng Việt). */
export function renderReport(r) {
  const L = [];
  L.push(`Thư mục đo: ${r.root}`);
  L.push(`Tổng win-unpacked: ${formatMB(r.unpackedBytes)} (${r.fileCount} tệp)`);
  L.push(`Locale Chromium đi kèm: ${r.locales.length} (${r.locales.join(", ") || "—"})`);
  if (r.installerBytes != null) {
    L.push(`Bộ cài: ${formatMB(r.installerBytes, 2)} — ngân sách ${r.budgetMB} MB — ${r.overBudget ? `VƯỢT ${formatMB(r.overByBytes)}` : "ĐẠT"}`);
  } else L.push(`Bộ cài: (không đo; thêm --installer <Setup.exe>)`);
  L.push("", "Top mục ở thư mục gốc win-unpacked:");
  for (const g of r.rootGroups) L.push(`  ${padL(formatMB(g.size), 10)}  ${padL((r.unpackedBytes ? (100 * g.size / r.unpackedBytes).toFixed(1) : "0.0") + "%", 6)}  ${g.key}${g.files > 1 ? `  (${g.files} tệp)` : ""}`);
  if (r.asar) {
    L.push("", `app.asar: ${formatMB(r.asar.fileBytes)} trên đĩa, ${r.asar.files} tệp, ${r.asar.sourceMaps} .map, ${r.asar.declarations} .d.ts`);
    L.push(`node_modules trong asar: ${r.asar.modules.join(", ") || "(không có)"}`);
    L.push("Top mục trong app.asar:");
    for (const g of r.asar.top) L.push(`  ${padL(formatMB(g.size, 2), 10)}  ${pad(g.key, 42)} ${g.files} tệp`);
  } else L.push("", "(không có resources/app.asar)");
  return L.join("\n");
}

function parseArgs(argv) {
  const o = { dir: null, installer: null, budget: DEFAULT_BUDGET_MB, top: 15, json: false, strict: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--installer") o.installer = argv[++i];
    else if (a === "--budget") o.budget = Number(argv[++i]);
    else if (a === "--top") o.top = Number(argv[++i]);
    else if (a === "--json") o.json = true;
    else if (a === "--strict") o.strict = true;
    else if (!a.startsWith("--") && !o.dir) o.dir = a;
    else throw new Error(`Tham số lạ: ${a}`);
  }
  if (!o.dir) throw new Error("Thiếu thư mục win-unpacked.");
  if (!Number.isFinite(o.budget) || o.budget <= 0) throw new Error("--budget phải là số MB > 0.");
  if (!Number.isInteger(o.top) || o.top < 1) throw new Error("--top phải là số nguyên ≥ 1.");
  return o;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const o = parseArgs(process.argv.slice(2));
    const root = resolve(o.dir);
    if (!existsSync(root)) throw new Error(`Không thấy thư mục ${root}`);
    const r = buildReport({ root, installer: o.installer ? resolve(o.installer) : null, budgetMB: o.budget, top: o.top });
    console.log(o.json ? JSON.stringify(r, null, 2) : renderReport(r));
    if (o.strict && r.overBudget) process.exit(1);
  } catch (e) {
    console.error(`size-report: ${e.message}`);
    process.exit(2);
  }
}

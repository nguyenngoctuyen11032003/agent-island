// Lõi thuần của các cổng tĩnh giao diện (tests/design-gates/*.test.ts) và công cụ cập nhật đường cơ sở
// (scripts/visual/gates-baseline.mjs). Không phụ thuộc npm; chỉ đọc file.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Khối Unicode không được dùng làm icon (Prompt 11.8): mũi tên, kỹ thuật, hình học + dingbats, 2B00, emoji, biến thể emoji. */
export const SYMBOL_RE = /[←-⇿⌀-⏿■-➿⬀-⯿️\u{1F000}-\u{1FFFF}]/gu;
/** Emoji thật (không có đường cơ sở: luôn phải bằng 0). */
export const EMOJI_RE = /[️\u{1F000}-\u{1FFFF}]/gu;

/**
 * Ngoại lệ tối thiểu, mỗi mục có lý do. Hiện không ký tự nào nằm trong các khối bị cấm nhưng danh sách này vẫn được
 * áp dụng (loại trước khi đếm) để khi mở rộng khối quét không phải sửa chỗ khác. Thêm mục mới = cần lý do rõ ràng.
 */
export const ALLOWED_SYMBOLS = {
  "…": "dấu ba chấm (…) trong chữ: dấu câu, không phải icon",
  "×": "dấu nhân (×) dùng trong kích thước như 1920×1080 hoặc \"4×\"",
  "·": "dấu chấm giữa (·) ngăn các mục trong một dòng chữ",
  "‹": "‹ trong điều hướng phân trang bằng chữ",
  "›": "› trong đường dẫn/điều hướng bằng chữ",
};

// Bỏ chú thích khỏi mã (TS/TSX/JS: dòng "//" và khối; CSS: chỉ khối) nhưng giữ nguyên số dòng. Biết chuỗi nháy đơn, nháy kép, backtick.
export function stripComments(src, kind) {
  const out = [];
  let i = 0;
  const n = src.length;
  let str = null; // ký tự mở chuỗi đang xét
  const blank = (s) => s.replace(/[^\n]/g, " ");
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (str) {
      if (c === "\\" && kind !== "css") { out.push(c, d ?? ""); i += 2; continue; }
      if (c === str) str = null;
      else if (c === "\n" && str !== "`") str = null; // chuỗi thường không xuống dòng: tránh kẹt vì regex chứa dấu nháy
      out.push(c); i++; continue;
    }
    if (c === "/" && d === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? n : end + 2;
      out.push(blank(src.slice(i, stop)));
      i = stop; continue;
    }
    if (kind !== "css" && c === "/" && d === "/" && src[i - 1] !== ":") {
      let end = src.indexOf("\n", i);
      if (end < 0) end = n;
      out.push(blank(src.slice(i, end)));
      i = end; continue;
    }
    if (c === '"' || c === "'" || (c === "`" && kind !== "css")) { str = c; out.push(c); i++; continue; }
    out.push(c); i++;
  }
  return out.join("");
}

/** Mọi file dưới `dir` thỏa `accept(tên)`, đường dẫn tương đối `root`, dấu `/`. Bỏ qua node_modules và thư mục ẩn. */
export function listFiles(root, dir, accept) {
  const res = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const p = join(d, name);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      else if (accept(name)) res.push(relative(root, p).split(sep).join("/"));
    }
  };
  walk(join(root, dir));
  return res.sort();
}

const kindOf = (file) => (file.endsWith(".css") ? "css" : "code");

/** Số lần xuất hiện từng ký tự nằm trong khối bị cấm (đã bỏ chú thích và ký tự ngoại lệ). */
export function countSymbols(text, file = "x.ts") {
  const clean = stripComments(text, kindOf(file));
  const m = new Map();
  for (const [ch] of clean.matchAll(SYMBOL_RE)) {
    if (ALLOWED_SYMBOLS[ch]) continue;
    m.set(ch, (m.get(ch) ?? 0) + 1);
  }
  return Object.fromEntries([...m].sort((a, b) => a[0].codePointAt(0) - b[0].codePointAt(0)));
}

/** Quét ký tự đặc biệt trong src/renderer (ts, tsx, css, html). Trả { "đường/dẫn": { "→": 3, … } } chỉ cho file có vi phạm. */
export function scanSymbols(root) {
  const res = {};
  for (const f of listFiles(root, "src/renderer", (n) => /\.(tsx?|css|html)$/.test(n))) {
    const c = countSymbols(readFileSync(join(root, f), "utf8"), f);
    if (Object.keys(c).length) res[f] = c;
  }
  return res;
}

/** Danh sách vị trí (file:dòng) có emoji thật; luôn phải rỗng. */
export function scanEmoji(root) {
  const hits = [];
  for (const f of listFiles(root, "src/renderer", (n) => /\.(tsx?|css|html)$/.test(n))) {
    const clean = stripComments(readFileSync(join(root, f), "utf8"), kindOf(f));
    clean.split("\n").forEach((line, i) => { if (new RegExp(EMOJI_RE.source, "u").test(line)) hits.push(`${f}:${i + 1}`); });
  }
  return hits;
}

/** Màu viết cứng: #rgb #rgba #rrggbb #rrggbbaa, rgb( rgba( hsl( hsla( . Không khớp "#general" hay "#a1b2c3d" (độ dài lạ). */
export const COLOR_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])|\b(?:rgba?|hsla?)\(/g;
/** Token là nguồn duy nhất của màu: không đếm. */
export const COLOR_EXCLUDE = new Set(["src/renderer/design/tokens.css"]);

export function countColors(text, file = "x.css") {
  const clean = stripComments(text, kindOf(file));
  return (clean.match(COLOR_RE) ?? []).length;
}

/** Số màu viết cứng theo từng file .css/.tsx trong src/renderer (trừ design/tokens.css); chỉ liệt kê file có màu. */
export function scanColors(root) {
  const res = {};
  for (const f of listFiles(root, "src/renderer", (n) => /\.(css|tsx)$/.test(n))) {
    if (COLOR_EXCLUDE.has(f)) continue;
    const c = countColors(readFileSync(join(root, f), "utf8"), f);
    if (c > 0) res[f] = c;
  }
  return res;
}

/** So số hiện tại với đường cơ sở: trả danh sách file tăng (hoặc mới có). Chỉ GIẢM mới được phép. */
export function ratchetViolations(current, baseline, valueOf = (v) => v) {
  const bad = [];
  for (const [file, cur] of Object.entries(current)) {
    const base = baseline[file];
    if (base === undefined) { bad.push({ file, base: 0, cur: valueOf(cur), detail: cur }); continue; }
    if (typeof cur === "object") {
      for (const [ch, n] of Object.entries(cur)) {
        const b = base[ch] ?? 0;
        if (n > b) bad.push({ file, base: b, cur: n, ch, detail: ch });
      }
    } else if (cur > base) bad.push({ file, base, cur, detail: cur });
  }
  return bad;
}

/** Tổng của một đường cơ sở (số hoặc { ký tự: số }). */
export function totalOf(map) {
  let t = 0;
  for (const v of Object.values(map)) t += typeof v === "object" ? Object.values(v).reduce((a, b) => a + b, 0) : v;
  return t;
}

/** Từ khóa các bộ icon bên thứ ba thường gặp: nếu thấy trong mã/phụ thuộc thì THIRD_PARTY_NOTICES.md phải ghi giấy phép. */
export const ICON_PACKS = [
  { name: "Lucide", re: /lucide/i, license: "ISC" },
  { name: "Phosphor", re: /phosphor/i, license: "MIT" },
  { name: "Feather", re: /feather-?icons?|\bfeather\b/i, license: "MIT" },
  { name: "Tabler", re: /tabler[-\s]?icons?/i, license: "MIT" },
  { name: "Heroicons", re: /heroicons?/i, license: "MIT" },
  { name: "Material Icons", re: /material[-\s]?(design[-\s])?icons?|@mui\/icons/i, license: "Apache-2.0" },
  { name: "Font Awesome", re: /font-?awesome/i, license: "CC BY 4.0 / SIL OFL / MIT" },
  { name: "Remix Icon", re: /remix-?icon/i, license: "Apache-2.0" },
  { name: "Bootstrap Icons", re: /bootstrap-icons/i, license: "MIT" },
  { name: "Fluent UI icons", re: /fluentui|fluent-?icons?/i, license: "MIT" },
  { name: "Octicons", re: /octicons?/i, license: "MIT" },
  { name: "Iconify", re: /iconify/i, license: "tùy bộ" },
  { name: "react-icons", re: /react-icons/i, license: "tùy bộ" },
];

/** Bộ icon bên thứ ba xuất hiện trong phụ thuộc (package.json) hoặc import/chú thích của src/renderer. */
export function detectIconPacks(root) {
  const found = new Map();
  const note = (p, where) => { if (!found.has(p.name)) found.set(p.name, { ...p, where: [] }); found.get(p.name).where.push(where); };
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  for (const p of ICON_PACKS) for (const d of deps) if (p.re.test(d)) note(p, `package.json: ${d}`);
  for (const f of listFiles(root, "src/renderer", (n) => /\.(tsx?|css)$/.test(n))) {
    const text = readFileSync(join(root, f), "utf8");
    for (const p of ICON_PACKS) if (p.re.test(text)) note(p, f);
  }
  return [...found.values()];
}

/** Mục "bộ icon" của THIRD_PARTY_NOTICES.md: tiêu đề (## hoặc ###) chứa "icon" và nội dung dưới nó (tới tiêu đề kế). */
export function iconNoticeSection(md) {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => /^#{2,4}\s.*icon/i.test(l));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (/^#{1,4}\s/.test(lines[i])) { end = i; break; }
  return lines.slice(start, end).join("\n");
}

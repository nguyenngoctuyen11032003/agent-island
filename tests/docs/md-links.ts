// Bộ kiểm liên kết Markdown (Gói 12, g12-docs). Chỉ dùng thư viện chuẩn của Node; không mạng, không đồng hồ.
// Quy ước: liên kết tương đối tới tệp/thư mục phải tồn tại; phần `#neo` tới tệp .md phải khớp một tiêu đề (cách đặt neo như GitHub);
// bỏ qua http(s), mailto, và mọi thứ nằm trong khối mã hoặc `mã nội dòng`.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

/** Neo của một tiêu đề theo GitHub: chữ thường, bỏ ký tự không phải chữ/số/khoảng trắng/gạch, mỗi khoảng trắng thành "-". */
export function slugify(heading: string): string {
  const plain = heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // liên kết/ảnh → chữ hiển thị
    .replace(/<[^>]+>/g, "") // thẻ HTML
    .replace(/[`*_~]/g, (c) => (c === "_" ? "_" : "")) // định dạng; giữ gạch dưới như GitHub
    .trim()
    .toLowerCase()
    .normalize("NFC");
  return plain.replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "").replace(/\s/g, "-");
}

/** Bỏ khối mã rào (``` hoặc ~~~) và mã nội dòng, giữ nguyên số dòng. */
export function stripCode(md: string): string {
  let fence: string | null = null;
  const out: string[] = [];
  for (const line of md.split(/\r?\n/)) {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) { if (m && m[1]!.startsWith(fence[0]!) && m[1]!.length >= fence.length) fence = null; out.push(""); continue; }
    if (m) { fence = m[1]!; out.push(""); continue; }
    out.push(line.replace(/(`+)[^`]*?\1/g, (s) => " ".repeat(s.length)));
  }
  return out.join("\n");
}

/** Tập neo của một tệp Markdown (xử lý tiêu đề trùng: -1, -2…), cộng neo `<a name>`/`id=` viết tay. */
export function anchorsOf(md: string): Set<string> {
  const seen = new Map<string, number>();
  const set = new Set<string>();
  const body = stripCode(md);
  for (const line of body.split("\n")) {
    const h = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      const base = slugify(h[1]!);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      set.add(n === 0 ? base : `${base}-${n}`);
    }
    for (const a of line.matchAll(/<a\s+(?:name|id)="([^"]+)"/g)) set.add(a[1]!);
  }
  return set;
}

export interface Link { line: number; text: string; target: string }

/** Liên kết và ảnh dạng `[chữ](đích)` / `![alt](đích)`; đích có thể bọc `<…>` hoặc kèm "tiêu đề". Tham chiếu `[x]: url` cũng được tính. */
export function linksOf(md: string): Link[] {
  const out: Link[] = [];
  const body = stripCode(md).replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, " "));
  body.split("\n").forEach((line, i) => {
    for (const m of line.matchAll(/!?\[((?:[^\[\]]|\[[^\]]*\])*)\]\(\s*(<[^>]*>|(?:[^\s()]|\([^\s()]*\))*)(?:\s+"[^"]*")?\s*\)/g)) {
      out.push({ line: i + 1, text: m[1]!, target: m[2]!.replace(/^<|>$/g, "") });
    }
    const ref = /^\s{0,3}\[[^\]]+\]:\s+(\S+)/.exec(line);
    if (ref) out.push({ line: i + 1, text: "(tham chiếu)", target: ref[1]!.replace(/^<|>$/g, "") });
  });
  return out;
}

export interface Problem { file: string; line: number; target: string; why: string }

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** Kiểm mọi liên kết của một tệp Markdown. `root` chỉ để in đường dẫn ngắn. */
export function checkFile(file: string, root: string): Problem[] {
  const md = readFileSync(file, "utf8");
  const rel = file.slice(root.length + 1).replace(/\\/g, "/");
  const problems: Problem[] = [];
  const own = anchorsOf(md);
  for (const l of linksOf(md)) {
    const t = l.target.trim();
    if (!t || EXTERNAL.test(t)) continue;
    const [pathPart, anchorRaw] = splitAnchor(t);
    let dest = file;
    if (pathPart) {
      let decoded = pathPart;
      try { decoded = decodeURIComponent(pathPart); } catch { /* giữ nguyên */ }
      dest = resolve(dirname(file), decoded.replace(/\?.*$/, ""));
      if (!existsSync(dest)) { problems.push({ file: rel, line: l.line, target: t, why: "tệp đích không tồn tại" }); continue; }
    }
    if (anchorRaw) {
      let a = anchorRaw;
      try { a = decodeURIComponent(anchorRaw); } catch { /* giữ nguyên */ }
      a = a.normalize("NFC").toLowerCase();
      if (/^L\d+(-L\d+)?$/i.test(anchorRaw)) continue; // neo dòng của GitHub
      if (statSync(dest).isDirectory() || !/\.md$/i.test(dest)) continue; // chỉ kiểm neo trong tệp .md
      const set = dest === file ? own : anchorsOf(readFileSync(dest, "utf8"));
      if (!set.has(a)) problems.push({ file: rel, line: l.line, target: t, why: `không có tiêu đề với neo #${a}` });
    }
  }
  return problems;
}

function splitAnchor(t: string): [string, string] {
  const i = t.indexOf("#");
  return i < 0 ? [t, ""] : [t.slice(0, i), t.slice(i + 1)];
}

/**
 * Markdown tối giản và AN TOÀN cho khung chat: phân tích thành cây dữ liệu (không sinh HTML), renderer chỉ dựng phần tử React
 * nên không có đường nào để chèn HTML/script từ nội dung của mô hình hay trang web. Chịu được văn bản đang stream dở.
 */
export type Inline =
  | { t: "text"; v: string }
  | { t: "bold"; c: Inline[] }
  | { t: "italic"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "br" }
  | { t: "link"; href: string; c: Inline[] };

export type Block =
  | { t: "p"; c: Inline[] }
  | { t: "h"; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[] }
  | { t: "code"; lang: string; v: string; open: boolean }
  | { t: "ul" | "ol"; items: Inline[][]; start?: number }
  | { t: "quote"; c: Inline[] }
  | { t: "hr" }
  | { t: "table"; align: Align[]; head: Inline[][]; rows: Inline[][][] };

export type Align = "left" | "center" | "right" | null;
const MAX_COLS = 20;
const MAX_ROWS = 300;
const TABLE_SEP = /^\s{0,3}\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Tách một dòng bảng thành ô: bỏ "|" đầu/cuối, không tách ở "\|" hay trong `mã`. */
export function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  let tick = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === "\\" && s[i + 1] === "|") { cur += "\\|"; i++; continue; }
    if (c === "`") tick = !tick;
    if (c === "|" && !tick) { cells.push(cur.trim()); cur = ""; continue; }
    cur += c;
  }
  cells.push(cur.trim());
  return cells.slice(0, MAX_COLS);
}
const alignOf = (cell: string): Align => { const l = cell.startsWith(":"), r = cell.endsWith(":"); return l && r ? "center" : r ? "right" : l ? "left" : null; };

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

/** Chỉ cho liên kết http(s)/mailto. Mọi scheme khác (javascript:, file:, data:, ms-*) thành văn bản thường. */
export const safeHref = (url: string): string | null => (SAFE_URL.test(url.trim()) && url.length <= 2000 ? url.trim() : null);

export function parseInline(src: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const flush = () => { if (text) { out.push({ t: "text", v: text }); text = ""; } };
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "\\" && i + 1 < src.length && /[\\`*_{}\[\]()#+\-.!|>~]/.test(src[i + 1]!)) { text += src[i + 1]; i += 2; continue; }
    if (c === "`") {
      const end = src.indexOf("`", i + 1);
      if (end > i + 1) { flush(); out.push({ t: "code", v: src.slice(i + 1, end) }); i = end + 1; continue; }
    }
    const br = c === "\n" ? "\n" : c === "<" ? /^<br\s*\/?>/i.exec(src.slice(i, i + 8))?.[0] : undefined;
    if (br) { flush(); out.push({ t: "br" }); i += br.length; continue; }
    // ***đậm nghiêng***
    if (depth < 4 && src.startsWith("***", i) && src[i + 3] !== "*" && src[i + 3] !== " ") {
      const end = src.indexOf("***", i + 3);
      if (end > i + 3) { flush(); out.push({ t: "bold", c: [{ t: "italic", c: parseInline(src.slice(i + 3, end), depth + 2) }] }); i = end + 3; continue; }
    }
    if (depth < 4 && (src.startsWith("**", i) || src.startsWith("__", i))) {
      const mark = src.slice(i, i + 2);
      const end = src.indexOf(mark, i + 2);
      if (end > i + 2) { flush(); out.push({ t: "bold", c: parseInline(src.slice(i + 2, end), depth + 1) }); i = end + 2; continue; }
    }
    if (depth < 4 && (c === "*" || c === "_") && src[i + 1] !== " " && src[i + 1] !== c) {
      // "_" trong từ (snake_case) không phải in nghiêng
      const prev = src[i - 1];
      // "5*3*2" là phép nhân, không phải in nghiêng.
      const times = c === "*" && !!prev && /\d/.test(prev) && /\d/.test(src[i + 1] ?? "");
      if (!times && !(c === "_" && prev && /\w/.test(prev))) {
        const end = src.indexOf(c, i + 1);
        if (end > i + 1 && src[end - 1] !== " " && !(c === "_" && /\w/.test(src[end + 1] ?? ""))) { flush(); out.push({ t: "italic", c: parseInline(src.slice(i + 1, end), depth + 1) }); i = end + 1; continue; }
      }
    }
    if (c === "[" && depth < 4) {
      const m = /^\[([^\]\n]{1,300})\]\(((?:[^()\s]|\([^()\s]*\)){1,2000})\)/.exec(src.slice(i));
      if (m) {
        const href = safeHref(m[2]!);
        flush();
        if (href) out.push({ t: "link", href, c: parseInline(m[1]!, depth + 1) });
        else out.push({ t: "text", v: m[1]! });
        i += m[0].length; continue;
      }
    }
    // URL trần
    if (c === "h" && (src.startsWith("http://", i) || src.startsWith("https://", i))) {
      const m = /^https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/.exec(src.slice(i));
      if (m) { flush(); out.push({ t: "link", href: m[0], c: [{ t: "text", v: m[0] }] }); i += m[0].length; continue; }
    }
    text += c; i++;
  }
  flush();
  return out;
}

// Thụt bao nhiêu cũng nhận: mô hình hay đặt khối mã trong mục danh sách (ở đây không có loại "mã thụt lề").
const FENCE = /^(\s*)(```+|~~~+)\s*([\w+#.-]*)\s*$/;
const BULLET = "[-*+•]";
const ITEM = new RegExp(`^\\s{0,3}(?:(${BULLET})|(\\d{1,9})[.)])\\s+(.*)$`);
const SUBITEM = new RegExp(`^\\s{0,16}(?:(${BULLET})|(\\d{1,9})[.)])\\s+(.*)$`);
/** Từ chừng này dòng, dòng nào cũng ngắn: thơ, địa chỉ, danh sách không gạch đầu dòng. Văn xuôi bị ngắt dòng cứng thì dòng dài hơn. */
const VERSE_LINES = 3, VERSE_WIDTH = 60;

/** Ghép các dòng của một đoạn: xuống dòng cứng (hai dấu cách hoặc "\\" ở cuối) và đoạn toàn dòng ngắn thì giữ dòng, còn lại nối bằng dấu cách. */
function joinPara(lines: string[]): string {
  const verse = lines.length >= VERSE_LINES && lines.every((l) => l.trim().length <= VERSE_WIDTH);
  return lines.map((l, i) => {
    if (i === lines.length - 1) return l.trim();
    const hard = / {2,}$|\\$/.test(l);
    return l.replace(/\\$/, "").trim() + (verse || hard ? "\n" : " ");
  }).join("");
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const flushPara = () => { if (para.length) { blocks.push({ t: "p", c: parseInline(joinPara(para)) }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const f = FENCE.exec(line);
    if (f) {
      flushPara();
      const body: string[] = [];
      const pad = new RegExp(`^\\s{0,${f[1]!.length}}`);
      // Hàng rào thụt sâu hơn hẳn là của khối lồng bên trong (ví dụ markdown), không đóng khối này.
      const end = new RegExp(`^\\s{0,${f[1]!.length + 3}}${f[2]![0]}{${f[2]!.length},}\\s*$`);
      let closed = false;
      for (i++; i < lines.length; i++) {
        if (end.test(lines[i]!)) { closed = true; break; }
        body.push(lines[i]!.replace(pad, ""));
      }
      blocks.push({ t: "code", lang: f[3] ?? "", v: body.join("\n"), open: !closed });
      continue;
    }
    if (!line.trim()) { flushPara(); continue; }
    // Dấu # đóng kiểu ATX phải cách ra một khoảng trắng; "## Học C#" giữ nguyên chữ C#.
    const h = /^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/.exec(line);
    if (h) { flushPara(); blocks.push({ t: "h", level: h[1]!.length as 1 | 2 | 3 | 4 | 5 | 6, c: parseInline(h[2]!) }); continue; }
    // Bảng GFM: dòng tiêu đề có "|" + dòng phân cách "---|:--:"
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!) && lines[i + 1]!.includes("-")) {
      const headCells = splitRow(line);
      const sep = splitRow(lines[i + 1]!);
      if (sep.length === headCells.length) {
        flushPara();
        const n = headCells.length;
        const align = Array.from({ length: n }, (_, k) => alignOf(sep[k] ?? ""));
        const rows: Inline[][][] = [];
        i++;
        while (i + 1 < lines.length && lines[i + 1]!.includes("|") && lines[i + 1]!.trim() && rows.length < MAX_ROWS) {
          const cells = splitRow(lines[++i]!);
          rows.push(Array.from({ length: n }, (_, k) => parseInline(cells[k] ?? "")));
        }
        blocks.push({ t: "table", align, head: headCells.map((c) => parseInline(c)), rows });
        continue;
      }
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { flushPara(); blocks.push({ t: "hr" }); continue; }
    if (/^\s{0,3}>\s?/.test(line)) {
      flushPara();
      const q: string[] = [line.replace(/^\s{0,3}>\s?/, "")];
      while (i + 1 < lines.length && /^\s{0,3}>\s?/.test(lines[i + 1]!)) q.push(lines[++i]!.replace(/^\s{0,3}>\s?/, ""));
      blocks.push({ t: "quote", c: parseInline(q.join(" ").trim()) });
      continue;
    }
    const li = ITEM.exec(line);
    if (li) {
      flushPara();
      const ordered = !!li[2];
      const items: Inline[][] = [parseInline(li[3]!)];
      const start = ordered ? Number(li[2]) : undefined;
      while (i + 1 < lines.length) {
        if (FENCE.test(lines[i + 1]!)) break; // khối mã trong mục: để vòng ngoài dựng thành khối mã
        const n = SUBITEM.exec(lines[i + 1]!);
        if (n && !!n[2] === ordered) { items.push(parseInline(n[3]!)); i++; continue; }
        // dòng tiếp nối thụt vào thuộc mục cuối
        if (/^\s{2,}\S/.test(lines[i + 1]!) && !n) { items[items.length - 1] = [...items[items.length - 1]!, { t: "text", v: " " }, ...parseInline(lines[++i]!.trim())]; continue; }
        break;
      }
      blocks.push({ t: ordered ? "ol" : "ul", items, ...(ordered && start !== 1 ? { start } : {}) });
      continue;
    }
    para.push(line);
  }
  flushPara();
  return blocks;
}

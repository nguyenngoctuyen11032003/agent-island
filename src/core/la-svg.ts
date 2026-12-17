/**
 * Bộ làm sạch SVG icon của plugin: danh sách cho phép (allowlist) tự viết, KHÔNG regex trên đầu vào lớn.
 * Quy trình: giới hạn độ dài TRƯỚC khi parse → chỉ ASCII → bộ phân tích XML tối giản (một lượt, tuyến tính) →
 * mỗi phần tử/thuộc tính/giá trị phải nằm trong danh sách → TUẦN TỰ HÓA LẠI chuẩn (không giữ chuỗi gốc).
 * Từ chối: script, style, use, image, a, foreignObject, animate*, set, filter, mask, pattern, defs, on*, href, url(, javascript:, data:,
 * DOCTYPE/ENTITY/CDATA/comment/PI, thực thể &…;, namespace lạ, lồng > 8, > 64 nút, màu lạ.
 */
import { LA_LIMITS, type LaResult } from "./m9-types";
import { byteLength } from "./la-limits";

const MAX_DEPTH = 8;
const MAX_NODES = 64;
const SVG_NS = "http://www.w3.org/2000/svg";

const bad = (message = "Icon SVG không hợp lệ"): LaResult<string> => ({ ok: false, error: { code: "bad_icon", message, field: "icon" } });

const PRES = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "fill-opacity", "stroke-opacity", "fill-rule", "clip-rule"];
const ELEMENTS: Record<string, readonly string[]> = {
  svg: ["xmlns", "viewBox", "width", "height", ...PRES],
  g: [...PRES, "transform"],
  path: ["d", ...PRES, "transform"],
  circle: ["cx", "cy", "r", ...PRES, "transform"],
  ellipse: ["cx", "cy", "rx", "ry", ...PRES, "transform"],
  rect: ["x", "y", "width", "height", "rx", "ry", ...PRES, "transform"],
  line: ["x1", "y1", "x2", "y2", ...PRES, "transform"],
  polyline: ["points", ...PRES, "transform"],
  polygon: ["points", ...PRES, "transform"],
};

type AttrKind = "color" | "num" | "numpos" | "len" | "lenpos" | "opacity" | "d" | "points" | "viewBox" | "transform" | "xmlns" | `enum:${string}`;
const ATTR_KIND: Record<string, AttrKind> = {
  xmlns: "xmlns", viewBox: "viewBox", width: "lenpos", height: "lenpos", d: "d", points: "points", transform: "transform",
  cx: "len", cy: "len", x: "len", y: "len", x1: "len", y1: "len", x2: "len", y2: "len", r: "lenpos", rx: "lenpos", ry: "lenpos",
  fill: "color", stroke: "color", "stroke-width": "numpos", opacity: "opacity", "fill-opacity": "opacity", "stroke-opacity": "opacity",
  "fill-rule": "enum:nonzero|evenodd", "clip-rule": "enum:nonzero|evenodd",
  "stroke-linecap": "enum:butt|round|square", "stroke-linejoin": "enum:miter|round|bevel|miter-clip|arcs",
};

const COLOR_NAMES = new Set([
  "black", "white", "red", "green", "blue", "yellow", "orange", "purple", "pink", "gray", "grey", "cyan", "magenta", "brown",
  "silver", "gold", "lime", "navy", "teal", "maroon", "olive", "transparent",
]);

const isDigit = (c: number): boolean => c >= 48 && c <= 57;
const isWs = (c: number): boolean => c === 32 || c === 9 || c === 10 || c === 13;
const isHex = (c: number): boolean => isDigit(c) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70);
const isNameStart = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isNameChar = (c: number): boolean => isNameStart(c) || isDigit(c) || c === 45 || c === 58 || c === 95 || c === 46;

/** Quét một số thập phân ở vị trí i; trả vị trí sau số hoặc -1. */
function scanNumber(s: string, i: number): number {
  const n = s.length;
  let j = i;
  if (j < n && (s.charCodeAt(j) === 43 || s.charCodeAt(j) === 45)) j++;
  let digits = 0;
  while (j < n && isDigit(s.charCodeAt(j))) { j++; digits++; }
  if (j < n && s.charCodeAt(j) === 46) {
    j++;
    while (j < n && isDigit(s.charCodeAt(j))) { j++; digits++; }
  }
  if (digits === 0) return -1;
  if (j < n && (s.charCodeAt(j) === 101 || s.charCodeAt(j) === 69)) {
    let k = j + 1;
    if (k < n && (s.charCodeAt(k) === 43 || s.charCodeAt(k) === 45)) k++;
    let ed = 0;
    while (k < n && isDigit(s.charCodeAt(k))) { k++; ed++; }
    if (ed === 0) return -1;
    j = k;
  }
  return j;
}

function isFiniteNumStr(t: string): boolean { return Number.isFinite(Number(t)); }

/** Chuỗi chỉ gồm một số (tùy chọn kèm đơn vị cho phép); trả chuỗi chuẩn hóa hoặc undefined. */
function normNumber(v: string, opts: { units: boolean; nonNegative: boolean }): string | undefined {
  const t = v.trim();
  const e = scanNumber(t, 0);
  if (e < 0) return undefined;
  const numStr = t.slice(0, e);
  const rest = t.slice(e);
  if (!isFiniteNumStr(numStr)) return undefined;
  if (opts.nonNegative && Number(numStr) < 0) return undefined;
  if (rest === "") return numStr;
  if (opts.units && (rest === "px" || rest === "%")) return numStr + rest;
  return undefined;
}

/** Danh sách số cách nhau bởi khoảng trắng/dấu phẩy, đúng `count` số (hoặc bất kỳ nếu count = 0). */
function numberList(v: string, count: number): string[] | undefined {
  const out: string[] = [];
  let i = 0;
  const n = v.length;
  while (i < n) {
    while (i < n && (isWs(v.charCodeAt(i)) || v.charCodeAt(i) === 44)) i++;
    if (i >= n) break;
    const e = scanNumber(v, i);
    if (e < 0) return undefined;
    const t = v.slice(i, e);
    if (!isFiniteNumStr(t)) return undefined;
    out.push(t);
    if (out.length > 256) return undefined;
    i = e;
    if (i < n && !(isWs(v.charCodeAt(i)) || v.charCodeAt(i) === 44 || v.charCodeAt(i) === 45 || v.charCodeAt(i) === 43 || v.charCodeAt(i) === 46)) return undefined;
  }
  if (count > 0 && out.length !== count) return undefined;
  return out;
}

function normColor(v: string): string | undefined {
  const t = v.trim();
  if (t === "none") return "none";
  if (t.toLowerCase() === "currentcolor") return "currentColor";
  if (t.charCodeAt(0) === 35) {
    const h = t.length - 1;
    if (h !== 3 && h !== 4 && h !== 6 && h !== 8) return undefined;
    for (let i = 1; i < t.length; i++) if (!isHex(t.charCodeAt(i))) return undefined;
    return t.toLowerCase();
  }
  const lower = t.toLowerCase();
  return COLOR_NAMES.has(lower) ? lower : undefined;
}

const PATH_CHARS = new Set("MmLlHhVvCcSsQqTtAaZz0123456789eE+-., \t\r\n".split(""));
function normPathData(v: string): string | undefined {
  for (let i = 0; i < v.length; i++) if (!PATH_CHARS.has(v[i] as string)) return undefined;
  return v.split(/[ \t\r\n]+/).filter((x) => x !== "").join(" ");
}

const TRANSFORMS: Record<string, readonly number[]> = { translate: [1, 2], scale: [1, 2], rotate: [1, 3], matrix: [6], skewX: [1], skewY: [1] };
function normTransform(v: string): string | undefined {
  const parts: string[] = [];
  let i = 0;
  const n = v.length;
  while (i < n) {
    while (i < n && (isWs(v.charCodeAt(i)) || v.charCodeAt(i) === 44)) i++;
    if (i >= n) break;
    let j = i;
    while (j < n && isNameStart(v.charCodeAt(j))) j++;
    const fn = v.slice(i, j);
    const allowed = Object.prototype.hasOwnProperty.call(TRANSFORMS, fn) ? TRANSFORMS[fn] : undefined;
    if (!allowed || v.charCodeAt(j) !== 40) return undefined;
    const close = v.indexOf(")", j);
    if (close < 0) return undefined;
    const args = numberList(v.slice(j + 1, close), 0);
    if (!args || !allowed.includes(args.length)) return undefined;
    parts.push(`${fn}(${args.join(" ")})`);
    if (parts.length > 8) return undefined;
    i = close + 1;
  }
  return parts.length === 0 ? undefined : parts.join(" ");
}

function normAttr(name: string, raw: string): string | undefined {
  const kind = Object.prototype.hasOwnProperty.call(ATTR_KIND, name) ? ATTR_KIND[name] : undefined;
  if (!kind) return undefined;
  if (kind.startsWith("enum:")) {
    const t = raw.trim();
    return kind.slice(5).split("|").includes(t) ? t : undefined;
  }
  switch (kind) {
    case "xmlns": return raw === SVG_NS ? SVG_NS : undefined;
    case "color": return normColor(raw);
    case "num": return normNumber(raw, { units: false, nonNegative: false });
    case "numpos": return normNumber(raw, { units: false, nonNegative: true });
    case "len": return normNumber(raw, { units: true, nonNegative: false });
    case "lenpos": return normNumber(raw, { units: true, nonNegative: true });
    case "opacity": {
      const t = normNumber(raw, { units: false, nonNegative: true });
      return t !== undefined && Number(t) <= 1 ? t : undefined;
    }
    case "d": return normPathData(raw);
    case "points": {
      const l = numberList(raw, 0);
      return l && l.length > 0 && l.length % 2 === 0 ? l.join(" ") : undefined;
    }
    case "viewBox": {
      const l = numberList(raw, 4);
      return l && Number(l[2]) > 0 && Number(l[3]) > 0 ? l.join(" ") : undefined;
    }
    case "transform": return normTransform(raw);
    default: return undefined;
  }
}

const FORBIDDEN_SUBSTRINGS = ["<!", "<?", "&", "javascript:", "data:", "url(", "<script", "xlink", "href", "expression(", "@import", "<style", "<foreignobject"];

export function sanitizeSvg(svg: string): LaResult<string> {
  try {
    if (typeof svg !== "string") return bad();
    // Chặn độ dài TRƯỚC khi làm bất cứ việc gì khác (byte ≥ số đơn vị UTF-16).
    if (svg.length > LA_LIMITS.svgMaxBytes + 64 || byteLength(svg) > LA_LIMITS.svgMaxBytes) return bad("Icon SVG quá lớn");
    const s = svg.trim();
    if (s.length === 0) return bad();
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c > 126 || (c < 32 && c !== 9 && c !== 10 && c !== 13)) return bad(); // chỉ ASCII in được
    }
    const lower = s.toLowerCase();
    for (const f of FORBIDDEN_SUBSTRINGS) if (lower.includes(f)) return bad();

    const n = s.length;
    let i = 0;
    let out = "";
    const stack: string[] = [];
    let nodes = 0;
    let rootDone = false;

    while (i < n) {
      if (s.charCodeAt(i) !== 60) { // '<'
        if (!isWs(s.charCodeAt(i))) return bad(); // không cho văn bản trong phần tử
        i++;
        continue;
      }
      i++;
      let closing = false;
      if (s.charCodeAt(i) === 47) { closing = true; i++; }
      const nameStart = i;
      if (!isNameStart(s.charCodeAt(i))) return bad();
      while (i < n && isNameChar(s.charCodeAt(i))) i++;
      const name = s.slice(nameStart, i);
      if (!Object.prototype.hasOwnProperty.call(ELEMENTS, name)) return bad();

      if (closing) {
        while (i < n && isWs(s.charCodeAt(i))) i++;
        if (s.charCodeAt(i) !== 62) return bad();
        i++;
        if (stack.pop() !== name) return bad();
        out += `</${name}>`;
        if (stack.length === 0) rootDone = true;
        continue;
      }

      if (rootDone) return bad(); // chỉ một phần tử gốc
      if (stack.length === 0 && name !== "svg") return bad();
      if (stack.length >= MAX_DEPTH) return bad();
      if (++nodes > MAX_NODES) return bad();

      const allowedAttrs = ELEMENTS[name] as readonly string[];
      const seen = new Set<string>();
      let attrs = "";
      let selfClose = false;
      for (;;) {
        const before = i;
        while (i < n && isWs(s.charCodeAt(i))) i++;
        const c = s.charCodeAt(i);
        if (c === 62) { i++; break; } // '>'
        if (c === 47 && s.charCodeAt(i + 1) === 62) { i += 2; selfClose = true; break; }
        if (i === before) return bad(); // thuộc tính phải đứng sau khoảng trắng
        if (!isNameStart(c)) return bad();
        const a0 = i;
        while (i < n && isNameChar(s.charCodeAt(i))) i++;
        const aname = s.slice(a0, i);
        while (i < n && isWs(s.charCodeAt(i))) i++;
        if (s.charCodeAt(i) !== 61) return bad();
        i++;
        while (i < n && isWs(s.charCodeAt(i))) i++;
        const q = s.charCodeAt(i);
        if (q !== 34 && q !== 39) return bad();
        i++;
        const v0 = i;
        while (i < n && s.charCodeAt(i) !== q) {
          if (s.charCodeAt(i) === 60) return bad();
          i++;
        }
        if (i >= n) return bad();
        const rawVal = s.slice(v0, i);
        i++; // quote đóng
        if (!allowedAttrs.includes(aname) || seen.has(aname)) return bad();
        seen.add(aname);
        const norm = normAttr(aname, rawVal);
        if (norm === undefined) return bad();
        if (aname === "xmlns") continue; // luôn tự thêm ở gốc
        attrs += ` ${aname}="${norm}"`;
        // sau giá trị phải là khoảng trắng, '/' hoặc '>'
        const nx = s.charCodeAt(i);
        if (!(isWs(nx) || nx === 62 || nx === 47)) return bad();
      }
      const ns = name === "svg" && stack.length === 0 ? ` xmlns="${SVG_NS}"` : "";
      if (selfClose) {
        out += `<${name}${ns}${attrs}/>`;
        if (stack.length === 0) rootDone = true;
      } else {
        out += `<${name}${ns}${attrs}>`;
        stack.push(name);
      }
    }
    if (!rootDone || stack.length !== 0) return bad();
    if (byteLength(out) > LA_LIMITS.svgMaxBytes) return bad("Icon SVG quá lớn");
    return { ok: true, value: out };
  } catch {
    return bad();
  }
}

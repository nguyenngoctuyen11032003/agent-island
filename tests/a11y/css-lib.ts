import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listFiles, posix } from "./scan-lib";

/** Bộ đọc CSS tối giản (đủ cho quét tĩnh): bỏ chú thích, tách khối lồng nhau (@media, @keyframes, @supports). */
export interface Decl { prop: string; value: string }
export interface Rule { selector: string; decls: Decl[]; at?: string }

const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, "");

function parseDecls(body: string): Decl[] {
  const out: Decl[] = [];
  let depth = 0, cur = "";
  for (const ch of body) {
    if (ch === "(") depth++; else if (ch === ")") depth--;
    if (ch === ";" && depth === 0) { push(cur); cur = ""; } else cur += ch;
  }
  push(cur);
  return out;
  function push(d: string) { const i = d.indexOf(":"); if (i > 0) out.push({ prop: d.slice(0, i).trim().toLowerCase(), value: d.slice(i + 1).trim() }); }
}

export function parseCss(css: string, at?: string): Rule[] {
  const s = stripComments(css), rules: Rule[] = [];
  let i = 0;
  while (i < s.length) {
    const open = s.indexOf("{", i);
    if (open < 0) break;
    const head = s.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < s.length && depth > 0) { if (s[j] === "{") depth++; else if (s[j] === "}") depth--; j++; }
    const body = s.slice(open + 1, j - 1);
    if (head.startsWith("@keyframes") || head.startsWith("@-webkit-keyframes")) {
      const name = head.split(/\s+/)[1] ?? "?";
      for (const r of parseCss(body, "keyframes")) rules.push({ selector: `@keyframes ${name}`, decls: r.decls, at: "keyframes" });
    } else if (head.startsWith("@")) {
      rules.push(...parseCss(body, head.split(/\s+/)[0]));
    } else {
      rules.push({ selector: head.replace(/\s+/g, " "), decls: parseDecls(body), at });
    }
    i = j;
  }
  return rules;
}

/** Thuộc tính cấm animate (chỉ animate transform/opacity, 11.2/11.3 và luật chung M7). */
export const SLOW_PROPS = ["width", "height", "box-shadow", "top", "left", "margin"] as const;
const slowRe = new RegExp(`(^|[\\s,])(${SLOW_PROPS.join("|")}|margin-(top|bottom|left|right)|min-width|max-width|min-height|max-height|all)(?=[\\s,;]|$)`, "i");

export interface CssReport { fontPx: number; fontPxItems: string[]; motion: string[] }

export function analyzeCss(css: string): CssReport {
  const rules = parseCss(css);
  const fontItems: string[] = [], motion: string[] = [];
  for (const r of rules) {
    for (const d of r.decls) {
      if (d.prop === "font-size" && /(^|[^\w-])\d*\.?\d+px\b/.test(d.value) && !/var\(/.test(d.value)) fontItems.push(`${r.selector} { font-size: ${d.value} }`);
      else if (d.prop === "font" && /\d+px/.test(d.value.split("/")[0] ?? "") && !/var\(/.test(d.value)) fontItems.push(`${r.selector} { font: ${d.value} }`);
      if (d.prop === "transition" || d.prop === "transition-property") {
        // transition: a 1s, b 2s -> tách theo dấu phẩy ngoài ngoặc, lấy từ đầu của mỗi mục
        const props = d.prop === "transition-property" ? d.value.split(",").map((x) => x.trim()) : splitTop(d.value).map((x) => x.trim().split(/\s+/)[0] ?? "");
        for (const p of props) if (slowRe.test(` ${p}`)) motion.push(`${r.selector} { transition: ${p} }`);
      }
      if (r.at === "keyframes" && slowRe.test(` ${d.prop}`) && d.prop !== "all") motion.push(`${r.selector} { ${d.prop} }`);
    }
  }
  return { fontPx: fontItems.length, fontPxItems: fontItems, motion: [...new Set(motion)] };
}
function splitTop(v: string): string[] {
  const out: string[] = []; let d = 0, cur = "";
  for (const ch of v) { if (ch === "(") d++; else if (ch === ")") d--; if (ch === "," && d === 0) { out.push(cur); cur = ""; } else cur += ch; }
  out.push(cur); return out;
}

export function scanCssTree(root: string): Record<string, CssReport> {
  const out: Record<string, CssReport> = {};
  for (const f of listFiles(join(root, "src", "renderer"), ".css").sort()) out[posix(root, f)] = analyzeCss(readFileSync(f, "utf8"));
  return out;
}

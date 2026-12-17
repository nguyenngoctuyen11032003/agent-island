// Đọc token thiết kế (src/renderer/design/tokens.css) để test tương phản của CSS đã chuyển sang var(--ai-*).
// Dùng chung cho tests/permq, perm-rules, agentx, adapters, remote (vùng ui-agents). Chỉ đọc file, không phụ thuộc DOM.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contrastRatio } from "../../src/renderer/ent/contrast";

export type Scheme = "dark" | "light";
const SRC = join(__dirname, "..", "..", "src", "renderer");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const tokensCss = strip(readFileSync(join(SRC, "design", "tokens.css"), "utf8"));

function decls(block: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const d of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) m.set(d[1]!, d[2]!.trim());
  return m;
}
const dark = decls(/:root\s*\{([\s\S]*?)\n\}/.exec(tokensCss)![1]!);
const light = new Map([...dark, ...decls(/\[data-scheme="light"\]\s*\{([\s\S]*?)\n\}/.exec(tokensCss)![1]!)]);
export const tokenMap = (s: Scheme) => (s === "dark" ? dark : light);

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, "0");
/** "#rrggbb" | "#rgb" | "rgba(r,g,b,a)" → [r,g,b,a]. */
function parse(c: string): [number, number, number, number] {
  const v = c.trim();
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)$/.exec(v);
  if (rgba) return [+rgba[1]!, +rgba[2]!, +rgba[3]!, rgba[4] === undefined ? 1 : +rgba[4]];
  let h = v.replace("#", "");
  if (h.length === 3) h = [...h].map((x) => x + x).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`không đọc được màu: ${c}`);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
}

/** Giải `var(--x)` đệ quy (đầu tiên theo bảng `extra` của CSS đang kiểm, rồi token). Trả giá trị thô. */
export function resolveRaw(value: string, scheme: Scheme = "dark", extra?: Map<string, string>): string {
  const all = tokenMap(scheme);
  let out = value.trim();
  for (let i = 0; i < 12 && /var\(/.test(out); i++) {
    out = out.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (_m, name: string, fb?: string) => extra?.get(name) ?? all.get(name) ?? fb ?? `UNRESOLVED(${name})`);
  }
  return out;
}

/** Màu #rrggbb sau khi giải biến; màu có alpha được trộn lên `over` (mặc định nền island/Cài đặt của scheme). */
export function resolveHex(value: string, scheme: Scheme = "dark", opts: { over?: string; extra?: Map<string, string> } = {}): string {
  const raw = resolveRaw(value, scheme, opts.extra);
  if (/UNRESOLVED/.test(raw)) throw new Error(raw);
  const [r, g, b, a] = parse(raw);
  if (a >= 1) return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  const [or, og, ob] = parse(resolveRaw(opts.over ?? "var(--ai-bg)", scheme, opts.extra));
  return `#${hex2(r * a + or * (1 - a))}${hex2(g * a + og * (1 - a))}${hex2(b * a + ob * (1 - a))}`;
}

/** Màu token (vd tok("fg-muted")) → #rrggbb. */
export const tok = (name: string, scheme: Scheme = "dark", over?: string) => resolveHex(`var(--ai-${name})`, scheme, { over });

/** Bảng khai báo `--x: value;` của một CSS (đã bỏ chú thích) để giải bí danh như --pq-*, --adp-*. */
export const cssVars = (css: string): Map<string, string> => decls(strip(css));

/** Giá trị khai báo `prop` đầu tiên trong khối của `selector` (chuỗi thô, có thể còn var()). */
export function declOf(css: string, selector: string, prop: string): string | undefined {
  const esc = selector.replace(/[.\\^$*+?()[\]{}|]/g, "\\$&");
  const m = new RegExp(`(?:^|[,}\\s])${esc}\\s*(?:,[^{]*)?\\{([^}]*)\\}`, "gm");
  const body = strip(css);
  for (const b of body.matchAll(m)) {
    const d = new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+)`).exec(b[1]!);
    if (d) return d[1]!.trim();
  }
  return undefined;
}

export { contrastRatio };
/** Có ≥ ngưỡng AA (4,5:1; 3:1 cho thành phần giao diện) cho cặp đã giải. */
export const ratio = (fg: string, bg: string, scheme: Scheme = "dark", extra?: Map<string, string>, over?: string) => {
  const b = resolveHex(bg, scheme, { extra, over });
  return contrastRatio(resolveHex(fg, scheme, { extra, over: b }), b);
};

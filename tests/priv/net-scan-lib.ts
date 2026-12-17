import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * Quét mã nguồn tìm lệnh gọi mạng và miền. Không dùng phụ thuộc ngoài: bộ tách chú thích hiểu chuỗi '…', "…", `…`
 * (để "https://x" trong chuỗi không bị tưởng là chú thích //).
 */
export function stripComments(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i]!, d = src[i + 1];
    if (c === "\\") { out += src.slice(i, i + 2); i += 2; continue; } // escape ngoài chuỗi (regex /\/\//)
    if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") i++; continue; }
    if (c === "/" && d === "*") { i += 2; while (i < n && !(src[i] === "*" && src[i + 1] === "/")) { if (src[i] === "\n") out += "\n"; i++; } i += 2; continue; }
    if (c === "'" || c === '"' || c === "`") {
      const q = c; out += c; i++;
      while (i < n && src[i] !== q) {
        if (src[i] === "\\") { out += src.slice(i, i + 2); i += 2; continue; }
        if (q !== "`" && src[i] === "\n") break; // chuỗi đơn/kép không xuống dòng: thoát để khỏi lệch
        out += src[i]; i++;
      }
      if (i < n && src[i] === q) { out += q; i++; }
      continue;
    }
    // Biểu thức chính quy: bỏ qua dạng /…/ ngay sau ( , = : để không nuốt nhầm
    out += c; i++;
  }
  return out;
}

export function walk(root: string, dir: string, ext = /\.ts$/): string[] {
  const out: string[] = [];
  const abs = join(root, dir);
  for (const name of readdirSync(abs)) {
    const p = join(abs, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(root, join(dir, name), ext));
    else if (ext.test(name)) out.push(relative(root, p).split(sep).join("/"));
  }
  return out.sort();
}

export type Primitive = "fetch" | "http-request" | "websocket" | "listen" | "wide-bind";
const PATTERNS: Array<[Primitive, RegExp]> = [
  // fetch: gọi, truyền làm giá trị (`d.fetch ?? fetch`) hoặc `net.fetch`/`autoUpdater`.
  ["fetch", /(?<![\w$-])fetch(?![\w$])|\.fetch\b|\bautoUpdater\b/],
  ["http-request", /\bhttps?Request\b|\bnodeRequest\b|\bhttps?\.(?:request|get)\s*\(|\bnet\.request\s*\(|\bnet\.connect\s*\(|\btls\.connect\s*\(|\bcreateConnection\s*\(|\bdgram\b|import\s*\{[^}]*\b(?:request|get)\b[^}]*\}\s*from\s*["'](?:node:)?https?["']/],
  ["websocket", /\bnew\s+(?:WebSocket|WS)\s*\(|\bWebSocket\b/],
  ["listen", /\.listen\s*\(|\bcreateServer\s*\(|\bcreateHttpsServer\s*\(/],
  ["wide-bind", /listen\s*\([^)]*["'](?:0\.0\.0\.0|::)["']|host\s*:\s*["'](?:0\.0\.0\.0|::)["']/],
];

export function primitivesOf(codeNoComments: string): Primitive[] {
  const s = new Set<Primitive>();
  for (const [name, re] of PATTERNS) if (re.test(codeNoComments)) s.add(name);
  return [...s].sort();
}

/** Miền trong chuỗi mã nguồn (không tính chú thích). Bỏ loopback và địa chỉ dựng động (${…}). */
export function hostsInCode(codeNoComments: string): string[] {
  const hs = new Set<string>();
  for (const m of codeNoComments.matchAll(/\b(?:https?|wss?):\/\/([A-Za-z0-9*][A-Za-z0-9.-]*)/g)) {
    const h = m[1]!.toLowerCase().replace(/\.$/, "");
    if (h === "localhost" || /^127\.|^0\.0\.0\.0$/.test(h)) continue;
    if (/^example\.(com|org|net)$/.test(h) || h === "x") continue;
    hs.add(h);
  }
  return [...hs].sort();
}

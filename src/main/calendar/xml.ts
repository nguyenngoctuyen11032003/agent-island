/**
 * Bộ đọc XML tối thiểu (đủ cho multistatus của WebDAV/CalDAV), tự viết, không phụ thuộc.
 * An toàn thực thể ngoài (XXE) và "billion laughs" bằng cách KHÔNG hỗ trợ DOCTYPE/ENTITY: bất kỳ `<!` nào ngoài
 * chú thích và CDATA đều bị từ chối; chỉ giải 5 thực thể có sẵn và tham chiếu ký tự số. Có giới hạn độ sâu và số nút.
 */
import { ProviderError } from "./types";

export interface XmlNode { ns: string; name: string; attrs: Record<string, string>; children: XmlNode[]; text: string }
export interface XmlOpts { maxNodes?: number; maxDepth?: number }

const bad = (d: string) => new ProviderError("invalid-response", d);
const BARE_AMP = /&(?!(?:#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);)/;
const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decode(s: string): string {
  if (!s.includes("&")) return s;
  if (BARE_AMP.test(s)) throw bad("xml-entity");
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (_m, e: string) => {
    if (e[0] !== "#") return NAMED[e]!;
    const cp = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    try { return String.fromCodePoint(cp); } catch { throw bad("xml-entity"); }
  });
}

interface Frame { node: XmlNode; raw: string; scope: Map<string, string> }

export function parseXml(src: string, o: XmlOpts = {}): XmlNode {
  const maxNodes = o.maxNodes ?? 100_000, maxDepth = o.maxDepth ?? 64;
  const n = src.length;
  const stack: Frame[] = [];
  let root: XmlNode | undefined;
  let count = 0;
  let i = 0;
  if (src.charCodeAt(0) === 0xfeff) i = 1;
  while (i < n) {
    const lt = src.indexOf("<", i);
    const end = lt === -1 ? n : lt;
    if (end > i) {
      const chunk = src.slice(i, end);
      const top = stack[stack.length - 1];
      if (top) top.node.text += decode(chunk);
      else if (chunk.trim()) throw bad("xml-text");
    }
    if (lt === -1) break;
    if (src.startsWith("<!--", lt)) {
      const e = src.indexOf("-->", lt + 4);
      if (e < 0) throw bad("xml-unclosed");
      i = e + 3; continue;
    }
    if (src.startsWith("<![CDATA[", lt)) {
      const e = src.indexOf("]]>", lt + 9);
      const top = stack[stack.length - 1];
      if (e < 0 || !top) throw bad("xml-unclosed");
      top.node.text += src.slice(lt + 9, e);
      i = e + 3; continue;
    }
    if (src.startsWith("<!", lt)) throw bad("xml-doctype");
    if (src.startsWith("<?", lt)) {
      const e = src.indexOf("?>", lt + 2);
      if (e < 0) throw bad("xml-unclosed");
      i = e + 2; continue;
    }
    if (src.startsWith("</", lt)) {
      const gt = src.indexOf(">", lt);
      if (gt < 0) throw bad("xml-unclosed");
      const raw = src.slice(lt + 2, gt).trim();
      const top = stack.pop();
      if (!top || top.raw !== raw) throw bad("xml-mismatch");
      i = gt + 1; continue;
    }
    // Thẻ mở: tìm '>' nằm ngoài dấu nháy.
    let j = lt + 1, quote = "";
    for (; j < n; j++) {
      const c = src[j]!;
      if (quote) { if (c === quote) quote = ""; } else if (c === '"' || c === "'") quote = c; else if (c === ">") break;
    }
    if (j >= n) throw bad("xml-unclosed");
    let inner = src.slice(lt + 1, j);
    const selfClose = inner.endsWith("/");
    if (selfClose) inner = inner.slice(0, -1);
    const m = /^([^\s/>=]+)([\s\S]*)$/.exec(inner);
    if (!m) throw bad("xml-tag");
    const raw = m[1]!;
    const scope = new Map<string, string>(stack[stack.length - 1]?.scope ?? []);
    const attrs: Record<string, string> = {};
    const attrRe = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    for (let a = attrRe.exec(m[2]!); a; a = attrRe.exec(m[2]!)) {
      const name = a[1]!, val = decode(a[2] ?? a[3] ?? "");
      if (name === "xmlns") scope.set("", val);
      else if (name.startsWith("xmlns:")) scope.set(name.slice(6), val);
      else attrs[name] = val;
    }
    const colon = raw.indexOf(":");
    const prefix = colon > 0 ? raw.slice(0, colon) : "";
    const local = colon > 0 ? raw.slice(colon + 1) : raw;
    const node: XmlNode = { ns: scope.get(prefix) ?? "", name: local, attrs, children: [], text: "" };
    if (++count > maxNodes) throw bad("xml-size");
    const parent = stack[stack.length - 1];
    if (parent) parent.node.children.push(node);
    else if (root) throw bad("xml-multiple-roots");
    else root = node;
    if (!selfClose) {
      if (stack.length >= maxDepth) throw bad("xml-depth");
      stack.push({ node, raw, scope });
    }
    i = j + 1;
  }
  if (stack.length || !root) throw bad("xml-unclosed");
  return root;
}

/** Mọi hậu duệ (không kể chính nó) có đúng ns/name, theo thứ tự tài liệu. */
export function findAll(node: XmlNode, ns: string, name: string): XmlNode[] {
  const out: XmlNode[] = [];
  const walk = (x: XmlNode) => { for (const c of x.children) { if (c.ns === ns && c.name === name) out.push(c); walk(c); } };
  walk(node);
  return out;
}
export const findOne = (node: XmlNode, ns: string, name: string): XmlNode | undefined => findAll(node, ns, name)[0];
export const childText = (node: XmlNode, ns: string, name: string): string => findOne(node, ns, name)?.text.trim() ?? "";

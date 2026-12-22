import ts from "typescript-api"; // TS 7 (bản dùng để build) không còn API JS: test đọc cây cú pháp bằng TS 5.9
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * Quét tĩnh JSX (dùng trình phân tích TypeScript có sẵn, không thêm phụ thuộc). Bốn loại vi phạm (Prompt 11.4, 11.7):
 *  a  nút chỉ có icon mà thiếu aria-label/aria-labelledby/title/chữ (kể cả chữ ẩn)
 *  b  <img> thiếu alt
 *  c  onClick trên thẻ không tương tác (div, span, li…) thiếu role + tabIndex + xử lý phím
 *  d  ô nhập (input/textarea/select) thiếu nhãn (aria-label, aria-labelledby, title, <label htmlFor>, hoặc bọc trong <label>)
 * Bỏ qua khi phần tử có thuộc tính trải ({...rest}) vì không biết nhãn đến từ đâu.
 */
export type Kind = "a" | "b" | "c" | "d";
export interface Violation { kind: Kind; line: number; text: string }
export type Counts = Record<Kind, number>;

const ICON_TAG = /^(Icon|svg|StateIcon|AppLogo|[A-Z]\w*Icon)$/;
const NON_INTERACTIVE = new Set(["div", "span", "li", "p", "section", "article", "header", "footer", "td", "tr", "ul", "label"]);
const KEY_HANDLERS = ["onKeyDown", "onKeyUp", "onKeyPress"];

type JsxEl = ts.JsxElement | ts.JsxSelfClosingElement;

function tagName(n: JsxEl): string { return (ts.isJsxElement(n) ? n.openingElement.tagName : n.tagName).getText(); }
function attrsOf(n: JsxEl): ts.JsxAttributes { return ts.isJsxElement(n) ? n.openingElement.attributes : n.attributes; }
function attrMap(n: JsxEl): { has: Set<string>; spread: boolean; init: Map<string, ts.Expression | undefined> } {
  const has = new Set<string>(), init = new Map<string, ts.Expression | undefined>();
  let spread = false;
  for (const p of attrsOf(n).properties) {
    if (ts.isJsxSpreadAttribute(p)) { spread = true; continue; }
    const name = p.name.getText();
    has.add(name);
    const i = p.initializer;
    init.set(name, i && ts.isJsxExpression(i) ? i.expression : i as ts.Expression | undefined);
  }
  return { has, spread, init };
}
function childrenOf(n: JsxEl): readonly ts.JsxChild[] { return ts.isJsxElement(n) ? n.children : []; }

function isIconEl(n: JsxEl): boolean { return ICON_TAG.test(tagName(n)); }

/** Biểu thức có thể sinh ra chữ hiển thị cho người dùng? (chuỗi, biến, gọi hàm…; chỉ riêng JSX icon thì không). */
function exprHasText(e: ts.Expression | undefined): boolean {
  if (!e) return false;
  if (ts.isParenthesizedExpression(e)) return exprHasText(e.expression);
  if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e)) return elementHasText(e);
  if (ts.isJsxFragment(e)) return e.children.some(childHasText);
  if (ts.isConditionalExpression(e)) return exprHasText(e.whenTrue) || exprHasText(e.whenFalse);
  if (ts.isBinaryExpression(e)) {
    const op = e.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return exprHasText(e.right);
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) return exprHasText(e.left) || exprHasText(e.right);
    return true;
  }
  if (e.kind === ts.SyntaxKind.NullKeyword || e.kind === ts.SyntaxKind.FalseKeyword || e.kind === ts.SyntaxKind.TrueKeyword) return false;
  if (ts.isIdentifier(e) && e.text === "undefined") return false;
  return true;
}
function elementHasText(n: JsxEl): boolean {
  if (isIconEl(n)) return false;
  const a = attrMap(n);
  if (a.has.has("aria-label") && !a.has.has("aria-hidden")) return true;
  return childrenOf(n).some(childHasText);
}
function childHasText(c: ts.JsxChild): boolean {
  if (ts.isJsxText(c)) return c.getText().trim().length > 0;
  if (ts.isJsxExpression(c)) return exprHasText(c.expression);
  if (ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) return elementHasText(c);
  if (ts.isJsxFragment(c)) return c.children.some(childHasText);
  return false;
}
function containsIcon(c: ts.Node): boolean {
  let found = false;
  const walk = (x: ts.Node): void => {
    if (found) return;
    if ((ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x)) && isIconEl(x)) { found = true; return; }
    ts.forEachChild(x, walk);
  };
  walk(c);
  return found;
}

function isStopPropOnly(e: ts.Expression | undefined): boolean {
  if (!e) return false;
  return /^\(?\s*\w*\s*\)?\s*=>\s*\{?\s*\w+\.stopPropagation\(\)\s*;?\s*\}?$/.test(e.getText().trim());
}

export function scanSource(file: string, source: string): Violation[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const out: Violation[] = [];
  const labelFor = new Set<string>();
  const inputs: { n: JsxEl; insideLabel: boolean }[] = [];
  const add = (kind: Kind, n: ts.Node) => out.push({ kind, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, text: n.getText().replace(/\s+/g, " ").slice(0, 100) });

  const visit = (n: ts.Node, insideLabel: boolean): void => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = tagName(n);
      const a = attrMap(n);
      if (tag === "label") { const f = a.init.get("htmlFor"); if (f) labelFor.add(f.getText().replace(/^["']|["']$/g, "")); }
      const named = a.has.has("aria-label") || a.has.has("aria-labelledby") || a.has.has("title");
      if (tag === "button" && !a.spread && !named && childrenOf(n).length > 0 && childrenOf(n).some((c) => containsIcon(c)) && !childrenOf(n).some(childHasText)) add("a", n);
      if (tag === "img" && !a.spread && !a.has.has("alt")) add("b", n);
      if (NON_INTERACTIVE.has(tag) && a.has.has("onClick") && !a.spread && !isStopPropOnly(a.init.get("onClick"))) {
        if (!(a.has.has("role") && a.has.has("tabIndex") && KEY_HANDLERS.some((k) => a.has.has(k)))) add("c", n);
      }
      if ((tag === "input" || tag === "textarea" || tag === "select") && !a.spread) {
        const type = a.init.get("type")?.getText().replace(/^["']|["']$/g, "");
        if (type !== "hidden" && !named) inputs.push({ n, insideLabel });
      }
      const nextInside = insideLabel || tag === "label";
      ts.forEachChild(n, (c) => visit(c, nextInside));
      return;
    }
    ts.forEachChild(n, (c) => visit(c, insideLabel));
  };
  visit(sf, false);
  for (const { n, insideLabel } of inputs) {
    if (insideLabel) continue;
    const id = attrMap(n).init.get("id")?.getText().replace(/^["']|["']$/g, "");
    if (id && labelFor.has(id)) continue;
    add("d", n);
  }
  return out.sort((x, y) => x.line - y.line);
}

export function listFiles(dir: string, ext: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p, ext));
    else if (name.endsWith(ext)) out.push(p);
  }
  return out;
}

export const posix = (root: string, p: string): string => relative(root, p).split(sep).join("/");
export const emptyCounts = (): Counts => ({ a: 0, b: 0, c: 0, d: 0 });

export function scanTree(root: string): { byFile: Record<string, Violation[]>; counts: Record<string, Counts> } {
  const byFile: Record<string, Violation[]> = {}, counts: Record<string, Counts> = {};
  for (const f of listFiles(join(root, "src", "renderer"), ".tsx").sort()) {
    const rel = posix(root, f);
    const v = scanSource(rel, readFileSync(f, "utf8"));
    byFile[rel] = v;
    if (v.length) { const c = emptyCounts(); for (const x of v) c[x.kind]++; counts[rel] = c; }
  }
  return { byFile, counts };
}

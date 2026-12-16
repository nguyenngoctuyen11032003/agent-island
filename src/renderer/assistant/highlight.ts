/**
 * Tô màu nhẹ cho khối code — tokenizer tự viết (không dependency), chỉ trả về mảng {kind, text}; renderer dựng <span>
 * bằng React nên không có đường chèn HTML. Ghép tất cả text lại luôn ra đúng chuỗi gốc (test kiểm tra).
 */
export type TokKind = "kw" | "str" | "num" | "com" | "fn" | "var" | "key" | "lit" | "op" | "txt";
export interface Tok { k: TokKind; v: string }

type Lang = "js" | "json" | "bash" | "ps" | "py";
const ALIAS: Record<string, Lang> = {
  ts: "js", tsx: "js", js: "js", jsx: "js", mjs: "js", cjs: "js", typescript: "js", javascript: "js",
  json: "json", jsonc: "json", json5: "json",
  bash: "bash", sh: "bash", shell: "bash", zsh: "bash", console: "bash",
  powershell: "ps", ps1: "ps", ps: "ps", pwsh: "ps",
  python: "py", py: "py",
};
export const langOf = (lang: string): Lang | null => ALIAS[lang.trim().toLowerCase()] ?? null;

const words = (s: string) => new Set(s.split(" "));
const KW: Record<Lang, Set<string>> = {
  js: words("const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of interface type enum implements public private protected readonly static as satisfies keyof yield delete void this super"),
  json: words(""),
  bash: words("if then else elif fi for in do done while until case esac function return export local echo exit set unset source cd sudo"),
  ps: words("function param if else elseif foreach for while do switch return try catch finally throw begin process end in"),
  py: words("def class return if elif else for while in not and or is import from as with try except finally raise pass break continue lambda yield async await global nonlocal del assert"),
};
const LIT = words("true false null undefined None True False NaN Infinity $true $false $null");

interface Rule { re: RegExp; k: TokKind | ((m: string, rest: string) => TokKind) }
const STR_DQ = /"(?:[^"\\\n]|\\.)*"?/y;
const STR_SQ = /'(?:[^'\\\n]|\\.)*'?/y;
const NUM = /(?:0x[\da-fA-F]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/y;
const WORD = /[A-Za-z_$][\w$]*/y;
const OP = /[+\-*/%=<>!&|^~?:.,;()[\]{}@]/y;
const SPACE = /\s+/y;

function rulesFor(lang: Lang): Rule[] {
  const word: Rule = { re: WORD, k: (w, rest) => (KW[lang].has(w) ? "kw" : LIT.has(w) ? "lit" : /^\s*\(/.test(rest) ? "fn" : "txt") };
  switch (lang) {
    case "js": return [{ re: /\/\/[^\n]*/y, k: "com" }, { re: /\/\*[\s\S]*?(?:\*\/|$)/y, k: "com" }, { re: STR_DQ, k: "str" }, { re: STR_SQ, k: "str" }, { re: /`(?:[^`\\]|\\[\s\S])*`?/y, k: "str" }, { re: NUM, k: "num" }, word, { re: OP, k: "op" }];
    case "json": return [{ re: /"(?:[^"\\\n]|\\.)*"(?=\s*:)/y, k: "key" }, { re: STR_DQ, k: "str" }, { re: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y, k: "num" }, { re: /\b(?:true|false|null)\b/y, k: "lit" }, { re: /\/\/[^\n]*/y, k: "com" }, { re: OP, k: "op" }];
    case "bash": return [{ re: /#[^\n]*/y, k: "com" }, { re: STR_DQ, k: "str" }, { re: STR_SQ, k: "str" }, { re: /\$\{[^}\n]*\}?|\$[\w@#?*!$-]/y, k: "var" }, { re: /--?[A-Za-z][\w-]*/y, k: "key" }, { re: NUM, k: "num" }, word, { re: OP, k: "op" }];
    case "ps": return [{ re: /<#[\s\S]*?(?:#>|$)/y, k: "com" }, { re: /#[^\n]*/y, k: "com" }, { re: /"(?:[^"`\n]|`.)*"?/y, k: "str" }, { re: /'(?:[^'\n]|'')*'?/y, k: "str" }, { re: /\$(?:true|false|null)\b/iy, k: "lit" }, { re: /\$\{[^}\n]*\}?|\$[\w:]+/y, k: "var" }, { re: /\b[A-Z][a-z]+-[A-Z][A-Za-z]+\b/y, k: "fn" }, { re: /-[A-Za-z][\w]*/y, k: "key" }, { re: NUM, k: "num" }, { re: WORD, k: (w, rest) => (KW.ps.has(w.toLowerCase()) ? "kw" : /^\s*\(/.test(rest) ? "fn" : "txt") }, { re: OP, k: "op" }];
    case "py": return [{ re: /#[^\n]*/y, k: "com" }, { re: /(?:[rRbBuUfF]{1,2})?(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$))/y, k: "str" }, { re: /[rRbBuUfF]{1,2}(?=["'])/y, k: "str" }, { re: STR_DQ, k: "str" }, { re: STR_SQ, k: "str" }, { re: /@[\w.]+/y, k: "fn" }, { re: NUM, k: "num" }, word, { re: OP, k: "op" }];
  }
}

/** Giới hạn để không làm đơ khung khi mô hình trả về khối code khổng lồ: quá ngưỡng thì để chữ thường. */
export const MAX_HIGHLIGHT = 20_000;

export function tokenize(code: string, lang: string): Tok[] {
  const l = langOf(lang);
  if (!l || code.length > MAX_HIGHLIGHT) return code ? [{ k: "txt", v: code }] : [];
  const rules = rulesFor(l);
  const out: Tok[] = [];
  const push = (k: TokKind, v: string) => { const last = out[out.length - 1]; if (last && last.k === k) last.v += v; else out.push({ k, v }); };
  let i = 0;
  outer: while (i < code.length) {
    SPACE.lastIndex = i;
    const sp = SPACE.exec(code);
    if (sp) { push("txt", sp[0]); i += sp[0].length; continue; }
    for (const r of rules) {
      r.re.lastIndex = i;
      const m = r.re.exec(code);
      if (m && m[0].length > 0) {
        push(typeof r.k === "function" ? r.k(m[0], code.slice(i + m[0].length, i + m[0].length + 40)) : r.k, m[0]);
        i += m[0].length;
        continue outer;
      }
    }
    push("txt", code[i]!);
    i++;
  }
  return out;
}

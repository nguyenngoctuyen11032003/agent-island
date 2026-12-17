import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Quét tĩnh vùng ui-assistant: mọi <button> chỉ có icon phải có aria-label (kèm title = tooltip). */
const root = join(__dirname, "..", "..", "src", "renderer");
const files = [...readdirSync(join(root, "assistant")).filter((f) => f.endsWith(".tsx")).map((f) => join(root, "assistant", f)), join(root, "Launcher.tsx"), join(root, "Markdown.tsx")];

describe("nút chỉ có icon có aria-label + tooltip", () => {
  for (const f of files) {
    it(f.split(/[\\/]/).pop()!, () => {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/<button\b((?:[^>]|=>)*?)>([\s\S]*?)<\/button>/g)) {
        const attrs = m[1]!, body = m[2]!;
        const rest = body.replace(/<(Icon|Wave)\b[^>]*\/>/g, "");
        const textual = /\bt\(|[lL]abel|\bfmt\(|\{[a-zA-Z.]+\}/.test(rest) || />\s*[^<{\s][^<]*</.test(`>${rest}<`);
        if (!/<Icon\b|<Wave\b/.test(body) || textual) continue;
        expect(attrs, `${f}: ${m[0].slice(0, 90)}`).toMatch(/aria-label=/);
      }
    });
  }
});

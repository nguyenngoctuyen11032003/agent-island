// Bộ quét tĩnh chỗ ghi log trong src/main: tìm lời gọi log/console có nội suy trường mang nội dung người dùng.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(__dirname, "..", "..");
const LOG_CALL = /(?:console\.\w+|\blog|\.log|\blogSink|lg\.write|\.write\("(?:info|warn|error)")\s*\(/;
// Trường mang nội dung người dùng; msg.text/e.message của lỗi hệ thống không nằm trong danh sách này.
const CONTENT = /(?:\$\{|\+\s*)[\w.?!()]*\.(?:body|preview|command|prompt|content|clipboard|snippet|transcript)\b|(?:\$\{|\+\s*)(?:body|preview|command|prompt|transcript)\b/;

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}

export const isRiskyLogLine = (line: string): boolean => LOG_CALL.test(line) && CONTENT.test(line);

export function scanMainLogSites(): string[] {
  const hits: string[] = [];
  for (const f of walk(join(ROOT, "src", "main"))) {
    readFileSync(f, "utf8").split(/\r?\n/).forEach((line, i) => {
      if (isRiskyLogLine(line)) hits.push(`${relative(ROOT, f).replace(/\\/g, "/")}:${i + 1}: ${line.trim().slice(0, 140)}`);
    });
  }
  return hits;
}

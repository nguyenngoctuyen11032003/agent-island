import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const read = (rel: string): string => readFileSync(join(ROOT, rel), "utf8");

/** Đọc một khối `key:` cấp cao của YAML phẳng (đủ cho electron-builder.yml): các dòng thụt vào dạng `tên: giá trị`, bỏ comment. */
export function yamlBlock(text: string, key: string): Record<string, string> {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^${key}:\\s*$`).test(l));
  if (start < 0) return {};
  const out: Record<string, string> = {};
  for (const l of lines.slice(start + 1)) {
    if (/^\S/.test(l)) break;
    const m = /^\s+([A-Za-z0-9_]+):\s*([^#\s][^#]*?)\s*(#.*)?$/.exec(l);
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}

/** Danh sách bước (`- name:`/`- uses:`/`- run:`) của một job trong workflow, theo văn bản. */
export function jobText(workflow: string, job: string): string {
  const m = new RegExp(`^  ${job}:\\s*$`, "m").exec(workflow);
  if (!m) return "";
  const rest = workflow.slice(m.index + m[0].length);
  const next = /^  [A-Za-z0-9_-]+:\s*$/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

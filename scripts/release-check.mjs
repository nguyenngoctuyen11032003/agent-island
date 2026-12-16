#!/usr/bin/env node
// Kiểm tra trước khi phát hành (CI release.yml chạy với tag, ví dụ v0.2.0):
//   node scripts/release-check.mjs v0.2.0
// - tag đúng dạng vX.Y.Z[-pre] và trùng "version" trong package.json
// - có ghi chú phát hành docs/releases/<tag>.md, không rỗng, không còn chỗ trống của mẫu (TODO)
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;

/** Trả về danh sách lỗi (rỗng = đạt). */
export function checkRelease(tag, root = process.cwd()) {
  const errors = [];
  if (!TAG.test(String(tag))) errors.push(`Tag "${tag}" không đúng dạng vX.Y.Z`);
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (`v${pkg.version}` !== tag) errors.push(`Tag ${tag} khác version trong package.json (${pkg.version})`);
  const notes = join(root, "docs", "releases", `${tag}.md`);
  if (!existsSync(notes)) errors.push(`Thiếu ghi chú phát hành ${notes}`);
  else {
    const text = readFileSync(notes, "utf8");
    if (text.trim().length < 20) errors.push(`${notes} gần như rỗng`);
    if (/\bTODO\b/.test(text)) errors.push(`${notes} còn TODO của mẫu`);
  }
  return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const errors = checkRelease(process.argv[2] ?? process.env.GITHUB_REF_NAME ?? "");
  for (const e of errors) console.error(`✗ ${e}`);
  if (errors.length) process.exit(1);
  console.log("✓ tag, version và ghi chú phát hành khớp nhau");
}

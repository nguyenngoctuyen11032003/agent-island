#!/usr/bin/env node
// Kiểm tra chuỗi giao diện (Gói 12, Prompt 16.4): thiếu/thừa khóa vi↔en, chuỗi rỗng, biến {x} lệch, khối plural hỏng, quên dịch,
// chuỗi viết cứng trong JSX, và tệp ngôn ngữ thêm bằng JSON. Không thêm phụ thuộc: dùng vite (đã có) để nạp các tệp TypeScript.
//
//   node scripts/i18n-check.mjs                      # kiểm mọi từ điển (mã thoát 1 nếu có lỗi)
//   node scripts/i18n-check.mjs --hardcoded          # thêm: quét chuỗi viết cứng trong .tsx, so với tests/i18n/hardcoded-baseline.json
//   node scripts/i18n-check.mjs --hardcoded --write-baseline   # ghi lại mức nền (CHỈ được giảm; xem tests/i18n)
//   node scripts/i18n-check.mjs --plural             # liệt kê chuỗi en nghi thiếu số nhiều ("{n} items")
//   node scripts/i18n-check.mjs --locale fr.json     # kiểm tệp ngôn ngữ thêm bằng JSON so với bộ gốc
//   node scripts/i18n-check.mjs --template [tệp]     # xuất khung dịch (khóa → bản en) để dịch sang ngôn ngữ mới
//   thêm --json để in kết quả dạng JSON; --warn để in cả cảnh báo
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : undefined; };

function* walk(dir, ext) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== "node_modules") yield* walk(p, ext); } else if (ext.some((e) => p.endsWith(e))) yield p;
  }
}
const rel = (p) => relative(ROOT, p).split("\\").join("/");

const server = await createServer({ root: ROOT, configFile: false, appType: "custom", logLevel: "silent", server: { middlewareMode: true, hmr: false, watch: null }, esbuild: { jsx: "automatic" }, optimizeDeps: { noDiscovery: true, include: [] } });
let exit = 0;
try {
  const load = (p) => server.ssrLoadModule("/" + rel(p));
  const check = await load(join(ROOT, "src/renderer/i18n/check.ts"));
  const main = await load(join(ROOT, "src/renderer/i18n.ts"));

  // Mọi tệp có từ điển { vi, en }: tệp tên i18n* và tệp có "vi: {" ở đầu dòng.
  const files = [...walk(join(ROOT, "src/renderer"), [".ts"])].filter((p) => /i18n/i.test(p) || /^\s*vi:\s*\{/m.test(readFileSync(p, "utf8")));
  const problems = [];
  let dicts = 0, keys = 0;
  const extra = {};
  const seen = new Set(); // cùng một từ điển có thể được export nhiều tên (default + dict)
  for (const f of files) {
    let mod;
    try { mod = await load(f); } catch (e) { problems.push({ sev: "error", where: rel(f), key: "", kind: "load", detail: String(e.message ?? e).split("\n")[0] }); continue; }
    for (const { name, dict } of check.dictsOfModule(mod)) {
      if (seen.has(dict)) continue;
      seen.add(dict);
      dicts++; keys += Object.keys(dict.vi).length;
      problems.push(...check.checkDict(`${rel(f)}#${name}`, dict));
      if (rel(f) === "src/renderer/onboarding/i18n.ts" && name === "default") extra.onboarding = dict;
    }
  }
  for (const [ns, d] of Object.entries(main.NAMESPACES)) problems.push(...check.dotKeyProblems(`NAMESPACES.${ns}`, d));
  const coreDict = { vi: main.CORE.vi, en: main.CORE.en };
  const base = check.flatBaseOf(coreDict, main.NAMESPACES, extra);

  if (flag("template")) {
    const strings = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v.en]));
    const out = JSON.stringify({ meta: { code: "xx", name: "Tên ngôn ngữ", tag: "xx-XX" }, strings }, null, 2) + "\n";
    const to = opt("template");
    if (to) { writeFileSync(to, out); console.log(`Đã ghi khung dịch ${Object.keys(strings).length} chuỗi → ${to}`); } else process.stdout.write(out);
    process.exit(0);
  }

  if (opt("locale")) problems.push(...check.checkLocaleFile(JSON.parse(readFileSync(resolve(opt("locale")), "utf8")), base));

  const hard = [];
  if (flag("hardcoded")) {
    const BASE_FILE = join(ROOT, "tests/i18n/hardcoded-baseline.json");
    const baseline = flag("write-baseline") ? { files: {} } : JSON.parse(readFileSync(BASE_FILE, "utf8"));
    const per = {};
    for (const f of walk(join(ROOT, "src/renderer"), [".tsx"])) {
      const hits = check.scanHardcoded(readFileSync(f, "utf8"));
      if (hits.length) per[rel(f)] = hits;
    }
    if (flag("write-baseline")) {
      writeFileSync(BASE_FILE, JSON.stringify({ note: "Số chuỗi viết cứng (văn bản/aria-label/title/placeholder) còn được phép mỗi tệp .tsx. CHỈ được giảm: sửa tệp rồi chạy lại --write-baseline.", files: Object.fromEntries(Object.entries(per).map(([f, h]) => [f, h.length]).sort()) }, null, 2) + "\n");
      console.log(`Đã ghi ${BASE_FILE}`);
    }
    for (const [f, hits] of Object.entries(per)) {
      const allowed = baseline.files[f] ?? 0;
      hard.push({ file: f, count: hits.length, allowed, hits });
      if (hits.length > allowed) problems.push({ sev: "error", where: f, key: "", kind: "hardcoded", detail: `${hits.length} chuỗi viết cứng (cho phép ${allowed}): ${hits.slice(0, 3).map((h) => `dòng ${h.line} ${JSON.stringify(h.text)}`).join("; ")}` });
    }
  }

  const sus = flag("plural") ? check.pluralSuspects(Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v.en]))) : [];

  const errors = problems.filter((p) => p.sev === "error"), warns = problems.filter((p) => p.sev === "warn");
  if (flag("json")) console.log(JSON.stringify({ dicts, keys, errors, warns, hardcoded: hard.map((h) => ({ file: h.file, count: h.count, allowed: h.allowed })), pluralSuspects: sus }, null, 2));
  else {
    for (const p of errors) console.log(`LỖI  ${p.where} [${p.key}] ${p.kind}: ${p.detail}`);
    if (flag("warn")) for (const p of warns) console.log(`cảnh báo  ${p.where} [${p.key}] ${p.kind}: ${p.detail}`);
    for (const s of sus) console.log(`số nhiều?  ${s.key}: ${s.text}`);
    console.log(`\n${dicts} từ điển, ${keys} khóa vi: ${errors.length} lỗi, ${warns.length} cảnh báo${flag("hardcoded") ? `, ${hard.reduce((a, h) => a + h.count, 0)} chuỗi viết cứng trong ${hard.length} tệp` : ""}.`);
  }
  exit = errors.length ? 1 : 0;
} catch (e) {
  console.error("Lỗi hạ tầng:", e?.stack ?? e);
  exit = 2;
} finally { await server.close(); }
process.exit(exit);

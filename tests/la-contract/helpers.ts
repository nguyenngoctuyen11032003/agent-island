/**
 * Tiện ích chung của contract test Live Activity API v1 (13.5). Không phụ thuộc mã máy chủ/CLI.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { LaPermission } from "../../src/core/m9-types";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const FIXTURES = join(ROOT, "tests", "la-contract", "fixtures");
export const DOC_API = join(ROOT, "docs", "live-activity-api.md");
export const DOC_INTEGRATIONS = join(ROOT, "docs", "integrations");
export const EXAMPLES = join(ROOT, "examples", "live-activity");
export const M9_TYPES = join(ROOT, "src", "core", "m9-types.ts");

/** Đồng hồ cố định cho mọi phép kiểm. */
export const NOW = 1_700_000_000_000;
export const SOURCE = "contract-plugin";
export const GRANTS_WRITE: LaPermission[] = ["liveActivity.write"];
export const GRANTS_ALL: LaPermission[] = ["liveActivity.write", "actions.callback", "priority.high"];

export const read = (p: string): string => readFileSync(p, "utf8");

/** Mọi tệp (đệ quy), đường dẫn tuyệt đối, theo thứ tự tên. */
export function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}
export const rel = (p: string): string => relative(ROOT, p).split(sep).join("/");

export interface ValidFixture { description: string; grants: LaPermission[]; input: unknown; expect: Record<string, unknown> }
export interface InvalidFixture { description: string; grants: LaPermission[]; input: unknown; code: string; field?: string }

export function loadFixtures<T>(kind: "valid" | "invalid"): Array<{ name: string; file: string; data: T }> {
  const dir = join(FIXTURES, kind);
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => ({ name: f.replace(/\.json$/, ""), file: join(dir, f), data: JSON.parse(read(join(dir, f))) as T }));
}

// ───────────────────────── Khối chú thích trong tài liệu ─────────────────────────
export interface DocBlock { tag: string; json: string; line: number }

/** Trích khối ```json đứng ngay sau dòng `<!-- contract:<tag> -->`. */
export function extractBlocks(md: string): DocBlock[] {
  const out: DocBlock[] = [];
  const re = /<!--\s*contract:([^\s>]+)\s*-->[ \t]*\r?\n```json\r?\n([\s\S]*?)\r?\n```/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md)) !== null) {
    out.push({ tag: m[1] as string, json: m[2] as string, line: md.slice(0, m.index).split("\n").length });
  }
  return out;
}

/** Lấy phần giữa `<!-- contract:<name> -->` và `<!-- /contract:<name> -->`. */
export function section(md: string, name: string): string {
  const open = `<!-- contract:${name} -->`;
  const close = `<!-- /contract:${name} -->`;
  const a = md.indexOf(open);
  const b = md.indexOf(close);
  if (a < 0 || b < 0 || b < a) throw new Error(`Thiếu vùng contract:${name} trong tài liệu`);
  return md.slice(a + open.length, b);
}

/** Các dòng bảng Markdown (bỏ dòng tiêu đề và dòng ngăn cách) → mảng ô đã cắt khoảng trắng. */
export function tableRows(md: string): string[][] {
  const rows = md.split(/\r?\n/).filter((l) => l.trim().startsWith("|"));
  const cells = rows.map((l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim()));
  return cells.filter((r) => !r.every((c) => /^:?-{3,}:?$/.test(c))).slice(1);
}

export const backticked = (s: string): string[] => [...s.matchAll(/`([^`\n]+)`/g)].map((m) => m[1] as string);

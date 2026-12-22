import { closeSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { codexHome } from "./codex-sessions";

/**
 * Tên luồng Codex (như app/extension Codex hiển thị): `$CODEX_HOME/session_index.jsonl`, mỗi dòng
 * `{"id":"<id phiên>","thread_name":"…","updated_at":"…"}` (đã quan sát trên máy thật, 2026-12). Dòng sau ghi đè dòng trước.
 * Chỉ đọc PHẦN CUỐI tệp (tối đa 512 KB) và chỉ đọc lại khi tệp đổi (kích thước/mtime).
 */
const TAIL = 512 * 1024;
let cache: { key: string; names: Map<string, string> } | undefined;

export function parseThreadIndex(text: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const line of text.split("\n")) {
    if (!line.includes("thread_name")) continue;
    try {
      const o = JSON.parse(line) as { id?: unknown; thread_name?: unknown };
      if (typeof o.id === "string" && typeof o.thread_name === "string" && o.thread_name.trim()) names.set(o.id, o.thread_name.trim().slice(0, 80));
    } catch { /* dòng bị cắt ở đầu phần đuôi: bỏ */ }
  }
  return names;
}

export function codexThreadNames(home = codexHome()): Map<string, string> {
  const file = join(home, "session_index.jsonl");
  try {
    const st = statSync(file);
    const key = `${st.size}:${st.mtimeMs}`;
    if (cache?.key === key) return cache.names;
    const len = Math.min(TAIL, st.size);
    const buf = Buffer.alloc(len);
    const fd = openSync(file, "r");
    try { readSync(fd, buf, 0, len, st.size - len); } finally { closeSync(fd); }
    cache = { key, names: parseThreadIndex(buf.toString("utf8")) };
    return cache.names;
  } catch {
    return new Map();
  }
}

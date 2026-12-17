import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AdapterPaths } from "../../src/adapters/agent-adapter";
import { resolveAdapterPaths } from "../../src/adapters/paths";

/** Thư mục home TẠM; mọi test cài đặt chỉ ghi ở đây (không bao giờ ~/.claude, ~/.codex, ~/.gemini, ~/.cursor, ~/.copilot thật). */
export function tempHome(prefix = "adp-"): { home: string; paths: AdapterPaths; cleanup(): void } {
  const home = mkdtempSync(join(tmpdir(), prefix));
  return { home, paths: resolveAdapterPaths(home, {}), cleanup: () => rmSync(home, { recursive: true, force: true }) };
}
export const HOOK_DIR = resolve(__dirname, "../../hook");
export const hookSrc = (name: string) => join(HOOK_DIR, name);
export const mkdirp = (p: string) => mkdirSync(p, { recursive: true });
export const readJson = (f: string) => JSON.parse(readFileSync(f, "utf8"));
export const write = (f: string, s: string) => { mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, s); };
export const backupsOf = (dir: string) => readdirSync(dir).filter((n) => n.endsWith(".agent-island.bak"));
export const leftovers = (dir: string) => readdirSync(dir).filter((n) => n.endsWith(".tmp"));

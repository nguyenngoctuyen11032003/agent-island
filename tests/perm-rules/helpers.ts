import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import type { PermRule } from "../../src/core/agent-types";
import { realFs, type PermFs } from "../../src/main/permrules/fs";

const dirs: string[] = [];
/** Thư mục tạm riêng cho mỗi test (xóa sau test). KHÔNG đụng ~/.claude, ~/.codex, ~/.agent-island. */
export function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "ai-permrules-"));
  dirs.push(d);
  return d;
}
export function useTmpCleanup(): void {
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
}

export const NOW = 1_800_000_000_000;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export function clock(start = NOW) {
  let t = start;
  const now = () => t;
  return Object.assign(now, { set: (v: number) => { t = v; }, advance: (ms: number) => { t += ms; } });
}

export const rule = (over: Partial<PermRule> & { id: string }): PermRule => ({
  createdAt: NOW, scope: { kind: "command", tool: "Bash", command: "npm test", match: "prefix", dir: "C:\\proj\\app" }, expiry: "forever", agent: "claude", uses: 0, by: "island", remindAt: NOW + 30 * DAY, ...over,
});

/** fs thật nhưng cho phép chèn lỗi theo từng thao tác. */
export function faultyFs(fail: Partial<Record<keyof PermFs, (path: string) => boolean>>): PermFs {
  const wrap = <K extends keyof PermFs>(k: K): PermFs[K] => ((...a: unknown[]) => {
    if (fail[k]?.(String(a[0]))) throw Object.assign(new Error(`lỗi giả ${k}`), { code: "EIO" });
    return (realFs[k] as (...x: unknown[]) => unknown)(...a);
  }) as PermFs[K];
  return { readFileSync: wrap("readFileSync"), writeFileSync: wrap("writeFileSync"), appendFileSync: wrap("appendFileSync"), renameSync: wrap("renameSync"), unlinkSync: wrap("unlinkSync"), mkdirSync: wrap("mkdirSync"), existsSync: wrap("existsSync"), statSync: wrap("statSync") };
}

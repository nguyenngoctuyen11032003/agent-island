// Tiện ích dùng chung cho tests/qa/ci: cây thư mục tạm, kho git tạm, bắt console. Không đụng kho thật.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { vi } from "vitest";

/** Hạt giống mặc định cố định cho CI; chạy tay muốn ngẫu nhiên thì đặt QA_SEED. */
export const SEED = 1503;

const made: string[] = [];
export function tmpTree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "agent-island-qa-ci-"));
  made.push(root);
  for (const [rel, text] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  return root;
}
export function cleanTmp(): void {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
}

const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "qa", GIT_AUTHOR_EMAIL: "qa@example.test", GIT_COMMITTER_NAME: "qa", GIT_COMMITTER_EMAIL: "qa@example.test", GIT_CONFIG_GLOBAL: "", GIT_CONFIG_SYSTEM: "" };
export const git = (cwd: string, ...args: string[]): string => execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", env: GIT_ENV, stdio: ["ignore", "pipe", "pipe"] });

/** Kho git tạm có một commit gốc trên nhánh `main`. */
export function tmpRepo(files: Record<string, string>): string {
  const root = tmpTree(files);
  git(root, "init", "-q", "-b", "main");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "gốc");
  return root;
}
export function commitAll(root: string, files: Record<string, string>, msg = "đổi"): void {
  for (const [rel, text] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", msg);
}

/** Chạy `fn` và gom mọi dòng console.log/error/warn thành một chuỗi. */
export function captureConsole<T>(fn: () => T): { result: T; out: string } {
  const lines: string[] = [];
  const spies = (["log", "error", "warn"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(" ")); }));
  try { const result = fn(); return { result, out: lines.join("\n") }; } finally { spies.forEach((s) => s.mockRestore()); }
}

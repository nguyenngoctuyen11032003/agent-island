import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CliSetupEvent } from "../../src/core/provider-types";
import { findBinary } from "../../src/main/providers/binary";
import { realExec } from "../../src/main/providers/cli-base";
import { CliSetup } from "../../src/main/providers/cli-setup";
import { killTree } from "../../src/main/providers/spawn";

/**
 * THẬT, tốn mạng (~500 MB) — chỉ chạy khi AGENT_ISLAND_LIVE_SETUP=1 (mặc định bỏ qua):
 *   AGENT_ISLAND_LIVE_SETUP=1 npx vitest run tests/providers/cli-setup.live.test.ts
 * Cài Claude + Codex chính thức vào thư mục tạm bằng đúng mã của ứng dụng, rồi chạy `--version` của từng cái.
 */
const live = process.env.AGENT_ISLAND_LIVE_SETUP === "1" && process.platform === "win32";

describe.skipIf(!live)("cài CLI thật", () => {
  for (const id of ["claude", "codex"] as const) {
    it(`${id}: tải, kiểm băm, (giải nén), chạy thử, findBinary thấy bản tự cài`, async () => {
      const root = mkdtempSync(join(tmpdir(), "ai-live-"));
      const events: CliSetupEvent[] = [];
      try {
        const s = new CliSetup({
          root, platform: process.platform, arch: process.arch,
          fetch: (url, init) => fetch(url, { signal: init?.signal }),
          locate: async () => null,
          extract: (a, dest, signal) => new Promise<void>((res, rej) => { execFile(join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), ["-xzf", a, "-C", dest, "--strip-components=1"], { windowsHide: true, signal }, (e) => (e ? rej(e) : res())); }),
          run: realExec, spawn, killTree, openExternal: () => undefined, emit: (e) => events.push(e), refresh: () => undefined,
          detect: async (i) => ({ id: i, installed: true, loggedIn: "unknown" }),
        });
        const r = await s.install(id);
        expect(r, JSON.stringify(events.at(-1))).toEqual({ ok: true });
        const bin = await findBinary(id, "", { platform: "win32", arch: process.arch, home: root, env: {}, exists: (p) => require("node:fs").existsSync(p), realpath: (p) => p, where: async () => [], managedRoot: root, listDirs: (d) => { try { return require("node:fs").readdirSync(d); } catch { return []; } } });
        expect(bin?.via).toBe("managed");
        const v = await realExec(bin!.exe, ["--version"], process.env, 30_000);
        console.log(id, v.out.split("\n")[0]);
        expect(v.code).toBe(0);
      } finally { rmSync(root, { recursive: true, force: true }); }
    }, 600_000);
  }
});

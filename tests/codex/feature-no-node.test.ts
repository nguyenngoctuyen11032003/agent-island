import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

// Máy không có Node.js. Cô lập HOME/CODEX_HOME tạm TRƯỚC khi nạp module (paths.ts đọc homedir lúc nạp).
vi.mock("../../src/cli/node-detect", () => ({ findNode: () => null, nodeAvailable: () => false, nodeAvailableCached: () => false }));
const root = mkdtempSync(join(tmpdir(), "codex-nonode-"));
const saved = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME, AGENT_ISLAND_HOME: process.env.AGENT_ISLAND_HOME };
process.env.USERPROFILE = root;
process.env.HOME = root;
process.env.AGENT_ISLAND_HOME = "";
process.env.CODEX_HOME = join(root, ".codex");
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  rmSync(root, { recursive: true, force: true });
});

describe.skipIf(process.platform !== "win32")("trạng thái Codex khi hook đang gọi node mà không có Node.js", () => {
  it("báo needsNode + psAvailable (bấm Cài lại là chuyển sang PowerShell); cài lại rồi thì hết", async () => {
    const { addCodexHooks, codexHookCommand } = await import("../../src/cli/codex-hooks-config");
    const { installCodex } = await import("../../src/cli/codex-cli");
    const f = await import("../../src/main/features/codex");
    const codexDir = join(root, ".codex");
    mkdirSync(codexDir, { recursive: true });
    writeFileSync(join(codexDir, "hooks.json"), JSON.stringify(addCodexHooks({}, codexHookCommand(join(root, ".agent-island", "codex-hook.js"), "win32"), { permissions: true })));
    const before = await f.status(true);
    expect(before).toMatchObject({ node: false, needsNode: true, psAvailable: true, hooks: { state: "on", outdated: true } });
    expect(before.psHook).toBeUndefined();
    installCodex({ permissions: true });
    const after = await f.status(true);
    expect(after).toMatchObject({ node: false, psHook: true, hooks: { state: "on", powershell: true } });
    expect(after.needsNode).toBeUndefined();
  }, 30_000);
});

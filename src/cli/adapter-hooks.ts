import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AdapterHookState, AdapterHooks, AdapterInstallOptions, AdapterPaths } from "../adapters/agent-adapter";
import { codexStatus, installCodex, type CodexPaths } from "./codex-cli";
import { uninstallCodexHooks } from "./codex-hooks-config";
import { findHookSource, syncHook } from "./json-hooks";
import { claudeHookCommand, install, isInstalled, MARK, NODE_MISSING_WARNING, PERMISSION_EVENT, readSettings, uninstall } from "./hooks-config";
import { deployPsHook, isPsCommand } from "./ps-hook";

/**
 * AdapterHooks của Claude Code và Codex: lớp MỎNG bọc trình cài sẵn có (hooks-config.ts, codex-cli.ts), không đổi hành vi.
 * Chỉ khác: đường dẫn tính từ `AdapterPaths` truyền vào (không đọc ~ thật) để test dùng thư mục tạm.
 */

const claudeFile = (p: AdapterPaths) => join(p.claudeDir, "settings.json");
const claudeHookFile = (p: AdapterPaths) => join(p.dataDir, "hook.js");

export const claudeHooks: AdapterHooks = {
  install(opts: AdapterInstallOptions) {
    const p = opts.paths;
    const file = claudeFile(p);
    const before = existsSync(file) ? readFileSync(file, "utf8") : null;
    readSettings(file); // JSON hỏng → ném lỗi trước khi chép gì
    const target = claudeHookFile(p);
    const source = opts.hookSource ?? findHookSource("hook.js", "AGENT_ISLAND_HOOK");
    syncHook(source, target);
    const platform = opts.platform ?? process.platform;
    if (platform === "win32") deployPsHook(source, p.dataDir);
    const r = install(file, target, opts.permissions, opts.hasNode, { platform });
    const after = existsSync(file) ? readFileSync(file, "utf8") : null;
    return { changed: before !== after, backup: r.backup, ...(r.warning ? { warning: r.warning } : {}) };
  },
  uninstall(p: AdapterPaths) {
    const r = uninstall(claudeFile(p));
    return { changed: r.changed, backup: r.backup };
  },
  state(p: AdapterPaths, platform: NodeJS.Platform = process.platform): AdapterHookState {
    try {
      const { data } = readSettings(claudeFile(p));
      if (!isInstalled(data)) return { installed: false, permissions: false };
      const groups = (data.hooks ?? {}) as Record<string, Array<{ hooks?: Array<{ command?: unknown }> }>>;
      const ours = (ev: string) => (groups[ev] ?? []).flatMap((g) => (Array.isArray(g?.hooks) ? g.hooks : [])).filter((h) => typeof h?.command === "string" && (h.command as string).toLowerCase().includes(MARK)) as Array<{ command: string }>;
      const all = Object.keys(groups).flatMap(ours);
      const expected = [claudeHookCommand(claudeHookFile(p), "node")];
      if (platform === "win32") expected.push(claudeHookCommand(claudeHookFile(p), "powershell"));
      const outdated = all.some((h) => !expected.includes(h.command));
      const powershell = all.length > 0 && all.every((h) => isPsCommand(h.command));
      return { installed: all.length > 0, permissions: ours(PERMISSION_EVENT).length > 0, ...(outdated ? { outdated: true } : {}), ...(powershell ? { powershell: true } : {}) };
    } catch (e) {
      return { installed: false, permissions: false, error: (e as Error).message };
    }
  },
};

const codexPaths = (p: AdapterPaths): CodexPaths => ({ codexDir: p.codexDir, hooksFile: join(p.codexDir, "hooks.json"), dataDir: p.dataDir });

export const codexHooks: AdapterHooks = {
  install(opts: AdapterInstallOptions) {
    const r = installCodex({ permissions: opts.permissions, paths: codexPaths(opts.paths), source: opts.hookSource, platform: opts.platform, hasNode: opts.hasNode });
    return { changed: r.changed, backup: r.backup, ...(r.nodeMissing ? { warning: NODE_MISSING_WARNING } : {}) };
  },
  uninstall(p: AdapterPaths) {
    return uninstallCodexHooks(codexPaths(p).hooksFile);
  },
  state(p: AdapterPaths, platform: NodeJS.Platform = process.platform): AdapterHookState {
    const s = codexStatus(codexPaths(p), platform);
    return { installed: s.state === "on", permissions: s.permissions, ...(s.outdated || s.state === "partial" ? { outdated: true } : {}), ...(s.powershell ? { powershell: true } : {}), ...(s.error ? { error: s.error } : {}) };
  },
};

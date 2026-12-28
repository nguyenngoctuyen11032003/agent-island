import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { codexHome } from "../adapters/codex-sessions";
import { DATA_DIR } from "../main/paths";
import { codexHookCommand, CodexHooksError, codexHooksStatus, installCodexHooks, uninstallCodexHooks, type CodexHooksStatus } from "./codex-hooks-config";
import { nodeAvailable } from "./node-detect";
import { deployPsHook, PS_HOOK_NAME, psHookUsable } from "./ps-hook";

/**
 * Cài/gỡ hook Codex — dùng chung cho lệnh CLI (`install-codex`, `uninstall-codex`) và trang Cài đặt › Codex.
 * Không có Node.js (Windows) thì lệnh trỏ tới hook.ps1. Hook được chép vào ~/.agent-island/codex-hook.js: đường dẫn ổn định (Codex tin cậy hook theo nội dung lệnh)
 * và chứa "agent-island" để gỡ đúng mục của mình.
 */

export class NoCodexError extends CodexHooksError {}

export const HOOK_NAME = "codex-hook.js";

/** Tìm hook/codex-hook.js trong dự án (dist/main/{cli,main/features} → …/hook) hoặc trong resources khi đã đóng gói. */
export function codexHookSource(): string {
  const res = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    process.env.AGENT_ISLAND_CODEX_HOOK,
    resolve(__dirname, "../../hook", HOOK_NAME), // chạy từ src/ (test, ts-node)
    resolve(__dirname, "../../../hook", HOOK_NAME),
    resolve(__dirname, "../../../../hook", HOOK_NAME),
    res && join(res, "hook", HOOK_NAME),
  ].filter((c): c is string => !!c);
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error(`Không tìm thấy hook/${HOOK_NAME}`);
  return found;
}

export interface CodexPaths { codexDir: string; hooksFile: string; dataDir: string }
export const defaultPaths = (): CodexPaths => { const d = codexHome(); return { codexDir: d, hooksFile: join(d, "hooks.json"), dataDir: DATA_DIR }; };
export const installedHook = (p: CodexPaths) => join(p.dataDir, HOOK_NAME);

/** Chép hook nếu chưa có hoặc khác nội dung. true = đã chép. */
export function syncHookFile(source: string, target: string): boolean {
  try { if (existsSync(target) && statSync(target).size === statSync(source).size && readFileSync(target).equals(readFileSync(source))) return false; } catch { /* chép lại */ }
  mkdirSync(resolve(target, ".."), { recursive: true });
  copyFileSync(source, target);
  return true;
}

export interface CodexInstallResult { changed: boolean; backup: string | null; hookFile: string; nodeMissing: boolean }

export function installCodex(opts: { permissions: boolean; paths?: CodexPaths; source?: string; platform?: NodeJS.Platform; hasNode?: () => boolean }): CodexInstallResult {
  const p = opts.paths ?? defaultPaths();
  if (!existsSync(p.codexDir)) throw new NoCodexError(`Không thấy thư mục Codex (${p.codexDir}). Hãy cài và chạy Codex một lần trước.`);
  const target = installedHook(p);
  const source = opts.source ?? codexHookSource();
  syncHookFile(source, target);
  const platform = opts.platform ?? process.platform;
  // Windows: chép sẵn hook.ps1 (dùng khi không có Node.js, và để sửa được ngay nếu sau này Node bị gỡ).
  if (platform === "win32") deployPsHook(source, p.dataDir);
  const node = (opts.hasNode ?? nodeAvailable)();
  const ps1 = join(p.dataDir, PS_HOOK_NAME);
  const usePs = !node && psHookUsable(ps1, platform);
  const hookFile = usePs ? ps1 : target;
  const r = installCodexHooks(p.hooksFile, hookFile, { permissions: opts.permissions, platform });
  return { ...r, hookFile, nodeMissing: !node && !usePs };
}

export function uninstallCodex(paths: CodexPaths = defaultPaths()): { changed: boolean; backup: string | null } {
  return uninstallCodexHooks(paths.hooksFile);
}

export function codexStatus(paths: CodexPaths = defaultPaths(), platform: NodeJS.Platform = process.platform): CodexHooksStatus {
  const expected = [codexHookCommand(installedHook(paths), platform)];
  if (platform === "win32") expected.push(codexHookCommand(join(paths.dataDir, PS_HOOK_NAME), platform));
  return codexHooksStatus(paths.hooksFile, paths.codexDir, expected);
}

export const CODEX_CLI_HELP = `  install-codex [--permissions]   thêm hook vào $CODEX_HOME/hooks.json (mặc định ~/.codex; có sao lưu, giữ hook sẵn có)
  uninstall-codex                 gỡ đúng các mục Agent Island khỏi hooks.json của Codex`;

/**
 * Lệnh con cho cli/index.ts. Trả mã thoát, hoặc null nếu không phải lệnh Codex (để index.ts xử lý tiếp).
 * Người tích hợp: trong main() của cli/index.ts, gọi `const code = runCodexCli(cmd, rest); if (code !== null) { process.exitCode = code; return; }`.
 */
export function runCodexCli(cmd: string | undefined, args: string[], io: { log(m: string): void; error(m: string): void } = console, paths?: CodexPaths): number | null {
  if (cmd !== "install-codex" && cmd !== "uninstall-codex") return null;
  const p = paths ?? defaultPaths();
  try {
    if (cmd === "install-codex") {
      const r = installCodex({ permissions: args.includes("--permissions"), paths: p });
      io.log([
        r.changed ? `Đã cài hook Codex vào ${p.hooksFile}` : `Hook Codex đã có sẵn trong ${p.hooksFile} (không đổi gì).`,
        r.backup ? `Sao lưu: ${r.backup}` : "",
        "Mở Codex, gõ /hooks và tin cậy hook của Agent Island (chỉ một lần).",
        r.nodeMissing ? "⚠ Không tìm thấy Node.js trên PATH: hook sẽ không chạy. Cài Node.js 20+ rồi chạy lại." : "",
        r.hookFile.endsWith(PS_HOOK_NAME) ? "Không tìm thấy Node.js: hook chạy bằng PowerShell có sẵn của Windows." : "",
      ].filter(Boolean).join("\n"));
    } else {
      const r = uninstallCodex(p);
      io.log(r.changed ? `Đã gỡ hook Agent Island khỏi ${p.hooksFile}.\nSao lưu: ${r.backup}` : "Không có hook Agent Island trong hooks.json của Codex.");
    }
    return 0;
  } catch (e) {
    io.error((e instanceof CodexHooksError ? "Lỗi: " : "Lỗi không mong đợi: ") + (e as Error).message);
    return 1;
  }
}

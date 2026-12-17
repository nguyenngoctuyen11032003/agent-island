import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { AdapterHookState, AdapterHooks, AdapterInstallOptions, AdapterInstallResult, AdapterPaths } from "../adapters/agent-adapter";
import { addOurs, HookConfigError, ourEntries, readJsonObject, uninstallFromFile, writeIfChanged, type HookToAdd, type JsonHookSpec, type JsonObject, type Shape } from "./hook-json";
import { nodeAvailable, NODE_MISSING_WARNING } from "./hooks-config";

/**
 * Trình cài hook dùng chung cho các agent có file cấu hình JSON (Gemini, Cursor, Copilot).
 * Mỗi agent chỉ khai báo `JsonAgentSpec`; mọi thao tác ghi đi qua hook-json.ts (sao lưu, nguyên tử, chịu BOM/JSON hỏng).
 * KHÔNG tạo thư mục cấu hình của công cụ khác: thiếu thư mục = công cụ chưa cài → báo lỗi rõ ràng.
 */

export interface JsonAgentSpec {
  /** Tên file hook đã chép vào dataDir; chứa "agent-island" để nhận diện/gỡ chính xác dù dataDir bị đổi. */
  hookFileName: string;
  /** Tên file nguồn trong thư mục hook/ của dự án. */
  hookSourceName: string;
  /** Biến môi trường (tùy chọn) trỏ thẳng tới file hook nguồn — dùng cho test/gói đặc biệt. */
  hookSourceEnv?: string;
  /** Tên trong câu lỗi: "settings.json của Gemini CLI". */
  label: string;
  missingDirMessage: string;
  shape: Shape;
  configDir(p: AdapterPaths): string;
  configFile(p: AdapterPaths): string;
  /** Khóa nền cho file mới (vd { version: 1 }). */
  base?: JsonObject;
  /** Xóa file khi sau khi gỡ chỉ còn các khóa này (file do Agent Island tạo). */
  deleteWhenEmpty?: readonly string[];
  isOurs(entry: unknown): boolean;
  /** Mục cần cài cho từng sự kiện. `permissions` = thêm hook xin quyền. */
  entries(hookJs: string, platform: NodeJS.Platform, permissions: boolean): HookToAdd[];
  /** Sự kiện xin quyền (nếu agent có); thiếu = agent không có hook xin quyền. */
  permissionEvent?: string;
}

/** Tìm hook/<tên> trong dự án (chạy từ src/, dist/main/cli, …) hoặc trong resources khi đã đóng gói. */
export function findHookSource(name: string, envVar?: string): string {
  const res = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    envVar ? process.env[envVar] : undefined,
    resolve(__dirname, "../../hook", name),
    resolve(__dirname, "../../../hook", name),
    resolve(__dirname, "../../../../hook", name),
    res && join(res, "hook", name),
  ].filter((c): c is string => !!c);
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error(`Không tìm thấy hook/${name}`);
  return found;
}

/** Chép hook nếu chưa có hoặc khác nội dung. true = đã chép. */
export function syncHook(source: string, target: string): boolean {
  try { if (existsSync(target) && statSync(target).size === statSync(source).size && readFileSync(target).equals(readFileSync(source))) return false; } catch { /* chép lại */ }
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  return true;
}

/** Lệnh chạy hook bằng node (đường dẫn trong ngoặc kép: có dấu cách/\ trên Windows đều ổn). */
export const nodeCommand = (hookJs: string, args = ""): string => `node "${hookJs.replace(/"/g, "")}"${args ? ` ${args}` : ""}`;

const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };

export function createJsonHooks(spec: JsonAgentSpec): AdapterHooks {
  const j: JsonHookSpec = { shape: spec.shape, isOurs: spec.isOurs };
  const installedHook = (p: AdapterPaths) => join(p.dataDir, spec.hookFileName);

  return {
    install(opts: AdapterInstallOptions): AdapterInstallResult {
      const p = opts.paths;
      if (!isDir(spec.configDir(p))) throw new HookConfigError(spec.missingDirMessage);
      const file = spec.configFile(p);
      const { data, raw } = readJsonObject(file, spec.label); // hỏng → ném lỗi TRƯỚC khi chép bất kỳ thứ gì
      const target = installedHook(p);
      syncHook(opts.hookSource ?? findHookSource(spec.hookSourceName, spec.hookSourceEnv), target);
      const next = addOurs(data, j, spec.entries(target, opts.platform ?? process.platform, opts.permissions && !!spec.permissionEvent), spec.base, spec.label);
      const r = writeIfChanged(file, raw, data, next);
      const warning = (opts.hasNode ?? nodeAvailable)() ? undefined : NODE_MISSING_WARNING;
      return { ...r, ...(warning ? { warning } : {}) };
    },

    uninstall(p: AdapterPaths) {
      return uninstallFromFile(spec.configFile(p), j, spec.label, spec.deleteWhenEmpty);
    },

    state(p: AdapterPaths, platform: NodeJS.Platform = process.platform): AdapterHookState {
      if (!isDir(spec.configDir(p))) return { installed: false, permissions: false };
      try {
        const { data } = readJsonObject(spec.configFile(p), spec.label);
        const ours = ourEntries(data, j, spec.label);
        if (ours.length === 0) return { installed: false, permissions: false };
        const expected = spec.entries(installedHook(p), platform, !!spec.permissionEvent);
        const need = expected.filter((e) => e.event !== spec.permissionEvent);
        const has = (ev: string) => ours.some((o) => o.event === ev);
        const installed = need.every((e) => has(e.event));
        const permissions = !!spec.permissionEvent && has(spec.permissionEvent);
        const outdated = ours.some((o) => { const e = expected.find((x) => x.event === o.event); return !e || JSON.stringify(e.entry) !== JSON.stringify(o.entry); });
        return { installed, permissions, ...(outdated ? { outdated: true } : {}) };
      } catch (e) {
        return { installed: false, permissions: false, error: (e as Error).message };
      }
    },
  };
}

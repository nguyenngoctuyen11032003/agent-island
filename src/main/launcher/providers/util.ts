import { basename, extname } from "node:path";
import type { ActionResult, LauncherDeps } from "../types";

export const msg = (vi: boolean, viText: string, enText: string) => (vi ? viText : enText);

/** shell.openPath trả "" khi thành công, ngược lại là thông báo lỗi. */
export async function openPathResult(deps: LauncherDeps, path: string): Promise<ActionResult> {
  const err = await deps.openPath(path);
  return err ? { ok: false, message: String(err).slice(0, 200) } : { ok: true };
}

export const toResult = (r: ActionResult | void | undefined): ActionResult => (r && typeof r === "object" ? r : { ok: true });

export const fileLabel = (p: string) => basename(p);
export const extOf = (p: string) => extname(p).toLowerCase();

/** "…\Documents\Hồ sơ" → hai cấp thư mục cuối, gọn để làm dòng phụ. */
export const tailDir = (p: string) => p.split(/[\\/]/).slice(-3, -1).join("\\") || p;

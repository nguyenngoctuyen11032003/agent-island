/**
 * Đích của lời nhờ "mở X" trong trò chuyện: ứng dụng (tập ĐÓNG: bảng dựng sẵn của Windows + lối tắt Start Menu) hoặc tệp/thư mục trong chỉ mục.
 *
 * Ứng dụng đi bằng NHÃN (`app:<nhãn>`), không bằng đường dẫn: đích thật của nó là lối tắt .lnk, mà luật chung của trợ lý là không mở tệp
 * thực thi/lối tắt. Trước đây hai điều này gặp nhau nên "mở Chrome" luôn bị chính trợ lý chặn. Nhãn được tra lại trong tập đóng ngay trước khi mở.
 */
import { spawn } from "node:child_process";
import { shell } from "electron";
import { isShellLikeApp, matchApp, type AppCandidate } from "../../core/app-match";
import { isBlockedOpenPath } from "../../core/actions";
import { findApp } from "../cu/apps";
import { searchEntries, type Entry } from "../launcher-index";
import { launcherIndex } from "./context";
import { voiceApps } from "./voice-apps";

const APP = "app:";
export const appLabelOf = (target: string): string | null => (target.startsWith(APP) ? target.slice(APP.length) : null);

/** Thuần (test được). Tên khớp chắc với ứng dụng → ứng dụng; có tệp khớp → tệp; cuối cùng mới tới ứng dụng khớp vừa. */
export function pickOpenTarget(query: string, apps: readonly AppCandidate[], files: readonly Entry[]): string | undefined {
  const usable = apps.filter((a) => !isShellLikeApp(a.label));
  const m = matchApp(query, usable, { generic: true });
  if (m?.confidence === "high") return APP + m.app.label;
  const file = searchEntries(files, query, { limit: 5 }).find((f) => !isBlockedOpenPath(f.path));
  return file?.path ?? (m ? APP + m.app.label : undefined);
}
export const openTargetFor = (query: string): string | undefined => pickOpenTarget(query, voiceApps(), launcherIndex.files);

/** Mở ứng dụng theo nhãn: tra lại trong tập đóng, không nhận đường dẫn hay lệnh; ứng dụng dòng lệnh/hệ thống thì không mở. */
export async function openAppByLabel(label: string): Promise<boolean> {
  const hit = voiceApps().find((a) => a.label === label);
  if (!hit || isShellLikeApp(hit.label)) return false;
  const m = findApp(hit.label, launcherIndex.apps);
  if (!m) return false;
  if (m.kind === "shortcut") return !(await shell.openPath(m.path));
  return new Promise((resolve) => {
    const c = spawn(m.exe, [...(m.args ?? [])], { detached: true, stdio: "ignore", windowsHide: false });
    c.once("error", () => resolve(false));
    c.once("spawn", () => { c.unref(); resolve(true); });
  });
}

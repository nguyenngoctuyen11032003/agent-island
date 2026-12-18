import { app } from "electron";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { decideFirstRun, parseMarker, type FirstRunDecision, type FirstRunMarker } from "../core/first-run";
import { writeJsonAtomic } from "./safe-fs";

/**
 * Dấu "lần chạy đầu" của hồ sơ app (core/first-run.ts): `<userData>/first-run.json`. userData = %APPDATA%\Agent Island của bản cài
 * (hoặc --user-data-dir khi thử), KHÁC `~/.agent-island` (dữ liệu có thể sống lâu hơn bản cài). Chỉ chứa trạng thái + thời điểm + phiên bản.
 */
export const firstRunFile = (): string => join(app.getPath("userData"), "first-run.json");

/** Quy tắc theo hồ sơ chỉ bật ở bản đóng gói (hoặc khi thử bằng AGENT_ISLAND_FIRST_RUN=1); chạy từ mã nguồn giữ quy tắc cũ (chỉ theo config). */
export const firstRunEnforced = (): boolean => app.isPackaged || process.env.AGENT_ISLAND_FIRST_RUN === "1";

export function readFirstRunMarker(file = firstRunFile()): FirstRunMarker | undefined {
  try { return parseMarker(JSON.parse(readFileSync(file, "utf8"))); } catch { return undefined; }
}

export function writeFirstRunMarker(state: FirstRunMarker["state"], file = firstRunFile()): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const m: FirstRunMarker = { v: 1, state, at: Date.now(), version: app.getVersion() };
    writeJsonAtomic(file, m, { space: 2, backup: false });
  } catch { /* không ghi được dấu thì lần sau mở hướng dẫn lại: an toàn hơn là bỏ lỡ */ }
}

/** Quyết định cho lần khởi động này (không ghi gì). */
export function firstRunDecision(configOnboarded: boolean): FirstRunDecision {
  return decideFirstRun({ marker: readFirstRunMarker(), configOnboarded, enforce: firstRunEnforced() });
}

/** Hướng dẫn đã xong / thoát / đóng cửa sổ: hồ sơ này không bị mở lại nữa (cài đè, cập nhật, mở lại máy). Chỉ ghi khi đang áp dụng quy tắc theo hồ sơ. */
export function markFirstRunDone(): void {
  if (!firstRunEnforced()) return;
  if (readFirstRunMarker()?.state === "done") return;
  writeFirstRunMarker("done");
}

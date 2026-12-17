/** Hành động của giao diện lời nhắc tách khỏi React để test được bằng cầu IPC giả. */
import { appLabel } from "../../core/rmd-apps";
import type { ParseResult } from "../../core/rmd-parse";
import { formatWhen, type RmdLang, type Zone } from "../../core/rmd-time";
import type { RmdApi } from "./api";
import type { Tr } from "./i18n";
import { previewOf, type Preview } from "./model";

export interface UiCtx { now: number; zone: Zone; lang: RmdLang; t: Tr }

export type SubmitOutcome =
  | { kind: "added"; message: string }
  | { kind: "confirm"; preview: Preview }
  | { kind: "error"; message: string }
  | { kind: "skip" };

/**
 * Đặt nhắc từ câu đã gõ. `confirmed`: người dùng đã xem bản xem trước "cần kiểm tra" và bấm xác nhận.
 * Chưa xác nhận mà main đòi xác nhận → trả về bản xem trước để hiện lại (không lưu).
 */
export async function submitText(api: RmdApi, rawText: string, confirmed: boolean, ui: UiCtx): Promise<SubmitOutcome> {
  const text = rawText.trim();
  if (!text) return { kind: "skip" };
  try {
    const res = await api.add(text, { confirm: confirmed });
    if (res.ok) {
      const r = res.reminder;
      const when = r.trigger.kind === "time" ? formatWhen(r.trigger.at, ui.now, ui.zone, ui.lang) : ui.t("onApp", { app: appLabel(r.trigger.app) });
      return { kind: "added", message: ui.t("added", { when }) };
    }
    if (res.code === "needs-confirm" && res.parsed) return { kind: "confirm", preview: previewOf(res.parsed, ui.now, ui.zone, ui.lang, ui.t) };
    return { kind: "error", message: res.message[ui.lang] };
  } catch {
    return { kind: "error", message: ui.t("addFail") };
  }
}

/** Phân tích để xem trước; lỗi IPC → thẻ lỗi chung (không ném). */
export async function loadPreview(api: RmdApi, text: string, ui: UiCtx): Promise<Preview> {
  try {
    const r: ParseResult = await api.parse(text);
    return previewOf(r, ui.now, ui.zone, ui.lang, ui.t);
  } catch {
    return { ok: false, title: ui.t("parseFailTitle"), message: ui.t("addFail") };
  }
}

/** Lưu cài đặt; trả false khi onSettings ném lỗi hoặc Promise bị từ chối. */
export async function saveSetting(onSettings: (patch: never) => void | Promise<void>, patch: unknown): Promise<boolean> {
  try { await (onSettings as (p: unknown) => void | Promise<void>)(patch); return true; } catch { return false; }
}

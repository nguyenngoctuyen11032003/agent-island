// Logic thuần của trang Khắc phục sự cố (không React, không IPC): ghép câu từ Finding, tông màu, tóm tắt, định dạng giờ.
import { LEVEL_RANK, TROUBLE_IDS, type CheckResult, type Finding, type Level, type TroubleId } from "../../core/trouble-model";
import type { Tone } from "../design";
import type { Tp, Vars } from "./i18n";

export const toneOfLevel = (l: Level): Tone => (l === "bad" ? "danger" : l === "warn" ? "warning" : l === "ok" ? "success" : "neutral");
export const iconOfLevel = (l: Level): string => (l === "bad" ? "error" : l === "warn" ? "warn" : l === "ok" ? "tick" : "info");

/** Tham số hiển thị: tên khóa phím tắt, trạng thái nguồn và "?" (app không rõ) được dịch; còn lại giữ nguyên. */
export function paramsFor(f: Finding, t: Tp): Vars {
  const out: Vars = {};
  for (const [k, v] of Object.entries(f.params ?? {})) {
    if ((k === "key" || k === "a" || k === "b") && typeof v === "string") out[k] = t(`key_${v}`);
    else if (k === "status" && typeof v === "string") out[k] = t(`s_${v}`);
    else if (k === "exe" && v === "?") out[k] = t("unknownApp");
    else out[k] = v;
  }
  return out;
}

export const findingText = (f: Finding, t: Tp): string => t(`f_${f.code}`, paramsFor(f, t));
/** Cách sửa; chuỗi rỗng nếu mã này không có (mức ok/info thường không có). */
export function findingHow(f: Finding, t: Tp): string {
  const k = `x_${f.code}`;
  const s = t(k, paramsFor(f, t));
  return s === k ? "" : s;
}

export interface Summary { checked: number; bad: number; warn: number }
export function summarize(results: ReadonlyArray<CheckResult | undefined>): Summary {
  let checked = 0, bad = 0, warn = 0;
  for (const r of results) {
    if (!r) continue;
    checked++;
    for (const f of r.findings) { if (f.level === "bad") bad++; else if (f.level === "warn") warn++; }
  }
  return { checked, bad, warn };
}

/** Phát hiện tệ nhất đứng trước; cùng mức giữ thứ tự gốc. */
export const sortFindings = (fs: readonly Finding[]): Finding[] => fs.map((f, i) => ({ f, i })).sort((a, b) => LEVEL_RANK[b.f.level] - LEVEL_RANK[a.f.level] || a.i - b.i).map((x) => x.f);

export function formatTime(at: number, vi: boolean): string {
  if (!Number.isFinite(at)) return "--:--:--";
  try { return new Intl.DateTimeFormat(vi ? "vi-VN" : "en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(at)); }
  catch { return "--:--:--"; }
}

export const ALL_IDS: readonly TroubleId[] = TROUBLE_IDS;

/** Chạy lần lượt từng mục (không song song); dừng ngay khi `keepGoing()` trả false (trang đã đóng). Lỗi của một mục không chặn mục sau. */
export async function runSequential(ids: readonly TroubleId[], runOne: (id: TroubleId) => Promise<void>, keepGoing: () => boolean = () => true): Promise<number> {
  let n = 0;
  for (const id of ids) {
    if (!keepGoing()) break;
    try { await runOne(id); } catch { /* mục lỗi đã tự báo */ }
    n++;
  }
  return n;
}

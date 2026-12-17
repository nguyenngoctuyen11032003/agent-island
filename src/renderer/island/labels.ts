import { useContext } from "react";
import { LangContext, type Lang } from "../i18n";

/**
 * Chuỗi giao diện của khối island-views (vi + en, `en` bắt buộc đủ khóa của `vi`). Tự chứa để không đụng i18n.ts dùng chung;
 * người tích hợp có thể chuyển sang namespace `island` trong i18n.ts (xem NOTES/island-views.md).
 * Tham số dạng `{text}` / `{n}`.
 */
const vi = {
  bubblesGroup: "Hai hoạt động đang diễn ra",
  openActivity: "Mở {text}",
  swapActivity: "Đưa {text} lên làm hoạt động chính",
  chipOpen: "Mở {text}",
  chipMore: "Còn {n} hoạt động khác",
  primary: "Chính",
  secondary: "Phụ",
} as const;
export type IvLabelKey = keyof typeof vi;
const en: Record<IvLabelKey, string> = {
  bubblesGroup: "Two activities in progress",
  openActivity: "Open {text}",
  swapActivity: "Make {text} the main activity",
  chipOpen: "Open {text}",
  chipMore: "{n} more activities",
  primary: "Main",
  secondary: "Secondary",
};
export const IV_STRINGS: { vi: Record<IvLabelKey, string>; en: Record<IvLabelKey, string> } = { vi, en };
export type IvLabels = Record<IvLabelKey, string>;

/** Thay `{tên}` bằng giá trị; tham số thiếu giữ nguyên. */
export function fmt(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

export const ivLabels = (lang: Lang): IvLabels => IV_STRINGS[lang] ?? IV_STRINGS.vi;
/** Chuỗi theo ngôn ngữ hiện tại (LangContext của App); `override` để ghi đè từng khóa. */
export function useIvLabels(override?: Partial<IvLabels>): IvLabels {
  const lang = useContext(LangContext);
  return override ? { ...ivLabels(lang), ...override } : ivLabels(lang);
}

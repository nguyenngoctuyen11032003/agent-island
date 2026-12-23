import { useContext, useMemo } from "react";
import dict from "../i18n/profiles";
import { LangContext, type Lang } from "../i18n";

export type ProfKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
/** Hàm tra chuỗi "profiles"; các hàm thuần trong model.ts nhận kiểu này để test không cần React. */
export type Tp = (k: ProfKey, vars?: Vars) => string;

/** Chèn biến {n}, {name}… vào chuỗi. Biến thiếu giữ nguyên chỗ trống. */
export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra theo khóa động (nhãn chính sách, mã bằng chứng…): thiếu → null để chỗ gọi có phương án dự phòng. */
export function tpMaybe(lang: Lang, k: string, vars?: Vars): string | null {
  const s = (dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k];
  return s === undefined ? null : fmt(s, vars);
}

/** Tra chuỗi thẳng từ dict: chạy được ngoài React và trước khi người tích hợp đăng ký namespace vào i18n.ts. */
export function makeTp(lang: Lang): Tp {
  return (k, vars) => tpMaybe(lang, k, vars) ?? k;
}

/**
 * Tên hồ sơ để hiển thị: hồ sơ dựng sẵn chưa đổi tên thì dịch theo ngôn ngữ giao diện; tên người dùng tự đặt giữ nguyên.
 * main chỉ biết tên tiếng Việt gốc (core/profile-detect.ts), khớp với các khóa `bi_<id>`.
 */
export function profileName(p: { id: string; name: string }, t: Tp): string {
  const own = tpMaybe("vi", `bi_${p.id}`);
  return own !== null && p.name === own ? t(`bi_${p.id}` as ProfKey) : p.name;
}

export function useTp(): { lang: Lang; t: Tp } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTp(lang), [lang]);
  return { lang, t };
}

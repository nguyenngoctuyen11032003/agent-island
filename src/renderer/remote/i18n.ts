import dict from "../i18n/remote";
import { type Lang } from "../i18n";

export type RemoteKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tr = (k: RemoteKey, vars?: Vars) => string;

/** Chèn biến {n}, {name}… vào chuỗi. Biến thiếu giữ nguyên chỗ trống. */
export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Tra thẳng từ dict (chạy được ngoài React và trước khi người tích hợp đăng ký namespace "remote" vào i18n.ts). */
export function makeTr(lang: Lang): Tr {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}


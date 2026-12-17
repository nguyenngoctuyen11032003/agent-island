import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../../i18n";
import { defineNs } from "../../i18n/define";

/** Chuỗi riêng của tích hợp Linear (vi + en). Tự chứa. */
export const dict = defineNs({
  vi: {
    title: "Linear",
    intro: "Hiện số việc Linear được giao cho bạn và việc sắp đến hạn trên island. Chỉ đọc: không tạo hay sửa việc.",
    enabled: "Bật tích hợp Linear",
    enabledDesc: "Mặc định tắt. Cần bật cả Live Activity API thì mới chạy.",
    poll: "Chu kỳ làm mới",
    pollDesc: "Từ {min} đến {max} phút.",
    pollUnit: "{n} phút",
    token: "Khóa API cá nhân",
    tokenDesc: "Tạo ở Linear, mục cài đặt bảo mật, phần khóa API cá nhân. Nếu được, chỉ cấp quyền đọc. Khóa được gửi nguyên văn, không có tiền tố Bearer.",
    tokenPh: "Dán khóa API (không hiện lại sau khi lưu)",
    tokenSave: "Lưu khóa",
    tokenClear: "Xóa khóa",
    tokenSaved: "Đã lưu khóa, mã hóa bằng Windows.",
    tokenNone: "Chưa có khóa.",
    tokenChecking: "Đang kiểm tra khóa đã lưu…",
    tokenSaveFail: "Không lưu được khóa. Kho bí mật của Windows có thể không dùng được.",
    tokenClearFail: "Không xóa được khóa.",
    safety: "Chỉ kết nối tới api.linear.app, bằng khóa của bạn. Chỉ đọc. Dùng khóa có quyền tối thiểu (chỉ đọc). Tiêu đề việc được đánh dấu riêng tư và không ghi vào nhật ký.",
  },
  en: {
    title: "Linear",
    intro: "Shows the Linear issues assigned to you and those coming due on the island. Read-only: it never creates or edits issues.",
    enabled: "Turn on the Linear integration",
    enabledDesc: "Off by default. It only runs when the Live Activity API is on too.",
    poll: "Refresh interval",
    pollDesc: "From {min} to {max} minutes.",
    pollUnit: "{n} min",
    token: "Personal API key",
    tokenDesc: "Create it in Linear's security settings under personal API keys. If possible, grant read access only. The key is sent as-is, without a Bearer prefix.",
    tokenPh: "Paste the API key (never shown again after saving)",
    tokenSave: "Save key",
    tokenClear: "Remove key",
    tokenSaved: "Key saved, encrypted with Windows.",
    tokenNone: "No key yet.",
    tokenChecking: "Checking the saved key…",
    tokenSaveFail: "Could not save the key. The Windows secret store may be unavailable.",
    tokenClearFail: "Could not remove the key.",
    safety: "It only connects to api.linear.app, using your key. Read-only. Use a key with minimal (read-only) permissions. Issue titles are marked private and never written to logs.",
  },
});

export type LinearKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tl = (k: LinearKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
export function makeTl(lang: Lang): Tl {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}
export function useLt(): { lang: Lang; t: Tl } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTl(lang), [lang]);
  return { lang, t };
}

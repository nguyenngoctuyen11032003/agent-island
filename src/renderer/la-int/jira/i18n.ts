import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../../i18n";
import { defineNs } from "../../i18n/define";

/** Chuỗi riêng của tích hợp Jira (vi + en). Tự chứa: không cần đăng ký vào i18n.ts chung. Biến {n}… chèn bằng fmt. */
export const dict = defineNs({
  vi: {
    title: "Jira",
    intro: "Hiện số việc Jira được giao cho bạn và việc sắp đến hạn trên island. Chỉ đọc: không tạo hay sửa việc.",
    enabled: "Bật tích hợp Jira",
    enabledDesc: "Mặc định tắt. Cần bật cả Live Activity API thì mới chạy.",
    baseUrl: "Địa chỉ Jira",
    baseUrlDesc: "Ví dụ https://ten-cua-ban.atlassian.net. Bắt buộc https.",
    baseUrlPh: "https://ten-cua-ban.atlassian.net",
    baseUrlErr: "Địa chỉ phải bắt đầu bằng https:// và không kèm tên hay mật khẩu.",
    email: "Email tài khoản Atlassian",
    emailDesc: "Dùng cùng API token để đăng nhập chỉ đọc.",
    emailPh: "ban@congty.com",
    jql: "Truy vấn JQL",
    jqlDesc: "Quyết định việc nào được hiện. Nên chỉ lấy việc của bạn.",
    jqlWarn: "Lưu ý: JQL sai hoặc quá rộng sẽ bị Jira từ chối hoặc hiện việc không phải của bạn. Truy vấn chỉ có ORDER BY (không có điều kiện) bị Jira từ chối.",
    poll: "Chu kỳ làm mới",
    pollDesc: "Từ {min} đến {max} phút.",
    pollUnit: "{n} phút",
    token: "API token",
    tokenDesc: "Tạo ở trang quản lý API token của tài khoản Atlassian. Dùng token có quyền tối thiểu (chỉ đọc).",
    tokenPh: "Dán API token (không hiện lại sau khi lưu)",
    tokenSave: "Lưu token",
    tokenClear: "Xóa token",
    tokenSaved: "Đã lưu token, mã hóa bằng Windows.",
    tokenNone: "Chưa có token.",
    tokenChecking: "Đang kiểm tra token đã lưu…",
    tokenSaveFail: "Không lưu được token. Kho bí mật của Windows có thể không dùng được.",
    tokenClearFail: "Không xóa được token.",
    safety: "Chỉ kết nối tới địa chỉ bạn nhập, bằng token của bạn. Chỉ đọc. Dùng token có quyền tối thiểu (chỉ đọc). Tiêu đề việc được đánh dấu riêng tư và không ghi vào nhật ký.",
  },
  en: {
    title: "Jira",
    intro: "Shows the Jira issues assigned to you and those coming due on the island. Read-only: it never creates or edits issues.",
    enabled: "Turn on the Jira integration",
    enabledDesc: "Off by default. It only runs when the Live Activity API is on too.",
    baseUrl: "Jira address",
    baseUrlDesc: "For example https://your-team.atlassian.net. https is required.",
    baseUrlPh: "https://your-team.atlassian.net",
    baseUrlErr: "The address must start with https:// and must not include a user name or password.",
    email: "Atlassian account email",
    emailDesc: "Used with the API token for read-only sign-in.",
    emailPh: "you@company.com",
    jql: "JQL query",
    jqlDesc: "Decides which issues show up. Keep it to your own issues.",
    jqlWarn: "Note: a wrong or very broad JQL is rejected by Jira or shows issues that are not yours. A query with only ORDER BY (no condition) is rejected by Jira.",
    poll: "Refresh interval",
    pollDesc: "From {min} to {max} minutes.",
    pollUnit: "{n} min",
    token: "API token",
    tokenDesc: "Create it on your Atlassian account's API token page. Use a token with minimal (read-only) permissions.",
    tokenPh: "Paste the API token (never shown again after saving)",
    tokenSave: "Save token",
    tokenClear: "Remove token",
    tokenSaved: "Token saved, encrypted with Windows.",
    tokenNone: "No token yet.",
    tokenChecking: "Checking the saved token…",
    tokenSaveFail: "Could not save the token. The Windows secret store may be unavailable.",
    tokenClearFail: "Could not remove the token.",
    safety: "It only connects to the address you enter, using your token. Read-only. Use a token with minimal (read-only) permissions. Issue titles are marked private and never written to logs.",
  },
});

export type JiraKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tl = (k: JiraKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
/** Tra thẳng từ dict: chạy được ngoài React và trước khi namespace được đăng ký vào i18n chung. */
export function makeTl(lang: Lang): Tl {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}
export function useJt(): { lang: Lang; t: Tl } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTl(lang), [lang]);
  return { lang, t };
}

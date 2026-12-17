import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../../i18n";
import { defineNs } from "../../i18n/define";

/** Chuỗi riêng của cài đặt tích hợp CI (vi + en). Tự chứa: không cần đăng ký vào i18n.ts chung. */
export const dict = defineNs({
  vi: {
    title: "CI: GitHub Actions và GitLab",
    intro: "Hiện tiến độ và kết quả build trên island khi GitHub hoặc GitLab gửi webhook. Mặc định tắt.",
    enabled: "Bật tích hợp CI",
    enabledDesc: "Nhận webhook ở cổng Live Activity trên 127.0.0.1.",
    github: "GitHub Actions",
    githubDesc: "Sự kiện workflow_run.",
    gitlab: "GitLab",
    gitlabDesc: "Sự kiện Pipeline.",
    portOff: "Cổng Live Activity đang tắt nên chưa nhận được webhook. Bật nó trong Cài đặt Live Activity.",
    webhookUrl: "Địa chỉ webhook",
    secretGithub: "Bí mật webhook GitHub",
    secretGitlab: "Token webhook GitLab",
    secretDesc: "Dùng chuỗi ngẫu nhiên dài, nhập cùng giá trị ở GitHub/GitLab. Lưu mã hóa bằng Windows.",
    secretPlaceholder: "Nhập để lưu hoặc thay",
    secretSaved: "Đã lưu",
    secretMissing: "Chưa lưu: mọi webhook sẽ bị từ chối",
    secretChecking: "Đang kiểm tra…",
    save: "Lưu",
    clear: "Xóa",
    saveMsg: "Đã lưu bí mật. Giá trị không hiển thị lại.",
    clearMsg: "Đã xóa bí mật.",
    errorMsg: "Không lưu được. Thử lại.",
    emptyMsg: "Hãy nhập giá trị (tối đa 200 ký tự).",
    howTitle: "Cách nối",
    how1: "GitHub: Settings, Webhooks, Add webhook. Content type application/json, dán địa chỉ và bí mật ở trên, chọn Workflow runs.",
    how2: "GitLab: Settings, Webhooks. Dán địa chỉ, nhập Secret token, chọn Pipeline events.",
    how3: "GitHub và GitLab trên internet không gọi được 127.0.0.1. Dùng bộ chuyển tiếp cục bộ của bạn, hoặc runner tự lưu trữ gọi curl tới địa chỉ này.",
    how4: "Chưa lưu bí mật thì mọi webhook bị từ chối. Chỉ lấy tên repo, workflow, nhánh và kết quả, không lấy thông điệp commit hay email.",
  },
  en: {
    title: "CI: GitHub Actions and GitLab",
    intro: "Show build progress and results on the island when GitHub or GitLab sends a webhook. Off by default.",
    enabled: "Enable CI integration",
    enabledDesc: "Receives webhooks on the Live Activity port, bound to 127.0.0.1.",
    github: "GitHub Actions",
    githubDesc: "workflow_run events.",
    gitlab: "GitLab",
    gitlabDesc: "Pipeline events.",
    portOff: "The Live Activity port is off, so webhooks cannot arrive yet. Turn it on in Live Activity settings.",
    webhookUrl: "Webhook URL",
    secretGithub: "GitHub webhook secret",
    secretGitlab: "GitLab webhook token",
    secretDesc: "Use a long random string and enter the same value in GitHub/GitLab. Stored encrypted by Windows.",
    secretPlaceholder: "Type to save or replace",
    secretSaved: "Saved",
    secretMissing: "Not saved: every webhook will be rejected",
    secretChecking: "Checking…",
    save: "Save",
    clear: "Remove",
    saveMsg: "Secret saved. The value is never shown again.",
    clearMsg: "Secret removed.",
    errorMsg: "Could not save. Try again.",
    emptyMsg: "Enter a value (up to 200 characters).",
    howTitle: "How to connect",
    how1: "GitHub: Settings, Webhooks, Add webhook. Content type application/json, paste the URL and secret above, select Workflow runs.",
    how2: "GitLab: Settings, Webhooks. Paste the URL, enter the Secret token, select Pipeline events.",
    how3: "GitHub and GitLab on the internet cannot reach 127.0.0.1. Use your own local relay, or a self-hosted runner that calls curl on this URL.",
    how4: "Until a secret is saved every webhook is rejected. Only the repo name, workflow, branch and result are used, never commit messages or emails.",
  },
});

export type LicKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tl = (k: LicKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
/** Tra thẳng từ dict: chạy được ngoài React. */
export function makeTl(lang: Lang): Tl {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}
export function useLic(): { lang: Lang; t: Tl } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTl(lang), [lang]);
  return { lang, t };
}

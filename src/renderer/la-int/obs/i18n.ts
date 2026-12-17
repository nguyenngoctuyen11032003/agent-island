import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../../i18n";
import { defineNs } from "../../i18n/define";

/** Chuỗi riêng của cài đặt tích hợp OBS (vi + en), tự chứa. Biến {n}… chèn bằng fmt. */
export const dict = defineNs({
  vi: {
    title: "OBS Studio",
    intro: "Hiện trạng thái đang ghi hình hoặc phát trực tiếp của OBS lên island (obs-websocket v5). Mặc định tắt.",
    enabled: "Bật tích hợp OBS",
    enabledDesc: "Chỉ hoạt động khi Live Activity API đang bật.",
    needLa: "Live Activity API đang tắt nên tích hợp này chưa chạy. Bật ở mục Live Activity.",
    host: "Máy chạy OBS",
    hostDesc: "Tên máy hoặc địa chỉ IP, thường là 127.0.0.1.",
    hostInvalid: "Tên máy hoặc IP không hợp lệ: chỉ dùng chữ, số, dấu chấm và gạch ngang.",
    port: "Cổng",
    portDesc: "Mặc định 4455 (OBS: Tools › WebSocket Server Settings).",
    portInvalid: "Cổng phải là số từ 1 đến 65535.",
    password: "Mật khẩu obs-websocket",
    passwordHint: "Để trống nếu OBS không đặt mật khẩu. Mật khẩu được mã hóa bằng Windows và không bao giờ hiển thị lại.",
    save: "Lưu mật khẩu",
    clear: "Xóa mật khẩu",
    saved: "Đã lưu mật khẩu",
    notSaved: "Chưa lưu mật khẩu",
    failed: "Không lưu được. Thử lại.",
    safety: "Chỉ kết nối tới địa chỉ bạn nhập, chỉ đọc trạng thái. Island không điều khiển OBS.",
  },
  en: {
    title: "OBS Studio",
    intro: "Shows OBS recording or live-streaming status on the island (obs-websocket v5). Off by default.",
    enabled: "Turn on the OBS integration",
    enabledDesc: "Only works while the Live Activity API is on.",
    needLa: "The Live Activity API is off, so this integration is not running. Turn it on in the Live Activity section.",
    host: "Machine running OBS",
    hostDesc: "Host name or IP address, usually 127.0.0.1.",
    hostInvalid: "Invalid host name or IP: use only letters, digits, dots and hyphens.",
    port: "Port",
    portDesc: "Default 4455 (OBS: Tools > WebSocket Server Settings).",
    portInvalid: "The port must be a number from 1 to 65535.",
    password: "obs-websocket password",
    passwordHint: "Leave empty if OBS has no password. The password is encrypted with Windows and is never shown again.",
    save: "Save password",
    clear: "Remove password",
    saved: "Password saved",
    notSaved: "No password saved",
    failed: "Could not save. Try again.",
    safety: "Connects only to the address you enter and only reads status. The island never controls OBS.",
  },
});

export type OtKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tl = (k: OtKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
export function makeTl(lang: Lang): Tl {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}
export function useOt(): { lang: Lang; t: Tl } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTl(lang), [lang]);
  return { lang, t };
}

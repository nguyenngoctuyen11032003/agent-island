import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../../i18n";
import { defineNs } from "../../i18n/define";

/** Chuỗi riêng của cài đặt tích hợp Tải xuống (vi + en). Tự chứa. */
export const dict = defineNs({
  vi: {
    title: "Theo dõi tải xuống",
    intro: "Hiện tệp đang tải ở thư mục tải xuống và báo khi xong. Mặc định tắt.",
    enabled: "Bật theo dõi tải xuống",
    enabledDesc: "Chỉ lắng nghe sự kiện của một thư mục, không quét ổ đĩa.",
    portOff: "Cổng Live Activity đang tắt nên chưa hiện được gì. Bật nó trong Cài đặt Live Activity.",
    dir: "Thư mục theo dõi",
    dirDesc: "Để trống để dùng thư mục Downloads của bạn. Chỉ một thư mục, không gồm thư mục con.",
    dirPlaceholder: "Mặc định: thư mục Downloads",
    dirInvalid: "Cần đường dẫn đầy đủ, ví dụ C:\\Users\\Ban\\Downloads.",
    note1: "Nhận diện tệp .crdownload, .part, .download, .opdownload và .tmp. Tối đa 5 mục cùng lúc, phần dư gộp thành một dòng.",
    note2: "Tên tệp được coi là riêng tư: bị ẩn khi bạn chia sẻ màn hình.",
    note3: "Tải đã chạy từ trước khi bật sẽ được nhận ở lần ghi tiếp theo của tệp.",
  },
  en: {
    title: "Download tracking",
    intro: "Show files being downloaded in your downloads folder and tell you when they finish. Off by default.",
    enabled: "Enable download tracking",
    enabledDesc: "Only listens for events in one folder; it never scans the disk.",
    portOff: "The Live Activity port is off, so nothing can be shown yet. Turn it on in Live Activity settings.",
    dir: "Watched folder",
    dirDesc: "Leave empty to use your Downloads folder. One folder only, subfolders are not included.",
    dirPlaceholder: "Default: your Downloads folder",
    dirInvalid: "A full path is required, for example C:\\Users\\You\\Downloads.",
    note1: "Recognizes .crdownload, .part, .download, .opdownload and .tmp files. Up to 5 items at once, the rest are merged into one line.",
    note2: "File names are treated as private: hidden when you share your screen.",
    note3: "A download that started before you turned this on is picked up at the file's next write.",
  },
});

export type LidKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tl = (k: LidKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
export function makeTl(lang: Lang): Tl {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}
export function useLid(): { lang: Lang; t: Tl } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTl(lang), [lang]);
  return { lang, t };
}

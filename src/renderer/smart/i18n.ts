import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../i18n";
import { defineNs } from "../i18n/define";

/** Chuỗi riêng của "Island thông minh" (vi + en), tự chứa; người tích hợp có thể đưa vào i18n chung sau. */
export const dict = defineNs({
  vi: {
    title: "Island thông minh",
    intro: "Island tự đổi cách hiển thị theo bạn đang làm gì: ẩn khỏi ảnh chụp, thu thành orb khi chơi game hoặc khi trợ lý đang trao đổi.",
    enabled: "Bật Island thông minh",
    enabledDesc: "Tắt thì mọi quy tắc dưới đây ngừng hoạt động và không chạy tiến trình nền nào của tính năng này.",
    capture: "Ẩn khỏi ảnh chụp và quay màn hình",
    captureDesc: "Island vẫn hiện với bạn nhưng không lọt vào ảnh khi bạn chụp (Print Screen, Win+Shift+S, Snipping Tool, Game Bar, ShareX…) hoặc quay (OBS và các phần mềm quay). Cần Windows 10 bản 2004 trở lên.",
    captureKeys: "Nhận biết phím chụp màn hình",
    captureKeysDesc: "Một tiến trình nhỏ chỉ nhận ra Print Screen, Win+Shift+S, Win+Alt+Print Screen, Win+G và Win+Alt+R để che ngay trước khi ảnh được chụp. Không ghi lại hay gửi đi bất kỳ phím nào. Tắt thì chỉ nhận biết qua phần mềm chụp/quay đang chạy (chậm hơn vài giây).",
    captureAction: "Khi phát hiện chụp/quay",
    actionProtect: "Chỉ ẩn khỏi ảnh",
    actionHide: "Ẩn hẳn island",
    captureActionAria: "Cách xử lý khi phát hiện chụp hoặc quay màn hình",
    game: "Thu thành orb khi chơi game",
    gameDesc: "Island thu thành hình tròn nhỏ khi hồ sơ Chơi game đang chạy; bấm vào orb để mở lại.",
    assistant: "Thu thành orb khi trợ lý đang trao đổi mà island bỏ ghim",
    assistantDesc: "Trợ lý vẫn nghe và nói như bình thường; island chỉ còn hình tròn nhỏ gợn theo giọng.",
    statusActive: "Đang ẩn island khỏi ảnh chụp vì: {list}",
    statusKeys: "Nhận biết phím chụp: đang chạy",
    statusIdle: "Chưa phát hiện chụp hay quay màn hình.",
    overridesTitle: "Ghi đè theo ứng dụng",
    overridesDesc: "Chọn cách island xử lý riêng khi một ứng dụng đang ở phía trước.",
    overridesEmpty: "Chưa có ghi đè nào. Mọi ứng dụng dùng quy tắc chung ở trên.",
    modeNormal: "Bình thường",
    modeOrb: "Orb",
    modeHidden: "Ẩn",
    modeAria: "Chế độ island khi {app} ở phía trước",
    remove: "Xóa ghi đè của {app}",
    addLabel: "Thêm ứng dụng",
    addPlaceholder: "Tên tiến trình, ví dụ code",
    addAria: "Tên tiến trình ứng dụng cần thêm",
    addButton: "Thêm",
    recentLabel: "Ứng dụng bạn vừa dùng",
    overridesHint: "Bình thường: không bao giờ thu nhỏ hay ẩn vì ứng dụng này, kể cả khi bị nhận nhầm là game hay phần mềm quay. Orb: luôn thu thành orb. Ẩn: ẩn island hẳn.",
    privacy: "Mọi thứ chạy tại máy. Chỉ đọc tên ứng dụng đang dùng và tên các phần mềm quay/chụp đã biết; không gửi gì ra mạng.",
  },
  en: {
    title: "Smart island",
    intro: "The island adapts to what you are doing: it hides from screenshots, and shrinks to an orb while you game or while the assistant is talking.",
    enabled: "Enable Smart island",
    enabledDesc: "When off, every rule below stops and none of this feature's background processes run.",
    capture: "Hide from screenshots and screen recordings",
    captureDesc: "The island stays visible to you but does not appear when you capture (Print Screen, Win+Shift+S, Snipping Tool, Game Bar, ShareX…) or record (OBS and other recorders). Needs Windows 10 version 2004 or later.",
    captureKeys: "Detect screenshot keys",
    captureKeysDesc: "A tiny process that only recognises Print Screen, Win+Shift+S, Win+Alt+Print Screen, Win+G and Win+Alt+R so it can hide the island just before the capture. It never records or sends any key. When off, detection relies on capture/recording apps being open (a few seconds slower).",
    captureAction: "When a capture or recording is detected",
    actionProtect: "Hide from the image only",
    actionHide: "Hide the island completely",
    captureActionAria: "What to do when a screenshot or recording is detected",
    game: "Shrink to an orb while gaming",
    gameDesc: "The island becomes a small circle while the Gaming profile is active; click the orb to reopen it.",
    assistant: "Shrink to an orb while the assistant is talking and the island is unpinned",
    assistantDesc: "The assistant keeps listening and speaking as usual; the island becomes a small circle that ripples with the voice.",
    statusActive: "Hiding the island from captures because: {list}",
    statusKeys: "Screenshot key detection: running",
    statusIdle: "No screenshot or recording detected.",
    overridesTitle: "Per-app overrides",
    overridesDesc: "Choose how the island behaves while a specific app is in front.",
    overridesEmpty: "No overrides yet. Every app follows the general rules above.",
    modeNormal: "Normal",
    modeOrb: "Orb",
    modeHidden: "Hidden",
    modeAria: "Island mode while {app} is in front",
    remove: "Remove override for {app}",
    addLabel: "Add an app",
    addPlaceholder: "Process name, for example code",
    addAria: "Process name of the app to add",
    addButton: "Add",
    recentLabel: "Apps you used recently",
    overridesHint: "Normal: never shrink or hide for this app, even if it is mistaken for a game or recorder. Orb: always shrink to an orb. Hidden: hide the island completely.",
    privacy: "Everything runs on your PC. Only the foreground app name and the names of known capture/recording apps are read; nothing is sent over the network.",
  },
});

export type StKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tl = (k: StKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
export function makeTl(lang: Lang): Tl {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}
export function useSt(): { lang: Lang; t: Tl } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeTl(lang), [lang]);
  return { lang, t };
}

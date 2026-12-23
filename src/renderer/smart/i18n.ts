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
    capture: "Tự ẩn khi phát hiện đang chụp hoặc quay",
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
    fsTitle: "Ẩn khi ứng dụng khác toàn màn hình",
    fsDesc: "Mặc định island LUÔN hiện, kể cả khi bạn xem YouTube hay video toàn màn hình. Chỉ bật nếu bạn muốn island tự ẩn khi game hoặc trình chiếu chiếm cả màn hình.",
    fsAvoid: "Ẩn island khi ứng dụng khác toàn màn hình",
    fsAvoidDesc: "Mặc định tắt. Bật thì island tạm ẩn trên màn hình có ứng dụng toàn màn hình và hiện lại khi bạn thoát (trợ lý đang nói thì island thu thành orb, không ẩn).",
    fsMedia: "Cả trình duyệt và trình phát video",
    fsMediaDesc: "Mặc định tắt: xem YouTube (F11 hoặc nút toàn màn hình), VLC, PotPlayer… island vẫn hiện. Bật thì các ứng dụng này cũng làm island ẩn.",
    fsExceptions: "Ứng dụng không bao giờ làm island ẩn",
    fsExceptionsDesc: "Tên tiến trình cách nhau bởi dấu phẩy, ví dụ: obs64, hades. Những ứng dụng này toàn màn hình thì island vẫn hiện.",
    fsExceptionsAria: "Danh sách ứng dụng không làm island ẩn khi toàn màn hình",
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
    capture: "Hide automatically while a capture or recording is detected",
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
    fsTitle: "Hide when another app is full screen",
    fsDesc: "By default the island ALWAYS stays visible, even when you watch YouTube or a video full screen. Turn this on only if you want the island to hide while a game or a presentation covers the screen.",
    fsAvoid: "Hide the island when another app is full screen",
    fsAvoidDesc: "Off by default. When on, the island hides on the screen that has a full-screen app and comes back when you leave (while the assistant is talking it shrinks to an orb instead of hiding).",
    fsMedia: "Browsers and video players too",
    fsMediaDesc: "Off by default: while you watch YouTube (F11 or its full-screen button), VLC, PotPlayer… the island stays visible. Turn on to let these apps hide it too.",
    fsExceptions: "Apps that never hide the island",
    fsExceptionsDesc: "Process names separated by commas, e.g. obs64, hades. The island stays visible when these go full screen.",
    fsExceptionsAria: "Apps that do not hide the island in full screen",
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

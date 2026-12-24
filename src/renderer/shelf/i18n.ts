import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../i18n";

/** Chuỗi riêng của vùng Shelf M8 (vi + en), tiền tố khóa viết liền. Biến {n}… chèn bằng fmt. Tự chứa: không chạm i18n.ts chung. */
export const dict = {
  vi: {
    addFiles: "Thêm tệp…",
    addFilesTip: "Chọn tệp để thêm vào kệ (thay cho kéo-thả)",
    paste: "Dán",
    pasteTip: "Dán tệp, ảnh chụp màn hình hoặc đoạn chữ đang chép (Ctrl+V)",
    pasteHint: "hoặc bấm vào đây rồi nhấn Ctrl+V",
    pasteEmpty: "Bộ nhớ tạm không có tệp, ảnh hay chữ để dán.",
    addMode: "Chế độ thêm",
    modePath: "Giữ đường dẫn",
    modeCopy: "Sao chép",
    modePathDesc: "Chỉ nhớ vị trí tệp, không tốn dung lượng.",
    modeCopyDesc: "Giữ một bản sao tạm, tự dọn sau một thời gian. Tệp gốc không bao giờ bị xóa.",
    badgePath: "Đường dẫn",
    badgeCopy: "Bản sao",
    toCopy: "Chuyển sang sao chép",
    toPath: "Chuyển sang giữ đường dẫn",
    modeBtn: "{mode}: {name}. {action}",
    expiresIn: "tự dọn sau {t}",
    inMin: "{n} phút",
    inHour: "{n} giờ",
    total: "{n} mục · {size}",
    clearConfirm: "Xóa hết và cả bản sao?",
    totalCopied: "{n} mục · {size} · bản sao {copied}",
    sizeHidden: "{n} mục",
    noteDir: "Thư mục chỉ giữ đường dẫn, không sao chép.",
    noteTooLarge: "Tệp lớn hơn giới hạn sao chép nên chỉ giữ đường dẫn.",
    noteBudget: "Bản sao đã đầy hạn mức nên chỉ giữ đường dẫn.",
    noteUnc: "Tệp trên mạng chỉ giữ đường dẫn, không sao chép.",
    noteCopyFailed: "Không sao chép được nên chỉ giữ đường dẫn.",
    skipInvalid: "Đường dẫn không hợp lệ.",
    skipMissing: "Không thấy tệp.",
    skipDuplicate: "Đã có trên kệ.",
    skipLink: "Không nhận liên kết (shortcut/junction).",
    skipLimit: "Kệ đầy (tối đa 50 mục).",
    skipDisabled: "Shelf đang tắt trong Cài đặt.",
    skipTooLarge: "Nội dung dán lớn hơn giới hạn sao chép.",
    skipBudget: "Bản sao đã đầy hạn mức.",
    skipCopyFailed: "Không ghi được tệp vào kệ.",
    addedN: "Đã thêm {n} mục vào kệ",
    addedNone: "Không thêm được: {why}",
    fellBack: "{n} mục chỉ giữ đường dẫn: {why}",
    switchFailed: "Không chuyển được chế độ: {why}",
    sourceGone: "Tệp gốc không còn nên không chuyển được.",
    dragTip: "Kéo mục này sang ứng dụng khác",
    dragCtrl: "Mẹo: khi kéo mục giữ đường dẫn sang thư mục cùng ổ, Windows có thể di chuyển tệp gốc; giữ Ctrl để sao chép.",
    openFail: "Không mở được kệ.",
    listError: "Không đọc được danh sách kệ.",
    retry: "Thử lại",
    // Cài đặt
    sTitle: "Kệ tạm (Shelf)",
    sIntro: "Kéo tệp vào island để giữ tạm, rồi kéo ra thả vào ứng dụng khác.",
    sEnabled: "Bật Shelf",
    sEnabledDesc: "Tắt thì không nhận tệp mới; các mục đang có vẫn hiện.",
    sMode: "Chế độ mặc định",
    sModeDesc: "Giữ đường dẫn: không tốn dung lượng. Sao chép: giữ bản tạm trong thư mục dữ liệu của ứng dụng.",
    sAutoClean: "Tự dọn bản sao sau",
    sAutoCleanDesc: "Chỉ xóa bản sao do Shelf tạo. Tệp gốc của bạn không bao giờ bị xóa.",
    sNever: "Không tự dọn",
    sMaxCopy: "Không sao chép tệp lớn hơn",
    sMaxCopyDesc: "Tệp vượt mức này tự chuyển sang giữ đường dẫn. Thư mục luôn chỉ giữ đường dẫn.",
    sMb: "{n} MB",
    sGb: "{n} GB",
    sMinutes: "{n} phút",
    sHours: "{n} giờ",
    sDays: "{n} ngày",
    sShowSize: "Hiện dung lượng",
    sShowSizeDesc: "Hiện dung lượng từng mục và tổng số trên kệ.",
  },
  en: {
    addFiles: "Add files…",
    addFilesTip: "Pick files to add to the shelf (instead of dragging)",
    paste: "Paste",
    pasteTip: "Paste copied files, a screenshot or text (Ctrl+V)",
    pasteHint: "or click here and press Ctrl+V",
    pasteEmpty: "The clipboard has no file, image or text to paste.",
    addMode: "Add mode",
    modePath: "Keep path",
    modeCopy: "Copy",
    modePathDesc: "Remember where the file is; uses no extra space.",
    modeCopyDesc: "Keep a temporary copy that is cleaned up later. Your original is never deleted.",
    badgePath: "Path",
    badgeCopy: "Copy",
    toCopy: "Switch to copy",
    toPath: "Switch to keep path",
    modeBtn: "{mode}: {name}. {action}",
    expiresIn: "auto-clean in {t}",
    inMin: "{n} min",
    inHour: "{n} h",
    total: "{n} items · {size}",
    clearConfirm: "Clear all, copies too?",
    totalCopied: "{n} items · {size} · copies {copied}",
    sizeHidden: "{n} items",
    noteDir: "Folders keep the path only; they are not copied.",
    noteTooLarge: "The file is above the copy limit, so only its path is kept.",
    noteBudget: "The copy quota is full, so only the path is kept.",
    noteUnc: "Network files keep the path only; they are not copied.",
    noteCopyFailed: "Copying failed, so only the path is kept.",
    skipInvalid: "Not a valid path.",
    skipMissing: "File not found.",
    skipDuplicate: "Already on the shelf.",
    skipLink: "Links (shortcuts/junctions) are not accepted.",
    skipLimit: "The shelf is full (50 items max).",
    skipDisabled: "Shelf is turned off in Settings.",
    skipTooLarge: "The pasted content is above the copy limit.",
    skipBudget: "The copy quota is full.",
    skipCopyFailed: "Could not write the file to the shelf.",
    addedN: "Added {n} items to the shelf",
    addedNone: "Nothing added: {why}",
    fellBack: "{n} items kept as path only: {why}",
    switchFailed: "Could not switch mode: {why}",
    sourceGone: "The original file is gone, so it can't be switched.",
    dragTip: "Drag this item into another app",
    dragCtrl: "Tip: dragging a keep-path item to a folder on the same drive may move the original in Windows; hold Ctrl to copy.",
    openFail: "Could not open the shelf.",
    listError: "Could not read the shelf list.",
    retry: "Retry",
    sTitle: "Shelf",
    sIntro: "Drag files onto the island to hold them, then drag them out into another app.",
    sEnabled: "Enable Shelf",
    sEnabledDesc: "When off, new files are not accepted; existing items stay visible.",
    sMode: "Default mode",
    sModeDesc: "Keep path: no extra space. Copy: keep a temporary copy in the app's data folder.",
    sAutoClean: "Auto-clean copies after",
    sAutoCleanDesc: "Only copies made by Shelf are deleted. Your original files are never deleted.",
    sNever: "Never auto-clean",
    sMaxCopy: "Skip copying files larger than",
    sMaxCopyDesc: "Larger files automatically keep the path only. Folders always keep the path only.",
    sMb: "{n} MB",
    sGb: "{n} GB",
    sMinutes: "{n} min",
    sHours: "{n} h",
    sDays: "{n} d",
    sShowSize: "Show file size",
    sShowSizeDesc: "Show each item's size and the shelf total.",
  },
} as const;

export type ShKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type ShT = (k: ShKey, vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
export function makeSh(lang: Lang): ShT {
  return (k, vars) => fmt((dict[lang] as Record<string, string>)[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}
export function useSh(): { lang: Lang; t: ShT } {
  const lang = useContext(LangContext);
  const t = useMemo(() => makeSh(lang), [lang]);
  return { lang, t };
}

const NOTE_KEY = { dir: "noteDir", "too-large": "noteTooLarge", budget: "noteBudget", unc: "noteUnc", "copy-failed": "noteCopyFailed" } as const;
const SKIP_KEY = { invalid: "skipInvalid", missing: "skipMissing", duplicate: "skipDuplicate", link: "skipLink", limit: "skipLimit", disabled: "skipDisabled", "too-large": "skipTooLarge", budget: "skipBudget", "copy-failed": "skipCopyFailed" } as const;
export const noteText = (t: ShT, note: string): string => (note in NOTE_KEY ? t(NOTE_KEY[note as keyof typeof NOTE_KEY]) : note);
export const skipText = (t: ShT, reason: string): string => (reason in SKIP_KEY ? t(SKIP_KEY[reason as keyof typeof SKIP_KEY]) : reason);

/** "còn 45 phút" / "còn 3 giờ" cho thời gian tự dọn. */
export function leftText(t: ShT, minutes: number): string {
  return t("expiresIn", { t: minutes >= 60 ? t("inHour", { n: Math.ceil(minutes / 60) }) : t("inMin", { n: minutes }) });
}

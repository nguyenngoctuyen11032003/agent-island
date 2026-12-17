// Namespace i18n "launcher" — M7 ui-assistant. Launcher là cửa sổ riêng nên tự tra bằng launcher-ui.ts (không cần đăng ký trong i18n.ts);
// khi người tích hợp đăng ký namespace này vào i18n.ts thì dùng được cả t("launcher.<khóa>").
import { defineNs } from "./define";

export default defineNs({
  vi: {
    placeholder: "Ứng dụng, tệp, 2+2, 5 min, claude …, g …", label: "Tìm nhanh", results: "Kết quả", count: "{n} kết quả",
    emptyTitle: "Tìm nhanh ứng dụng, tệp và phép tính", emptyHint: "Bắt đầu gõ, hoặc thử một ví dụ:",
    loading: "Đang tìm…", indexing: "Đang lập chỉ mục tệp, kết quả sẽ hiện khi xong.", indexingShort: "Đang lập chỉ mục tệp…",
    none: "Không có kết quả cho “{q}”", noneHint: "Kiểm tra chính tả hoặc thử từ khóa ngắn hơn, ví dụ chỉ tên ứng dụng.",
    errTitle: "Không tìm được lúc này", errFix: "Gõ lại để thử tiếp. Nếu vẫn lỗi, nhấn Esc để đóng rồi mở lại Launcher bằng phím tắt.", retry: "Thử lại",
    openFail: "Không mở được.",
    kSelect: "chọn", kOpen: "mở", kReveal: "hiện trong thư mục", kClose: "đóng",
  },
  en: {
    placeholder: "Apps, files, 2+2, 5 min, claude …, g …", label: "Quick search", results: "Results", count: "{n} results",
    emptyTitle: "Quickly find apps, files and calculations", emptyHint: "Start typing, or try an example:",
    loading: "Searching…", indexing: "Indexing files; results appear when it finishes.", indexingShort: "Indexing files…",
    none: "No results for “{q}”", noneHint: "Check the spelling or try a shorter keyword, such as just the app name.",
    errTitle: "Could not search right now", errFix: "Type again to retry. If it keeps failing, press Esc to close, then reopen the Launcher with its hotkey.", retry: "Try again",
    openFail: "Could not open it.",
    kSelect: "select", kOpen: "open", kReveal: "show in folder", kClose: "close",
  },
});

// Chuỗi của bảng agent theo phiên (vi + en). Đọc thẳng từ dict nên dùng được ngoài React (test, hàm thuần).
import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../../i18n";

export const BOARD_DICT = {
  vi: {
    all: "Tất cả", needs: "Cần bạn", running: "Đang chạy", done: "Xong", idle: "Rảnh",
    filterAria: "Lọc phiên theo trạng thái", newTag: "Mới", newAria: "chưa xem",
    need_permission: "Xin quyền", need_question: "Đang hỏi bạn", need_plan: "Chờ duyệt kế hoạch", need_input: "Cần thêm thông tin", need_error: "Lỗi", need_reply: "Hỏi bạn",
    fromHelper: "Agent phụ {type}", thinking: "Đang suy nghĩ…", awaiting: "Đợi {n} agent phụ làm xong", awaitingBg: "Đợi việc nền: {desc}", awaitingBgBare: "Đợi việc nền chạy xong", quiet: "Im lặng {t} — xem cửa sổ của nó",
    doneLine: "Đã xong", doneIn: "Xong sau {t}", askedLine: "Đã hỏi bạn", failedLine: "Kết thúc vì lỗi", ready: "Sẵn sàng · chưa giao việc", readyAgain: "Sẵn sàng",
    helpers: "{n} agent phụ", waited: "chờ {t}", ago: "{t} trước", justNow: "vừa xong",
    jump: "Mở cửa sổ", hide: "Ẩn khỏi danh sách", hideAria: "Ẩn {name} khỏi danh sách", jumpAria: "Mở cửa sổ của {name}", open: "Xem chi tiết",
    hiddenShow: "Đã ẩn ({n}) - hiện lại",
    background: "{n} phiên chạy nền đã ẩn", showBackground: "Hiện", hideBackground: "Ẩn lại",
    emptyFilter: "Không có phiên nào ở mục này.", showAll: "Xem tất cả",
    summaryAria: "{total} phiên: {needs} cần bạn, {running} đang chạy, {done} xong",
    sectionAria: "{title}: {n} phiên",
    searchLabel: "Tìm phiên", searchPlaceholder: "Tìm tên, dự án, việc…  ( / )", searchClear: "Xóa tìm kiếm", searchResult: "{n}/{total} phiên khớp", noMatch: "Không phiên nào khớp “{q}”.",
    sortLabel: "Sắp xếp", sort_status: "Theo trạng thái", sort_project: "Theo dự án", sort_recent: "Gần đây nhất",
    projectNone: "Không rõ dự án", groupAria: "{title}: {n} phiên, {needs} cần bạn", groupNeeds: "{n} cần bạn",
    kbdHint: "Mũi tên lên xuống chọn phiên, Enter mở chi tiết, P ghim, H ẩn, O mở cửa sổ, R đổi tên, Z nhắc lại sau (phiên cần bạn).",
    bulkAria: "Thao tác hàng loạt cho phiên Xong", markAllSeen: "Đã xem tất cả ({n})", markAllSeenAria: "Đánh dấu đã xem {n} phiên Xong", markedSeen: "Đã đánh dấu {n} phiên là đã xem.",
    hideOld: "Ẩn Xong cũ ({n})", hideOldAria: "Ẩn {n} phiên Xong đã xem từ lâu", hideOldConfirm: "Ẩn {n} phiên Xong cũ khỏi danh sách?", hideOldYes: "Ẩn", hideOldNo: "Hủy", hiddenOld: "Đã ẩn {n} phiên Xong cũ.",
    snooze: "Nhắc lại sau…", snoozeAria: "Nhắc lại {name} sau…", snoozeMenuAria: "Nhắc lại {name} sau bao lâu", snoozeMin: "{n} phút", snoozeHour: "1 giờ", snoozeCancel: "Bỏ nhắc lại",
    snoozedUntil: "Nhắc lại lúc {t}", snoozedAria: "đã hẹn nhắc lại lúc {t}", snoozedNote: "Phiên vẫn cần bạn: thông báo sẽ hiện lại và kêu chuông đúng hạn.", snoozeSet: "Sẽ nhắc lại sau {n} phút.", snoozeCleared: "Đã bỏ hẹn nhắc lại.", snoozeFail: "Không hẹn được lúc này.",
    up: "mở {t}", upTitle: "Phiên đã mở {t}", branchTitle: "Nhánh git: {b}", ctxTitle: "Context đã dùng {n}%",
    copyName: "Sao chép tên phiên", copied: "Đã sao chép tên phiên.", dismiss: "Đóng",
    tabUnknown: "Đã đưa cửa sổ lên nhưng không chắc tab nào là của “{name}”. Hãy chọn tab thủ công.",
  },
  en: {
    all: "All", needs: "Needs you", running: "Running", done: "Done", idle: "Idle",
    filterAria: "Filter sessions by status", newTag: "New", newAria: "unseen",
    need_permission: "Permission", need_question: "Asking you", need_plan: "Plan review", need_input: "Needs info", need_error: "Error", need_reply: "Asks you",
    fromHelper: "Helper {type}", thinking: "Thinking…", awaiting: "Waiting for {n} helper agents", awaitingBg: "Waiting for background work: {desc}", awaitingBgBare: "Waiting for background work", quiet: "Quiet for {t} — check its window",
    doneLine: "Finished", doneIn: "Finished in {t}", askedLine: "Asked you", failedLine: "Ended with an error", ready: "Ready · no task yet", readyAgain: "Ready",
    helpers: "{n} helper agents", waited: "waiting {t}", ago: "{t} ago", justNow: "just now",
    jump: "Open window", hide: "Hide from list", hideAria: "Hide {name} from the list", jumpAria: "Open the window of {name}", open: "Details",
    hiddenShow: "Hidden ({n}) - show",
    background: "{n} background sessions hidden", showBackground: "Show", hideBackground: "Hide",
    emptyFilter: "No session here.", showAll: "Show all",
    summaryAria: "{total} sessions: {needs} need you, {running} running, {done} done",
    sectionAria: "{title}: {n} sessions",
    searchLabel: "Search sessions", searchPlaceholder: "Search name, project, task…  ( / )", searchClear: "Clear search", searchResult: "{n} of {total} sessions match", noMatch: "No session matches “{q}”.",
    sortLabel: "Sort", sort_status: "By status", sort_project: "By project", sort_recent: "Most recent",
    projectNone: "No project", groupAria: "{title}: {n} sessions, {needs} need you", groupNeeds: "{n} need you",
    kbdHint: "Up and down arrows select a session, Enter opens details, P pins, H hides, O opens the window, R renames, Z snoozes (sessions that need you).",
    bulkAria: "Bulk actions for Done sessions", markAllSeen: "Mark all seen ({n})", markAllSeenAria: "Mark {n} Done sessions as seen", markedSeen: "Marked {n} sessions as seen.",
    hideOld: "Hide old Done ({n})", hideOldAria: "Hide {n} Done sessions seen a while ago", hideOldConfirm: "Hide {n} old Done sessions from the list?", hideOldYes: "Hide", hideOldNo: "Cancel", hiddenOld: "Hid {n} old Done sessions.",
    snooze: "Remind me in…", snoozeAria: "Remind me about {name} in…", snoozeMenuAria: "Remind me about {name} in how long", snoozeMin: "{n} minutes", snoozeHour: "1 hour", snoozeCancel: "Cancel reminder",
    snoozedUntil: "Reminds at {t}", snoozedAria: "reminder set for {t}", snoozedNote: "The session still needs you: the notice comes back with a chime on time.", snoozeSet: "Will remind you in {n} minutes.", snoozeCleared: "Reminder cancelled.", snoozeFail: "Could not set the reminder now.",
    up: "open {t}", upTitle: "Session open for {t}", branchTitle: "Git branch: {b}", ctxTitle: "Context used {n}%",
    copyName: "Copy session name", copied: "Session name copied.", dismiss: "Dismiss",
    tabUnknown: "The window is up, but it is not certain which tab is “{name}”. Pick the tab manually.",
  },
} as const;

export type BoardKey = keyof typeof BOARD_DICT.vi;
export type Bt = (k: BoardKey, vars?: Record<string, string | number>) => string;

const fmt = (s: string, vars?: Record<string, string | number>) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s);

export function makeBt(lang: Lang): Bt {
  return (k, vars) => fmt((BOARD_DICT[lang] as Record<string, string>)[k] ?? (BOARD_DICT.vi as Record<string, string>)[k] ?? k, vars);
}

export function useBt(): { lang: Lang; bt: Bt } {
  const lang = useContext(LangContext);
  const bt = useMemo(() => makeBt(lang), [lang]);
  return { lang, bt };
}

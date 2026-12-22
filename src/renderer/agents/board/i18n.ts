// Chuỗi của bảng agent theo phiên (vi + en). Đọc thẳng từ dict nên dùng được ngoài React (test, hàm thuần).
import { useContext, useMemo } from "react";
import { LangContext, type Lang } from "../../i18n";

export const BOARD_DICT = {
  vi: {
    all: "Tất cả", needs: "Cần bạn", running: "Đang chạy", done: "Xong", idle: "Rảnh",
    filterAria: "Lọc phiên theo trạng thái", newTag: "Mới", newAria: "chưa xem",
    need_permission: "Xin quyền", need_question: "Đang hỏi bạn", need_plan: "Chờ duyệt kế hoạch", need_input: "Cần thêm thông tin", need_error: "Lỗi", need_reply: "Hỏi bạn",
    fromHelper: "Agent phụ {type}", thinking: "Đang suy nghĩ…", awaiting: "Đợi {n} agent phụ làm xong", quiet: "Im lặng {t} — xem cửa sổ của nó",
    doneLine: "Đã xong", doneIn: "Xong sau {t}", askedLine: "Đã hỏi bạn", failedLine: "Kết thúc vì lỗi", ready: "Sẵn sàng · chưa giao việc",
    helpers: "{n} agent phụ", waited: "chờ {t}", ago: "{t} trước", justNow: "vừa xong",
    jump: "Mở cửa sổ", hide: "Ẩn khỏi danh sách", hideAria: "Ẩn {name} khỏi danh sách", jumpAria: "Mở cửa sổ của {name}", open: "Xem chi tiết",
    background: "{n} phiên chạy nền đã ẩn", showBackground: "Hiện", hideBackground: "Ẩn lại",
    emptyFilter: "Không có phiên nào ở mục này.", showAll: "Xem tất cả",
    summaryAria: "{total} phiên: {needs} cần bạn, {running} đang chạy, {done} xong",
    sectionAria: "{title}: {n} phiên",
  },
  en: {
    all: "All", needs: "Needs you", running: "Running", done: "Done", idle: "Idle",
    filterAria: "Filter sessions by status", newTag: "New", newAria: "unseen",
    need_permission: "Permission", need_question: "Asking you", need_plan: "Plan review", need_input: "Needs info", need_error: "Error", need_reply: "Asks you",
    fromHelper: "Helper {type}", thinking: "Thinking…", awaiting: "Waiting for {n} helper agents", quiet: "Quiet for {t} — check its window",
    doneLine: "Finished", doneIn: "Finished in {t}", askedLine: "Asked you", failedLine: "Ended with an error", ready: "Ready · no task yet",
    helpers: "{n} helper agents", waited: "waiting {t}", ago: "{t} ago", justNow: "just now",
    jump: "Open window", hide: "Hide from list", hideAria: "Hide {name} from the list", jumpAria: "Open the window of {name}", open: "Details",
    background: "{n} background sessions hidden", showBackground: "Show", hideBackground: "Hide",
    emptyFilter: "No session here.", showAll: "Show all",
    summaryAria: "{total} sessions: {needs} need you, {running} running, {done} done",
    sectionAria: "{title}: {n} sessions",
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

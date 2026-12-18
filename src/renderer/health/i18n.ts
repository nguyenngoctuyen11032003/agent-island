import { defineNs } from "../i18n/define";

/**
 * Chuỗi riêng của trang Sức khỏe (M11), vi + en, tự chứa. Biến {n}… chèn bằng fmt. Dùng makeTp(vi) (không cần đăng ký NAMESPACES),
 * hoặc người tích hợp thêm `health` vào NAMESPACES (src/renderer/i18n.ts) nếu muốn dùng t("health.x").
 */
const own = defineNs({
  vi: {
    page: "Sức khỏe & chẩn đoán",
    title: "Sức khỏe và hiệu năng",
    intro: "Island đang dùng bao nhiêu bộ nhớ và CPU, module nào đang bận, nguồn dữ liệu nào đang gặp vấn đề. Số liệu chỉ được đo khi trang này mở.",
    loading: "Đang đo…",
    loadError: "Không đọc được số đo. Hãy thử lại.",
    retry: "Thử lại",
    refresh: "Làm mới",
    statusOk: "Mọi thứ đang ổn",
    statusWarn: "Có {n} điều cần chú ý",
    statusBad: "Có {n} vấn đề cần xử lý",
    // tiến trình
    secProc: "Bộ nhớ và CPU từng tiến trình",
    procDesc: "Gồm các tiến trình Electron của Island (chính, giao diện, GPU…). Ngân sách: tổng dưới {mb} MB khi rảnh.",
    colType: "Tiến trình", colPid: "PID", colRam: "RAM (MB)", colCpu: "CPU (%)", colWake: "Đánh thức/giây",
    total: "Tổng",
    noProc: "Chưa có số đo tiến trình.",
    // module
    secMod: "Module",
    modDesc: "Thời gian bận trung bình mỗi phút (busyMsPerMin): càng thấp càng nhẹ máy. Module tắt không tốn gì.",
    colModule: "Module", colStatus: "Trạng thái", colBusy: "Bận (ms/phút)", colErr: "Lỗi",
    st_running: "Đang chạy", st_off: "Tắt", st_error: "Lỗi",
    noMod: "Chưa có module nào.",
    // nguồn
    secSrc: "Nguồn dữ liệu của hộp thư",
    srcDesc: "Mỗi nguồn báo trạng thái riêng; lỗi sẽ kèm cách sửa ở trang Hộp thư.",
    colSource: "Nguồn", colLast: "Lần nhận gần nhất",
    srcNone: "Hộp thư chưa bật hoặc chưa có nguồn nào.",
    ss_ok: "Tốt", ss_degraded: "Suy giảm", ss_failing: "Hỏng", ss_needs_auth: "Cần đăng nhập lại", ss_disabled: "Tắt", ss_starting: "Đang khởi động",
    rs_permission_revoked: "Quyền đã bị thu hồi", rs_app_notifications_off: "Ứng dụng đã tắt thông báo trong Windows", rs_source_app_not_running: "Ứng dụng nguồn chưa chạy",
    rs_token_expired: "Phiên đăng nhập đã hết hạn", rs_offline: "Mất mạng", rs_rate_limited: "Bị giới hạn tốc độ", rs_helper_died: "Tiến trình hỗ trợ đã dừng",
    rs_unsupported_os: "Windows này chưa hỗ trợ", rs_sync_stalled: "Đồng bộ bị kẹt", rs_no_data_24h: "Không có dữ liệu mới trong 24 giờ", rs_bad_config: "Cấu hình chưa đúng", rs_unknown: "Lỗi chưa rõ",
    never: "chưa lần nào",
    ago_now: "vừa xong", ago_m: "{n} phút trước", ago_h: "{n} giờ trước", ago_d: "{n} ngày trước",
    // fps
    fps: "Khung hình giao diện",
    fpsValue: "{n} khung/giây",
    fpsWait: "Đang đo…",
    // cảnh báo
    al_ram_total: "Tổng RAM {v} MB, vượt ngân sách {l} MB.",
    al_process_count: "Có {v} tiến trình, nhiều hơn mức dự kiến ({l}).",
    al_module_error: "Module {s} đang lỗi.",
    al_source_failing: "Nguồn {s} đang hỏng.",
    al_source_needs_auth: "Nguồn {s} cần đăng nhập lại.",
    al_data_recovered: "Dữ liệu \"{s}\" bị hỏng và đã được khôi phục từ bản sao lưu.",
    al_data_lost: "Dữ liệu \"{s}\" bị hỏng, không có bản sao lưu nên đã bắt đầu lại từ trống (bản hỏng được giữ lại).",
    al_fps_low: "Giao diện chỉ đạt {v} khung/giây.",
    // gói chẩn đoán
    secDiag: "Báo cáo chẩn đoán",
    diagDesc: "Khi báo lỗi, bạn có thể xuất một tệp chẩn đoán. Tệp này đã che bí mật (khóa, token, mật khẩu, email, số điện thoại, đường dẫn thư mục người dùng). Island không bao giờ tự gửi nó đi: bạn tự chọn nơi lưu và tự quyết định có chia sẻ hay không.",
    diagIn: "Gồm: phiên bản Island/Electron/Windows, cấu hình đã lọc, trạng thái module và nguồn, số đo hiệu năng, nhật ký gần đây.",
    diagNotIn: "Không gồm: nội dung tin nhắn, lịch, ghi chú, clipboard, khóa hay token.",
    diagLogs: "Kèm nhật ký gần đây",
    diagPreview: "Xem trước",
    diagPreviewHide: "Ẩn xem trước",
    diagExport: "Xuất báo cáo chẩn đoán…",
    previewTitle: "Nội dung sẽ được lưu",
    previewStats: "{kb} KB; đã che {n} chỗ; {k} khóa chỉ giữ tên, bỏ giá trị.",
    previewTrunc: "Nhật ký quá dài nên đã cắt bớt phần cũ.",
    previewMore: "Đây là phần đầu; tệp đầy đủ có cùng nội dung này kèm phần còn lại.",
    previewErr: "Không dựng được bản xem trước. Hãy thử lại.",
    exportDone: "Đã lưu {kb} KB vào {name}.",
    exportCancelled: "Đã hủy, không có tệp nào được lưu.",
    exportErr_write_failed: "Không ghi được tệp. Hãy chọn thư mục khác.",
    exportErr_busy: "Đang xuất, đợi một chút.",
    exportErr_bad_arg: "Yêu cầu không hợp lệ.",
    exportErr_no_dialog: "Không mở được hộp thoại chọn nơi lưu.",
    exportErr_other: "Không xuất được. Hãy thử lại.",
    exporting: "Đang dựng báo cáo…",
  },
  en: {
    page: "Health & diagnostics",
    title: "Health and performance",
    intro: "How much memory and CPU Island uses, which modules are busy, and which data sources have problems. Numbers are only measured while this page is open.",
    loading: "Measuring…",
    loadError: "Could not read the measurements. Try again.",
    retry: "Try again",
    refresh: "Refresh",
    statusOk: "Everything looks fine",
    statusWarn: "{n} thing(s) need attention",
    statusBad: "{n} problem(s) to fix",
    secProc: "Memory and CPU per process",
    procDesc: "Island's Electron processes (main, UI, GPU…). Budget: under {mb} MB in total when idle.",
    colType: "Process", colPid: "PID", colRam: "RAM (MB)", colCpu: "CPU (%)", colWake: "Wake-ups/s",
    total: "Total",
    noProc: "No process measurements yet.",
    secMod: "Modules",
    modDesc: "Average busy time per minute (busyMsPerMin): lower is lighter. Disabled modules cost nothing.",
    colModule: "Module", colStatus: "Status", colBusy: "Busy (ms/min)", colErr: "Error",
    st_running: "Running", st_off: "Off", st_error: "Error",
    noMod: "No modules yet.",
    secSrc: "Inbox data sources",
    srcDesc: "Each source reports its own status; problems come with a fix on the Inbox page.",
    colSource: "Source", colLast: "Last received",
    srcNone: "The inbox is off or has no sources yet.",
    ss_ok: "Good", ss_degraded: "Degraded", ss_failing: "Failing", ss_needs_auth: "Sign in again", ss_disabled: "Off", ss_starting: "Starting",
    rs_permission_revoked: "Permission was revoked", rs_app_notifications_off: "The app has notifications turned off in Windows", rs_source_app_not_running: "The source app is not running",
    rs_token_expired: "The sign-in expired", rs_offline: "Offline", rs_rate_limited: "Rate limited", rs_helper_died: "The helper process stopped",
    rs_unsupported_os: "Not supported on this Windows", rs_sync_stalled: "Sync is stuck", rs_no_data_24h: "No new data in 24 hours", rs_bad_config: "Configuration is wrong", rs_unknown: "Unknown error",
    never: "never",
    ago_now: "just now", ago_m: "{n} min ago", ago_h: "{n} h ago", ago_d: "{n} d ago",
    fps: "UI frame rate",
    fpsValue: "{n} fps",
    fpsWait: "Measuring…",
    al_ram_total: "Total RAM is {v} MB, over the {l} MB budget.",
    al_process_count: "{v} processes, more than expected ({l}).",
    al_module_error: "Module {s} has an error.",
    al_source_failing: "Source {s} is failing.",
    al_source_needs_auth: "Source {s} needs you to sign in again.",
    al_data_recovered: "The \"{s}\" data was damaged and has been restored from its backup copy.",
    al_data_lost: "The \"{s}\" data was damaged and had no backup, so it restarted empty (the damaged file was kept).",
    al_fps_low: "The UI only reaches {v} fps.",
    secDiag: "Diagnostics report",
    diagDesc: "When you report a problem you can export a diagnostics file. It has secrets masked (keys, tokens, passwords, emails, phone numbers, your user folder path). Island never sends it anywhere: you choose where to save it and whether to share it.",
    diagIn: "Includes: Island/Electron/Windows versions, filtered settings, module and source status, performance numbers, recent logs.",
    diagNotIn: "Does not include: message contents, calendar, notes, clipboard, keys or tokens.",
    diagLogs: "Include recent logs",
    diagPreview: "Preview",
    diagPreviewHide: "Hide preview",
    diagExport: "Export diagnostics report…",
    previewTitle: "What will be saved",
    previewStats: "{kb} KB; {n} item(s) masked; {k} key(s) keep only their name.",
    previewTrunc: "Logs were too long, so older lines were trimmed.",
    previewMore: "This is the beginning; the full file has this plus the rest.",
    previewErr: "Could not build the preview. Try again.",
    exportDone: "Saved {kb} KB to {name}.",
    exportCancelled: "Cancelled, nothing was saved.",
    exportErr_write_failed: "Could not write the file. Choose another folder.",
    exportErr_busy: "Already exporting, wait a moment.",
    exportErr_bad_arg: "Invalid request.",
    exportErr_no_dialog: "Could not open the save dialog.",
    exportErr_other: "Could not export. Try again.",
    exporting: "Building the report…",
  },
});

export const dict = own;
export type Lang = "vi" | "en";
export type TpKey = keyof typeof dict.vi;
export type Vars = Record<string, string | number>;
export type Tp = (k: TpKey | (string & {}), vars?: Vars) => string;

export function fmt(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
/** Thiếu khóa en → rơi về vi → rơi về chính khóa. */
export function makeTp(vi: boolean): Tp {
  const d = (vi ? dict.vi : dict.en) as Record<string, string>;
  return (k, vars) => fmt(d[k] ?? (dict.vi as Record<string, string>)[k] ?? k, vars);
}
export default dict;

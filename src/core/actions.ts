/**
 * Hành động mà trợ lý được phép ĐỀ XUẤT. Trợ lý không tự thực hiện: mỗi đề xuất phải hiện thành thẻ xác nhận
 * (mô tả nguyên văn) và chỉ chạy khi bạn bấm xác nhận. Dữ liệu đề xuất luôn được kiểm tra lại ở main process.
 */
export type IslandAction =
  | { type: "remind"; at: number; text: string }
  | { type: "ask"; at: number; text: string; repeat: "none" | "daily" }
  | { type: "timer"; minutes: number; label: string }
  | { type: "note"; text: string }
  /** Giao việc cho Claude Code / Codex trong terminal mới (agent tự có cơ chế xin quyền riêng, hiện trên island). */
  | { type: "agent"; agent: "claude" | "codex"; task: string; project?: string }
  /** Mở ứng dụng/tệp theo TÊN (main tự tra trong chỉ mục; mô hình không bao giờ đưa đường dẫn). */
  | { type: "open"; query: string; /** Chỉ do main điền khi tạo thẻ (đường dẫn đã xem trước); validateAction không bao giờ nhận trường này. */ path?: string }
  | { type: "search"; query: string }
  /** Thao tác ngay trên máy (chuột/bàn phím/màn hình) bằng Điều khiển máy; chỉ chạy sau thẻ xác nhận + phiên điều khiển do người dùng đồng ý. */
  | { type: "computer"; task: string }
  /**
   * Làm việc THẬT như Claude Code/Codex (đọc/sửa tệp, chạy lệnh, tra web, nghiên cứu, lập trình…) trong một phiên của Chế độ làm việc,
   * kết quả quay về chính cuộc trò chuyện. `project` là TÊN một dự án đã biết (không bao giờ là đường dẫn).
   */
  | { type: "work"; task: string; project?: string };

/**
 * Chính sách từng loại hành động. `Record` đầy đủ + `confirm: true` (kiểu literal) nên thêm một loại hành động mới mà QUÊN
 * khai báo ở đây là lỗi biên dịch. Mọi hành động đều hiện thành thẻ; chỉ các loại trong AUTO_RUN_TYPES được tự chạy (xem dưới).
 * `external`: tác động ra ngoài island (mở app/tệp, mở trình duyệt, khởi chạy agent). Các hành động gửi tin / tạo sự kiện / gửi email
 * (nếu sau này có) phải là loại `external`, chỉ là NHÁP có nút xác nhận, và `describeAction` phải hiện đủ nội dung nháp.
 */
export type ActionEffect = "local" | "external";
export const ACTION_POLICY: Record<IslandAction["type"], { effect: ActionEffect; confirm: true }> = {
  remind: { effect: "local", confirm: true },
  ask: { effect: "local", confirm: true },
  timer: { effect: "local", confirm: true },
  note: { effect: "local", confirm: true },
  agent: { effect: "external", confirm: true },
  open: { effect: "external", confirm: true },
  search: { effect: "external", confirm: true },
  computer: { effect: "external", confirm: true },
  work: { effect: "external", confirm: true },
};
/**
 * Loại hành động được phép TỰ CHẠY ngay khi người dùng bật "Tự làm khi được giao" (cài đặt trợ lý `autoAct`, mặc định bật):
 * đó là các việc người dùng ra lệnh bằng lời/tin nhắn, đã có lớp duyệt riêng ở từng thao tác (bộ duyệt công cụ của Chế độ làm việc,
 * người gác Điều khiển máy với phiên do người dùng đồng ý). Thẻ vẫn hiện (ghi lại việc đã giao) và vẫn đi qua `validateAction`.
 */
export const AUTO_RUN_TYPES: ReadonlySet<IslandAction["type"]> = new Set(["work", "computer"]);
export const autoRunnable = (a: IslandAction): boolean => AUTO_RUN_TYPES.has(a.type);
/** Luôn true: không có hành động nào được chạy mà thiếu xác nhận của người dùng. */
export const requiresConfirmation = (a: IslandAction): true => ACTION_POLICY[a.type].confirm;
export const hasExternalEffect = (a: IslandAction): boolean => ACTION_POLICY[a.type].effect === "external";

const FENCE = /```island-action\s*([\s\S]*?)```/g;
const MAX_TEXT = 300;

/**
 * Làm sạch văn bản đề xuất: bỏ ký tự điều khiển (xuống dòng → khoảng trắng) và ký tự định dạng vô hình / đảo chiều chữ
 * (U+200B–U+200F, U+202A–U+202E, U+2060–U+2064, U+2066–U+2069, U+FEFF): thẻ xác nhận phải hiện ĐÚNG những gì sẽ chạy, không để nội dung
 * bị che hoặc đảo thứ tự hiển thị.
 */
const clean = (v: unknown, max = MAX_TEXT) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, "").trim().slice(0, max);

/** Kiểm tra một đề xuất thô (từ mô hình hoặc từ renderer). Trả null nếu không hợp lệ. */
export function validateAction(raw: unknown, now = Date.now()): IslandAction | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const text = clean(r.text);
  if (r.type === "remind" || r.type === "ask") {
    const at = typeof r.at === "number" ? r.at : Date.parse(String(r.at ?? ""));
    if (!Number.isFinite(at) || at < now - 60_000 || at > now + 366 * 86_400_000 || !text) return null;
    return r.type === "remind" ? { type: "remind", at, text } : { type: "ask", at, text, repeat: r.repeat === "daily" ? "daily" : "none" };
  }
  if (r.type === "timer") {
    const minutes = Number(r.minutes);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) return null;
    return { type: "timer", minutes: Math.round(minutes), label: clean(r.label, 60) || `${Math.round(minutes)}′` };
  }
  if (r.type === "note") return text ? { type: "note", text: clean(r.text, 2000) } : null;
  if (r.type === "agent") {
    const task = clean(r.task, 2000);
    const project = clean(r.project, 80);
    if (!task || task.startsWith("-") || (r.agent !== "claude" && r.agent !== "codex")) return null;
    // Tên dự án chỉ là chữ/số/khoảng trắng/dấu gạch: không phải đường dẫn.
    if (project && !/^[\p{L}\p{N} ._-]+$/u.test(project)) return null;
    return { type: "agent", agent: r.agent, task, ...(project ? { project } : {}) };
  }
  if (r.type === "computer") { const task = clean(r.task, 2000); return task && !task.startsWith("-") ? { type: "computer", task } : null; }
  if (r.type === "work") {
    const task = clean(r.task, 4000);
    const project = clean(r.project, 80);
    if (!task || task.startsWith("-")) return null;
    if (project && !/^[\p{L}\p{N} ._-]+$/u.test(project)) return null;
    return { type: "work", task, ...(project ? { project } : {}) };
  }
  if (r.type === "open") { const query = clean(r.query, 100); return query ? { type: "open", query } : null; }
  if (r.type === "search") { const query = clean(r.query, 200); return query ? { type: "search", query } : null; }
  return null;
}

const BLOCKED_OPEN_EXT = new Set(["exe", "bat", "cmd", "ps1", "psm1", "lnk", "msi", "msp", "vbs", "vbe", "js", "jse", "wsf", "wsh", "scr", "com", "pif", "jar", "reg", "hta", "cpl", "url", "appref-ms", "gadget", "msc", "inf", "sh",
  // Python, gói cài MSIX/APPX/ClickOnce/JNLP, bổ trợ Office/PowerShell/WSH và tệp cấu hình shell: mở bằng ShellExecute cũng chạy được mã.
  "py", "pyw", "pyz", "pyzw", "msix", "msixbundle", "appx", "appxbundle", "appinstaller", "application", "jnlp", "xbap", "xll", "wsc", "ps1xml", "psc1", "psd1", "scf", "diagcab", "settingcontent-ms", "library-ms", "search-ms", "chm"]);
/** Đuôi thực thi/kịch bản/lối tắt: trợ lý không được mở (kể cả khi người dùng xác nhận). Chịu được dấu chấm/khoảng trắng cuối (Windows bỏ chúng). */
export function isBlockedOpenPath(p: string): boolean {
  const name = p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
  const ext = name.replace(/[. ]+$/, "").split(".").pop()?.toLowerCase() ?? "";
  return name.includes(".") && BLOCKED_OPEN_EXT.has(ext);
}

/** Tách các khối ```island-action khỏi câu trả lời. */
export function extractActions(answer: string, now = Date.now()): { text: string; actions: IslandAction[] } {
  const actions: IslandAction[] = [];
  const text = answer.replace(FENCE, (_m, body: string) => {
    try { const a = validateAction(JSON.parse(body.trim()), now); if (a && actions.length < 3) actions.push(a); } catch { /* bỏ qua khối hỏng */ }
    return "";
  }).trim();
  return { text, actions };
}

/** Ẩn khối hành động (kể cả khi đang stream dở) để chỉ hiện phần văn bản cho người dùng. */
export function visibleText(streamed: string): string {
  return streamed.replace(FENCE, "").replace(/```island-action[\s\S]*$/, "").trim();
}

export function describeAction(a: IslandAction, locale: "vi" | "en" = "vi"): string {
  const when = (ms: number) => new Date(ms).toLocaleString(locale === "vi" ? "vi-VN" : "en-US", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const vi = locale === "vi";
  switch (a.type) {
    case "remind": return vi ? `Nhắc lúc ${when(a.at)}: “${a.text}”` : `Remind at ${when(a.at)}: “${a.text}”`;
    case "ask": return vi ? `Lúc ${when(a.at)}${a.repeat === "daily" ? " (hằng ngày)" : ""} hỏi Claude: “${a.text}”` : `At ${when(a.at)}${a.repeat === "daily" ? " (daily)" : ""} ask Claude: “${a.text}”`;
    case "timer": return vi ? `Hẹn giờ ${a.minutes} phút: ${a.label}` : `Timer ${a.minutes} min: ${a.label}`;
    case "note": return vi ? `Lưu ghi chú: “${a.text}”` : `Save note: “${a.text}”`;
    case "agent": return vi ? `Giao cho ${a.agent === "claude" ? "Claude Code" : "Codex"}${a.project ? ` (dự án ${a.project})` : ""}: “${a.task}”` : `Hand to ${a.agent === "claude" ? "Claude Code" : "Codex"}${a.project ? ` (project ${a.project})` : ""}: “${a.task}”`;
    case "open": return vi ? `Mở: ${a.query}` : `Open: ${a.query}`;
    case "computer": return vi ? `Điều khiển máy: “${a.task}”` : `Control this computer: “${a.task}”`;
    case "work": return vi ? `Làm việc${a.project ? ` (dự án ${a.project})` : ""}: “${a.task}”` : `Work${a.project ? ` (project ${a.project})` : ""}: “${a.task}”`;
    case "search": return vi ? `Tìm trên web: “${a.query}”` : `Search the web: “${a.query}”`;
  }
}

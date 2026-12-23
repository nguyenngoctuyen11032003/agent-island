/**
 * Hành động mà trợ lý được phép ĐỀ XUẤT. Trợ lý không tự thực hiện: mỗi đề xuất phải hiện thành thẻ xác nhận
 * (mô tả nguyên văn) và chỉ chạy khi bạn bấm xác nhận. Dữ liệu đề xuất luôn được kiểm tra lại ở main process.
 */
import { checkDevice, describeDevice, type DeviceAction } from "./device-intent";
import { cleanMemoryText } from "./memory";
import { safeWebUrl } from "./web-intent";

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
  /** Mở một trang web (chỉ http/https, đã chuẩn hóa) trong trình duyệt của người dùng. */
  | { type: "web"; url: string }
  /** Tìm video khớp nhất trên YouTube rồi mở thẳng trang xem; không chắc thì mở trang kết quả và nói rõ. */
  | { type: "play"; query: string }
  /** Thêm/sửa yêu cầu cho việc ĐANG chạy (không dừng, không mở phiên mới). Chữ được chuyển đi luôn bám lời người dùng (core/task-talk.ts). */
  | { type: "steer"; text: string }
  /** Dừng việc đang chạy. */
  | { type: "stop_task" }
  /** Đưa cửa sổ của một phiên agent lên trước. `id` = mã ngắn trong bảng agent_status; chỉ mở cửa sổ, không gửi gì vào phiên. */
  | { type: "session"; id: string }
  /** Nhạc đang phát, âm lượng, độ sáng, tắt tiếng, micro: gọi thẳng Windows, không qua chuột. */
  | DeviceAction
  /** Thao tác ngay trên máy (chuột/bàn phím/màn hình) bằng Điều khiển máy; chỉ chạy sau thẻ xác nhận + phiên điều khiển do người dùng đồng ý. */
  | { type: "computer"; task: string }
  /**
   * Làm việc THẬT như Claude Code/Codex (đọc/sửa tệp, chạy lệnh, tra web, nghiên cứu, lập trình…) trong một phiên của Chế độ làm việc,
   * kết quả quay về chính cuộc trò chuyện. `project` là TÊN một dự án đã biết (không bao giờ là đường dẫn).
   */
  | { type: "work"; task: string; project?: string }
  /**
   * Lưu một câu vào "ghi nhớ" của trợ lý (G3). KHÔNG BAO GIỜ do mô hình đề xuất: main tự sinh thẻ này từ chính tin nhắn của người dùng khi họ
   * nói rõ "hãy nhớ …" (extractActions/validateAction bỏ qua loại này); chỉ ghi sau khi bấm xác nhận.
   */
  | { type: "remember"; text: string };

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
  web: { effect: "external", confirm: true },
  play: { effect: "external", confirm: true },
  steer: { effect: "external", confirm: true },
  stop_task: { effect: "local", confirm: true },
  session: { effect: "external", confirm: true },
  device: { effect: "local", confirm: true },
  computer: { effect: "external", confirm: true },
  work: { effect: "external", confirm: true },
  remember: { effect: "local", confirm: true },
};
/**
 * Loại hành động được phép TỰ CHẠY ngay khi người dùng bật "Tự làm khi được giao" (cài đặt trợ lý `autoAct`, mặc định bật):
 * đó là các việc người dùng ra lệnh bằng lời/tin nhắn, đã có lớp duyệt riêng ở từng thao tác (bộ duyệt công cụ của Chế độ làm việc,
 * người gác Điều khiển máy với phiên do người dùng đồng ý). Thẻ vẫn hiện (ghi lại việc đã giao) và vẫn đi qua `validateAction`.
 * Các loại còn lại phải có gốc trong LỜI của chính người dùng (core/auto-ground.ts), không thì chờ bấm thẻ. `ask` (hẹn gọi mô hình) và `remember` luôn chờ bấm.
 */
export const AUTO_RUN_TYPES: ReadonlySet<IslandAction["type"]> = new Set(["work", "computer", "web", "play", "steer", "stop_task", "open", "search", "timer", "remind", "note", "agent", "session", "device"]);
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

/**
 * Làm sạch văn bản NHIỀU DÒNG (task của work/computer): giữ xuống dòng (CRLF → LF, tối đa `maxLines` dòng, không quá 1 dòng trống liên tiếp),
 * vẫn bỏ ký tự điều khiển và ký tự định dạng vô hình/đảo chiều như clean().
 */
const cleanMulti = (v: unknown, max: number, maxLines = 40) => {
  const t = String(v ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, "");
  return t.split("\n").map((l) => l.replace(/[ ]+$/g, "")).slice(0, maxLines).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
};

/** Ký hiệu danh sách đầu task ("- ", "• ", "* ", "1. ", "2) "): mô hình hay viết task như một gạch đầu dòng → bỏ ký hiệu thay vì loại cả thẻ. */
const BULLET = /^(?:\s*(?:[-–—•*▪◦]\s+|\d{1,2}[.)]\s+))+/;
const stripBullet = (t: string) => t.replace(BULLET, "").trim();

/** Số đề xuất tối đa trong MỘT câu trả lời: 1 việc đang chạy + 3 việc xếp hàng (AgentService.MAX_QUEUE). */
export const MAX_ACTIONS = 4;

/** Vì sao một đề xuất bị loại (giao diện dịch ra chữ). */
export type DropReason = "bad-json" | "unknown-type" | "empty" | "time" | "range" | "flag-like" | "bad-agent" | "bad-project" | "unknown-project" | "too-many" | "bad-url";
export interface DroppedAction { type: string; reason: DropReason }
export type ValidateResult = { ok: true; action: IslandAction } | { ok: false; reason: DropReason; type: string };
export interface ValidateOpts {
  /** Tên các dự án có thật trên máy: nếu có, `project` phải khớp (không phân biệt hoa thường) và được trả về bằng TÊN CHUẨN. */
  projects?: readonly string[];
}

// Tên dự án khi chưa có danh sách: chữ/số/khoảng trắng và ký tự thường gặp trong tên thư mục; KHÔNG có dấu phân cách đường dẫn, shell hay ký tự điều khiển.
const PROJECT_CHARS = /^[\p{L}\p{N} ._\-()[\]+&#',@~!=]+$/u;
const fold = (x: string) => x.normalize("NFC").trim().toLocaleLowerCase();

function checkProject(raw: unknown, opts: ValidateOpts): { project?: string } | "bad-project" | "unknown-project" {
  const project = clean(raw, 80);
  if (!project) return {};
  if (opts.projects) {
    const hit = opts.projects.find((p) => fold(p) === fold(project));
    return hit ? { project: hit } : "unknown-project";
  }
  return PROJECT_CHARS.test(project) && !/^\.+$/.test(project) ? { project } : "bad-project";
}

/** Như validateAction nhưng nói rõ VÌ SAO loại (để báo cho người dùng thay vì nuốt im lặng). */
export function validateActionEx(raw: unknown, now = Date.now(), opts: ValidateOpts = {}): ValidateResult {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "bad-json", type: "?" };
  const r = raw as Record<string, unknown>;
  const type = typeof r.type === "string" ? r.type.slice(0, 20) : "?";
  const no = (reason: DropReason): ValidateResult => ({ ok: false, reason, type });
  const yes = (action: IslandAction): ValidateResult => ({ ok: true, action });
  const text = clean(r.text);
  if (r.type === "remind" || r.type === "ask") {
    if (!text) return no("empty");
    const at = typeof r.at === "number" ? r.at : Date.parse(String(r.at ?? ""));
    if (!Number.isFinite(at) || at < now - 60_000 || at > now + 366 * 86_400_000) return no("time");
    return yes(r.type === "remind" ? { type: "remind", at, text } : { type: "ask", at, text, repeat: r.repeat === "daily" ? "daily" : "none" });
  }
  if (r.type === "timer") {
    const minutes = Number(r.minutes);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) return no("range");
    return yes({ type: "timer", minutes: Math.round(minutes), label: clean(r.label, 60) || `${Math.round(minutes)}′` });
  }
  if (r.type === "note") return text ? yes({ type: "note", text: clean(r.text, 2000) }) : no("empty");
  if (r.type === "agent" || r.type === "work" || r.type === "computer") {
    // agent đi qua dòng lệnh của terminal: một dòng. work/computer đi qua stdin: giữ cấu trúc nhiều dòng.
    const task = stripBullet(r.type === "agent" ? clean(r.task, 2000) : cleanMulti(r.task, r.type === "work" ? 4000 : 2000));
    if (!task) return no("empty");
    if (task.startsWith("-")) return no("flag-like");
    if (r.type === "agent") {
      if (r.agent !== "claude" && r.agent !== "codex") return no("bad-agent");
      const p = checkProject(r.project, opts);
      if (typeof p === "string") return no(p);
      return yes({ type: "agent", agent: r.agent, task, ...(p.project ? { project: p.project } : {}) });
    }
    if (r.type === "work") {
      const p = checkProject(r.project, opts);
      if (typeof p === "string") return no(p);
      return yes({ type: "work", task, ...(p.project ? { project: p.project } : {}) });
    }
    return yes({ type: "computer", task });
  }
  if (r.type === "open") { const query = clean(r.query, 100); return query ? yes({ type: "open", query }) : no("empty"); }
  if (r.type === "search") { const query = clean(r.query, 200); return query ? yes({ type: "search", query }) : no("empty"); }
  if (r.type === "web") { const url = safeWebUrl(r.url); return url ? yes({ type: "web", url }) : no("bad-url"); }
  if (r.type === "play") { const query = clean(r.query, 150); return query ? yes({ type: "play", query }) : no("empty"); }
  if (r.type === "steer") { const t = stripBullet(cleanMulti(r.text, 1000, 10)); return t ? yes({ type: "steer", text: t }) : no("empty"); }
  if (r.type === "session") { const id = clean(r.id, 64); return /^[\w-]{4,64}$/.test(id) ? yes({ type: "session", id }) : no("empty"); }
  if (r.type === "device") { const d = checkDevice(r); return d ? yes(d) : no("range"); }
  if (r.type === "stop_task") return yes({ type: "stop_task" });
  return no("unknown-type");
}

/** Kiểm tra lại thẻ `remember` (chỉ main sinh; dùng ở decide). Không đi qua validateAction nên mô hình không bao giờ tạo được loại này. */
export function validateRemember(raw: unknown): IslandAction | null {
  if (!raw || typeof raw !== "object" || (raw as { type?: unknown }).type !== "remember") return null;
  const text = cleanMemoryText((raw as { text?: unknown }).text);
  return text ? { type: "remember", text } : null;
}

/** Kiểm tra một đề xuất thô (từ mô hình hoặc từ renderer). Trả null nếu không hợp lệ. */
export function validateAction(raw: unknown, now = Date.now(), opts: ValidateOpts = {}): IslandAction | null {
  const v = validateActionEx(raw, now, opts);
  return v.ok ? v.action : null;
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

/**
 * Tách các khối ```island-action khỏi câu trả lời. Khối bị loại (JSON hỏng, loại lạ, thiếu nội dung, giờ đã qua, dự án không có, quá `MAX_ACTIONS`)
 * KHÔNG bị nuốt: trả trong `dropped` để giao diện hiện "đề xuất bị bỏ: lý do".
 */
export function extractActions(answer: string, now = Date.now(), opts: ValidateOpts = {}): { text: string; actions: IslandAction[]; dropped: DroppedAction[] } {
  const actions: IslandAction[] = [];
  const dropped: DroppedAction[] = [];
  const text = answer.replace(FENCE, (_m, body: string) => {
    let parsed: unknown;
    try { parsed = JSON.parse(body.trim()); } catch { dropped.push({ type: "?", reason: "bad-json" }); return ""; }
    const v = validateActionEx(parsed, now, opts);
    if (!v.ok) dropped.push({ type: v.type, reason: v.reason });
    else if (actions.length >= MAX_ACTIONS) dropped.push({ type: v.action.type, reason: "too-many" });
    else actions.push(v.action);
    return "";
  }).trim();
  return { text, actions, dropped: dropped.slice(0, 8) };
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
    case "remember": return vi ? `Ghi nhớ (lưu để trợ lý biết về bạn): “${a.text}”` : `Remember (saved so the assistant knows you): “${a.text}”`;
    case "search": return vi ? `Tìm trên web: “${a.query}”` : `Search the web: “${a.query}”`;
    case "web": return vi ? `Mở trang: ${a.url}` : `Open page: ${a.url}`;
    case "play": return vi ? `Mở trên YouTube: “${a.query}”` : `Play on YouTube: “${a.query}”`;
    case "steer": return vi ? `Thêm vào việc đang chạy: “${a.text}”` : `Add to the running task: “${a.text}”`;
    case "session": return vi ? "Mở cửa sổ của phiên agent" : "Show the agent session window";
    case "device": return describeDevice(a, vi);
    case "stop_task": return vi ? "Dừng việc đang chạy" : "Stop the running task";
  }
}

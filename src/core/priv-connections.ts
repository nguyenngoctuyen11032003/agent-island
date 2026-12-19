/**
 * "Island đang kết nối tới đâu" (Prompt 14.5). THUẦN: không electron, không fs, không mạng. Nhận ảnh chụp cài đặt đã gộp
 * (settings + features) và một ít thông tin chạy (tên máy chủ iCal/CalDAV, tài khoản đã đăng nhập) rồi trả danh sách kết nối.
 *
 * Nguyên tắc:
 *  - Danh sách miền lấy từ MÃ NGUỒN thật (NET_HOST_REGISTRY, NET_CALL_SITES). Test `tests/priv/net-scan.test.ts` quét `src/main`
 *    và ĐỎ khi xuất hiện một miền hay một lệnh gọi mạng mới chưa khai báo ở đây: kết nối mới không được lọt qua âm thầm.
 *  - Chỉ ghi TÊN MÁY CHỦ (không đường dẫn, tham số, cổng, token, tên đăng nhập). Địa chỉ do người dùng nhập đi qua `hostOnly`.
 *  - `label`, `purpose`, `sends` là KHÓA i18n của renderer/priv/i18n.ts (`<label>`, `<label>_p`, `<label>_s`); renderer dựng vi/en.
 *  - Liệt kê cả kết nối đang tắt ("sẽ gọi nếu bạn bật") kèm cờ `enabled`, để người dùng thấy toàn cảnh.
 */
import type { NetConnectionId, NetConnectionView } from "./m10-types";

/** Bản mở rộng tương thích hợp đồng: `local` = island KHÔNG tự gọi mạng (chỉ chạy công cụ có sẵn trên máy). */
export interface NetConnectionViewX extends NetConnectionView { local?: boolean; /** Chỉ mở/gọi khi người dùng bấm nút (rồi tự đóng): luôn `enabled=false`. */ onDemand?: boolean }

/** Phần cài đặt đã gộp mà lõi đọc (Settings của main, hoặc bản sao renderer). Không bao giờ chứa bí mật. */
export interface ConnSettingsSnapshot {
  modules?: Record<string, boolean>;
  assistantProvider?: string;
  approveFromIsland?: boolean;
  features?: Record<string, unknown>;
}
/** Thông tin lúc chạy mà cài đặt không có (link iCal và tài khoản được lưu mã hóa riêng). Chỉ đưa TÊN MÁY CHỦ vào đây. */
export interface ConnRuntime {
  icalHosts?: string[];
  caldavHosts?: string[];
  calendarAccounts?: Array<"google" | "graph" | "caldav">;
}

// ───────────────────────── Danh sách khai báo (nguồn sự thật cho test quét mã) ─────────────────────────
export type HostKind = "connect" | "redirect" | "link" | "namespace";
export interface HostEntry { kind: HostKind; /** Slug các dòng trong bảng dùng miền này (khớp `label` bỏ tiền tố `conn_`). */ rows: string[]; note: string }

/**
 * Mọi miền xuất hiện trong `src/main` (chuỗi mã nguồn, không tính chú thích).
 *  connect   = island tự mở kết nối tới đó.
 *  redirect  = không có trong mã nhưng là đích chuyển hướng của một miền `connect` (vd. tệp cập nhật GitHub).
 *  link      = chỉ là liên kết mở bằng trình duyệt của bạn (openExternal) hoặc văn bản trợ giúp, island không gọi.
 *  namespace = định danh XML/ngôn ngữ, không phải địa chỉ truy cập.
 */
export const NET_HOST_REGISTRY: Readonly<Record<string, HostEntry>> = {
  "github.com": { kind: "connect", rows: ["update", "tts_dl", "voice_dl"], note: "bản phát hành (latest.json, trình cài), tệp giọng đọc Piper" },
  "*.githubusercontent.com": { kind: "redirect", rows: ["update", "tts_dl", "voice_dl"], note: "GitHub chuyển hướng tệp tải về sang máy chủ này" },
  "api.github.com": { kind: "connect", rows: ["voice_dl"], note: "tra bản whisper.cpp mới nhất khi bạn bấm Tải" },
  "huggingface.co": { kind: "connect", rows: ["tts_dl", "voice_dl"], note: "mô hình giọng nói tải một lần khi bạn bấm Tải" },
  "*.huggingface.co": { kind: "redirect", rows: ["tts_dl", "voice_dl"], note: "Hugging Face chuyển hướng tệp lớn sang CDN" },
  "lrclib.net": { kind: "connect", rows: ["lyrics"], note: "lời bài hát" },
  "api.anthropic.com": { kind: "connect", rows: ["assistant_api", "work_api"], note: "trợ lý dùng khóa API riêng của bạn" },
  "api.linear.app": { kind: "connect", rows: ["la_linear"], note: "connector Linear (chỉ đọc)" },
  "accounts.google.com": { kind: "connect", rows: ["cal_google"], note: "đăng nhập Google (OAuth)" },
  "oauth2.googleapis.com": { kind: "connect", rows: ["cal_google", "tasks_google"], note: "đổi/làm mới/thu hồi token Google" },
  "www.googleapis.com": { kind: "connect", rows: ["cal_google"], note: "Google Calendar" },
  "tasks.googleapis.com": { kind: "connect", rows: ["cal_google", "tasks_google"], note: "Google Tasks" },
  "login.microsoftonline.com": { kind: "connect", rows: ["cal_graph", "tasks_ms"], note: "đăng nhập Microsoft (OAuth)" },
  "graph.microsoft.com": { kind: "connect", rows: ["cal_graph", "tasks_ms"], note: "Microsoft Graph (Lịch, To Do)" },
  "caldav.icloud.com": { kind: "connect", rows: ["cal_caldav"], note: "gợi ý sẵn cho CalDAV iCloud" },
  "caldav.fastmail.com": { kind: "connect", rows: ["cal_caldav"], note: "gợi ý sẵn cho CalDAV Fastmail" },
  "downloads.claude.ai": { kind: "connect", rows: ["cli_dl"], note: "tải Claude Code chính thức khi bạn bấm Cài đặt và đăng nhập (kiểm mã băm)" },
  "registry.npmjs.org": { kind: "connect", rows: ["cli_dl"], note: "tải Codex chính thức (gói npm của OpenAI, kiểm mã băm) khi bạn bấm Cài đặt và đăng nhập" },
  "duckduckgo.com": { kind: "link", rows: [], note: "tìm kiếm mở bằng trình duyệt của bạn (openExternal), island không gọi" },
  "claude.com": { kind: "link", rows: [], note: "đường dẫn trợ giúp trong thông báo lỗi" },
  "apple.com": { kind: "namespace", rows: [], note: "không gian tên XML của CalDAV" },
  "www.w3.org": { kind: "namespace", rows: [], note: "không gian tên SVG trong trang liên kết điện thoại" },
};

export type NetPrimitive = "fetch" | "http-request" | "websocket" | "listen" | "wide-bind";
export interface CallSite { primitives: NetPrimitive[]; /** Slug dòng trong bảng. */ rows: string[]; why: string }

/**
 * Mọi tệp trong `src/main` chứa lệnh gọi mạng ra ngoài, mở cổng nghe, hoặc bind mọi giao diện. Thêm tệp mới có các lệnh đó mà
 * chưa khai báo ở đây thì `tests/priv/net-scan.test.ts` báo đỏ.
 */
export const NET_CALL_SITES: Readonly<Record<string, CallSite>> = {
  "src/main/updater.ts": { primitives: ["fetch"], rows: ["update"], why: "tải latest.json và trình cài từ GitHub Releases" },
  "src/main/providers/cli-setup.ts": { primitives: ["fetch"], rows: ["cli_dl"], why: "tải Claude/Codex CLI chính thức một lần khi bạn bấm Cài đặt và đăng nhập (chỉ hai máy chủ cố định, https, kiểm mã băm)" },
  "src/main/features/providers.ts": { primitives: ["fetch"], rows: ["cli_dl"], why: "đưa net.fetch (theo proxy của Windows) cho bộ cài CLI ở trên" },
  "src/main/modules/lyrics.ts": { primitives: ["fetch"], rows: ["lyrics"], why: "LRCLIB: tên bài, nghệ sĩ, thời lượng" },
  "src/main/features/media-extras.ts": { primitives: ["fetch"], rows: ["lyrics"], why: "đưa fetch toàn cục cho module lời bài hát" },
  "src/main/modules/assistant.ts": { primitives: ["fetch"], rows: ["assistant_api"], why: "API Anthropic khi chọn nhà cung cấp API" },
  "src/main/features/work.ts": { primitives: ["fetch"], rows: ["work_api"], why: "đưa fetch toàn cục cho đường API của Chế độ làm việc (chỉ chạy khi bạn tự bật và xác nhận tính phí)" },
  "src/main/providers/agent/api-loop.ts": { primitives: ["fetch"], rows: ["work_api"], why: "Messages API của Anthropic cho điều khiển máy bằng khóa API (mặc định tắt, tính phí theo lượng dùng)" },
  "src/main/providers/agent/cu-link.ts": { primitives: ["fetch"], rows: ["cu_server"], why: "gọi cổng điều khiển máy 127.0.0.1 của chính app (loopback, token riêng mỗi phiên)" },
  "src/main/modules/tts.ts": { primitives: ["fetch"], rows: ["tts_dl"], why: "tải giọng đọc Piper một lần khi bạn bấm" },
  "src/main/modules/voice.ts": { primitives: ["fetch", "listen"], rows: ["voice_dl", "voice_local"], why: "tải mô hình khi bạn bấm; máy chủ nhận dạng chỉ 127.0.0.1" },
  "src/main/calendar/http.ts": { primitives: ["http-request"], rows: ["cal_google", "cal_graph", "cal_caldav"], why: "HTTP cho nhà cung cấp lịch có tài khoản" },
  "src/main/calendar/oauth.ts": { primitives: ["listen"], rows: ["cal_google", "cal_graph"], why: "cổng loopback 127.0.0.1 nhận mã đăng nhập OAuth, đóng ngay sau khi xong" },
  "src/main/modules/calendar.ts": { primitives: ["fetch", "http-request"], rows: ["cal_ical"], why: "tải link iCal do bạn dán (chỉ https)" },
  "src/main/app/tools-wire.ts": { primitives: ["fetch"], rows: ["tasks_google", "tasks_ms"], why: "net.fetch cho Google Tasks/Microsoft To Do (chưa có token nên chưa gọi)" },
  "src/main/tasks/http.ts": { primitives: ["fetch"], rows: ["tasks_google", "tasks_ms"], why: "adapter việc cần làm" },
  "src/main/tasks/service.ts": { primitives: ["fetch"], rows: ["tasks_google", "tasks_ms"], why: "adapter việc cần làm" },
  "src/main/tasks/types.ts": { primitives: ["fetch"], rows: ["tasks_google", "tasks_ms"], why: "kiểu `fetch` truyền vào adapter (không gọi)" },
  "src/main/features/task.ts": { primitives: ["fetch"], rows: ["tasks_google", "tasks_ms"], why: "nhận `fetch` do người tích hợp cấp (mặc định không có token nên không gọi)" },
  "src/main/la/runtime.ts": { primitives: ["fetch", "websocket"], rows: ["la_obs", "la_ha", "la_jira", "la_linear"], why: "đưa fetch/WebSocket cho connector Live Activity" },
  "src/main/la/supervisor.ts": { primitives: ["fetch", "websocket"], rows: ["la_obs", "la_ha"], why: "chuyển WebSocket cho connector" },
  "src/main/la-int/obs/connector.ts": { primitives: ["websocket"], rows: ["la_obs"], why: "obs-websocket tới địa chỉ bạn nhập" },
  "src/main/la-int/ha/connector.ts": { primitives: ["websocket"], rows: ["la_ha"], why: "Home Assistant WebSocket tới địa chỉ bạn nhập" },
  "src/main/la/module.ts": { primitives: ["listen"], rows: ["la_server"], why: "mở/đóng cổng Live Activity (chỉ khi la.enabled)" },
  "src/main/la/server.ts": { primitives: ["fetch", "listen", "websocket"], rows: ["la_server"], why: "cổng Live Activity chỉ 127.0.0.1" },
  "src/main/la/ws.ts": { primitives: ["websocket"], rows: ["la_server"], why: "WebSocket máy chủ cho cổng Live Activity" },
  "src/main/server.ts": { primitives: ["listen"], rows: ["hook_server"], why: "máy chủ hook 127.0.0.1" },
  "src/main/cu/server.ts": { primitives: ["listen"], rows: ["cu_server"], why: "cổng điều khiển máy 127.0.0.1, chỉ mở trong phiên do bạn bắt đầu, token riêng mỗi phiên" },
  "src/main/phone/server.ts": { primitives: ["fetch", "listen"], rows: ["phone_pair"], why: "HTTPS ghép đôi điện thoại, chỉ giao diện bạn chọn" },
  "src/main/phone/page.ts": { primitives: ["fetch"], rows: ["phone_pair"], why: "mã chạy TRONG trình duyệt điện thoại, gọi lại chính máy này" },
  "src/main/shelf/share.ts": { primitives: ["listen", "wide-bind"], rows: ["shelf_share"], why: "liên kết chia sẻ tệp 10 phút trong LAN, chỉ khi bạn bấm" },
};

/** Hằng khóa i18n của từng dòng (kiểm bằng test: mọi khóa phát ra đều có trong từ điển vi+en). */
export const CONN_ROW_SLUGS = [
  "update", "cal_google", "cal_graph", "cal_ical", "cal_caldav", "tasks_google", "tasks_ms", "lyrics", "assistant_api", "assistant_cli",
  "la_ci", "la_obs", "la_ha", "la_jira", "la_linear", "la_server", "hook_server", "voice_local", "phone_pair", "shelf_share", "voice_dl", "tts_dl", "cu_server", "work_cli", "work_api", "cli_dl",
] as const;
export type ConnRowSlug = (typeof CONN_ROW_SLUGS)[number];

// ───────────────────────── Tiện ích ─────────────────────────
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const rec = (v: unknown): Record<string, unknown> => (isObj(v) ? v : {});
const on = (v: unknown): boolean => v === true;
const HOST_RE = /^(?:\*\.)?[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/;

/**
 * Rút TÊN MÁY CHỦ từ một địa chỉ hoặc tên máy do người dùng nhập. Bỏ giao thức, tên đăng nhập, mật khẩu, cổng, đường dẫn, tham số.
 * Không hợp lệ → "" (không bao giờ trả lại nguyên chuỗi người dùng nhập).
 */
export function hostOnly(input: unknown): string {
  if (typeof input !== "string") return "";
  const s = input.trim();
  if (!s || s.length > 2048 || /[\u0000-\u001f\u007f\s\\]/.test(s)) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
  let h: string;
  try { h = new URL(withScheme).hostname.toLowerCase(); } catch { return ""; }
  if (h.startsWith("[") || !HOST_RE.test(h)) return ""; // IPv6 và chuỗi lạ: không hiển thị
  return h;
}
const hostsOf = (xs: readonly unknown[] | undefined): string[] => [...new Set((xs ?? []).map(hostOnly).filter(Boolean))].sort();

/** Dòng chỉ chạy khi người dùng bấm nút (rồi tự đóng/xong): luôn `enabled=false`, `onDemand=true`. */
export const ON_DEMAND_ROWS: readonly ConnRowSlug[] = ["voice_local", "shelf_share", "voice_dl", "tts_dl", "cli_dl"];

interface Row {
  slug: ConnRowSlug; id: NetConnectionId; direction: NetConnectionView["direction"]; hosts: string[]; enabled: boolean; settingsPage?: string; local?: boolean;
}
const view = (r: Row): NetConnectionViewX => ({
  id: r.id, label: `conn_${r.slug}`, direction: r.direction, hosts: r.hosts, purpose: `conn_${r.slug}_p`, sends: `conn_${r.slug}_s`, enabled: r.enabled,
  ...(r.settingsPage ? { settingsPage: r.settingsPage } : {}), ...(r.local ? { local: true } : {}), ...(ON_DEMAND_ROWS.includes(r.slug) ? { onDemand: true } : {}),
});

/** Miền cố định của một dòng, lấy từ sổ đăng ký (cùng nguồn với test quét mã). */
export function hostsForRow(slug: ConnRowSlug): string[] {
  return Object.entries(NET_HOST_REGISTRY).filter(([, e]) => e.rows.includes(slug)).map(([h]) => h).sort();
}

/**
 * Dựng danh sách kết nối từ cài đặt hiện tại. Thứ tự cố định: ra ngoài, cục bộ/LAN. Không ném lỗi với dữ liệu lạ.
 * Dòng `enabled=false` là kết nối "sẽ gọi nếu bạn bật" hoặc "chỉ khi bạn bấm" (mô tả nằm trong chuỗi `_p`). Các cổng LAN mở theo yêu cầu
 * (liên kết duyệt quyền cũ, chia sẻ Kệ) và tải mô hình giọng nói luôn `enabled=false`: chỉ mở/gọi khi bạn bấm nút, rồi tự đóng.
 */
export function describeConnections(snap: ConnSettingsSnapshot, rt: ConnRuntime = {}): NetConnectionViewX[] {
  const m = rec(snap?.modules), f = rec(snap?.features);
  const modOn = (id: string, dflt = false): boolean => (m[id] === undefined ? dflt : m[id] === true);
  const tasks = rec(f.tasks), media = rec(f.media), pairing = rec(f.pairing), la = rec(f.la);
  const integ = rec(la.integrations);
  const ci = rec(integ.ci), obs = rec(integ.obs), ha = rec(integ.ha), jira = rec(integ.jira), lin = rec(integ.linear);
  const accounts = new Set(rt.calendarAccounts ?? []);
  const icalHosts = hostsOf(rt.icalHosts), caldavHosts = hostsOf(rt.caldavHosts);
  const calOn = modOn("calendar");
  const laOn = on(la.enabled) && modOn("liveactivity", true);
  const apiMode = snap?.assistantProvider === "api";
  const assistantOn = modOn("assistant", true);
  const work = rec(f.work), workApi = rec(work.api);
  const workOn = on(work.enabled);

  const rows: Row[] = [
    { slug: "update", id: "update", direction: "out", hosts: hostsForRow("update"), enabled: modOn("updater"), settingsPage: "updates" },
    { slug: "cal_google", id: "calendar-google", direction: "out", hosts: hostsForRow("cal_google"), enabled: calOn && accounts.has("google"), settingsPage: "calendar" },
    { slug: "cal_graph", id: "calendar-graph", direction: "out", hosts: hostsForRow("cal_graph"), enabled: calOn && accounts.has("graph"), settingsPage: "calendar" },
    { slug: "cal_ical", id: "calendar-ical", direction: "out", hosts: icalHosts, enabled: calOn && icalHosts.length > 0, settingsPage: "calendar" },
    { slug: "cal_caldav", id: "other", direction: "out", hosts: caldavHosts, enabled: calOn && accounts.has("caldav"), settingsPage: "calendar" },
    { slug: "tasks_google", id: "tasks-google", direction: "out", hosts: hostsForRow("tasks_google"), enabled: on(tasks.enabled) && on(tasks.google), settingsPage: "tools" },
    { slug: "tasks_ms", id: "tasks-microsoft", direction: "out", hosts: hostsForRow("tasks_ms"), enabled: on(tasks.enabled) && on(tasks.microsoft), settingsPage: "tools" },
    { slug: "lyrics", id: "lyrics", direction: "out", hosts: hostsForRow("lyrics"), enabled: modOn("lyrics") && on(media.lyricsConsent), settingsPage: "peeks" },
    { slug: "assistant_api", id: "providers", direction: "out", hosts: hostsForRow("assistant_api"), enabled: apiMode && assistantOn, settingsPage: "assistant" },
    { slug: "assistant_cli", id: "assistant-cli", direction: "out", hosts: [], enabled: !apiMode && assistantOn, settingsPage: "assistant", local: true },
    { slug: "la_ci", id: "la-ci", direction: "in-loopback", hosts: [], enabled: laOn && on(ci.enabled), settingsPage: "live" },
    { slug: "la_obs", id: "la-obs", direction: "out", hosts: hostsOf([obs.host]), enabled: laOn && on(obs.enabled), settingsPage: "live" },
    { slug: "la_ha", id: "la-ha", direction: "out", hosts: hostsOf([ha.url]), enabled: laOn && on(ha.enabled), settingsPage: "live" },
    { slug: "la_jira", id: "la-jira", direction: "out", hosts: hostsOf([jira.baseUrl]), enabled: laOn && on(jira.enabled), settingsPage: "live" },
    { slug: "la_linear", id: "la-linear", direction: "out", hosts: hostsForRow("la_linear"), enabled: laOn && on(lin.enabled), settingsPage: "live" },
    { slug: "la_server", id: "other", direction: "in-loopback", hosts: [], enabled: laOn, settingsPage: "live" },
    { slug: "hook_server", id: "other", direction: "in-loopback", hosts: [], enabled: true, settingsPage: "advanced" },
    { slug: "voice_local", id: "other", direction: "in-loopback", hosts: [], enabled: false, settingsPage: "voice" },
    { slug: "phone_pair", id: "phone-lan", direction: "in-lan", hosts: [], enabled: on(pairing.enabled), settingsPage: "agents" },
    { slug: "shelf_share", id: "other", direction: "in-lan", hosts: [], enabled: false, settingsPage: "general" },
    { slug: "voice_dl", id: "other", direction: "out", hosts: hostsForRow("voice_dl"), enabled: false, settingsPage: "voice" },
    { slug: "tts_dl", id: "other", direction: "out", hosts: hostsForRow("tts_dl"), enabled: false, settingsPage: "voice" },
    { slug: "cu_server", id: "other", direction: "in-loopback", hosts: [], enabled: false, settingsPage: "cu" },
    { slug: "work_cli", id: "assistant-cli", direction: "out", hosts: [], enabled: workOn, settingsPage: "assistant", local: true },
    { slug: "work_api", id: "providers", direction: "out", hosts: hostsForRow("work_api"), enabled: workOn && on(workApi.enabled) && on(workApi.acknowledged), settingsPage: "assistant" },
    { slug: "cli_dl", id: "other", direction: "out", hosts: hostsForRow("cli_dl"), enabled: false, settingsPage: "assistant" },
  ];
  return rows.map(view);
}

/** Dòng nào đang gọi ra ngoài thật (tóm tắt cho tiêu đề trang). Kết nối `local` không tính. */
export function countActiveOutbound(list: readonly NetConnectionView[]): number {
  return list.filter((c) => c.enabled && c.direction === "out" && !(c as NetConnectionViewX).local).length;
}

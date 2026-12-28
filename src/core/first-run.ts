/**
 * Lần chạy đầu của MỘT BẢN CÀI / hồ sơ người dùng (Gói I, i-first). Hàm thuần: không I/O, không Electron.
 *
 * Gốc lỗi cũ: "đã làm quen chưa" chỉ nằm ở `~/.agent-island/config.json` (`onboarded`). Thư mục đó sống lâu hơn bản cài
 * (dữ liệu dev, bản cài trước, "giữ dữ liệu khi gỡ"), nên bản cài MỚI gặp `onboarded:true` còn sót và không bao giờ mở Hướng dẫn.
 * Nay thêm một dấu RIÊNG của hồ sơ app (`<userData>/first-run.json`, userData = %APPDATA%\Agent Island của bản cài) — gỡ cài đặt kèm
 * xóa dữ liệu thì dấu mất theo, cài đè/cập nhật thì dấu còn nguyên (không hiện lại).
 */

export type FirstRunState = "pending" | "done";
export interface FirstRunMarker { v: 1; state: FirstRunState; at: number; version: string }

/** Đọc dấu từ JSON thô; sai hình dạng → undefined (coi như chưa có). */
export function parseMarker(raw: unknown): FirstRunMarker | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  if (o.state !== "pending" && o.state !== "done") return undefined;
  return { v: 1, state: o.state, at: typeof o.at === "number" && Number.isFinite(o.at) ? o.at : 0, version: typeof o.version === "string" ? o.version.slice(0, 40) : "" };
}

export interface FirstRunInput {
  /** Dấu trong userData (undefined = chưa có tệp / hỏng). */
  marker: FirstRunMarker | undefined;
  /** `config.onboarded` đọc từ ~/.agent-island/config.json (dữ liệu có thể sống lâu hơn bản cài). */
  configOnboarded: boolean;
  /** Bật quy tắc theo hồ sơ: bản đóng gói, hoặc cờ thử AGENT_ISLAND_FIRST_RUN=1. Tắt (chạy từ mã nguồn) = quy tắc cũ chỉ theo config. */
  enforce: boolean;
}
export interface FirstRunDecision {
  /** Mở Hướng dẫn làm quen ở lần khởi động này. */
  show: boolean;
  /** Ghi dấu NGAY (chưa có dấu → "pending": chưa xong thì lần sau vẫn mở lại). */
  writeMarker?: "pending";
  /** Dữ liệu cũ nói "đã làm quen" nhưng hồ sơ này chưa: đặt lại `onboarded:false` (chỉ cờ này; dữ liệu khác giữ nguyên). */
  resetConfigFlag: boolean;
  reason: "legacy" | "done" | "pending" | "fresh-profile";
}

export function decideFirstRun(i: FirstRunInput): FirstRunDecision {
  if (!i.enforce) return { show: !i.configOnboarded, resetConfigFlag: false, reason: "legacy" };
  // Hồ sơ này đã hoàn tất: tôn trọng. Chỉ mở lại khi cấu hình bị xóa (config nói chưa làm quen).
  if (i.marker?.state === "done") return { show: !i.configOnboarded, resetConfigFlag: false, reason: "done" };
  if (i.marker?.state === "pending") return { show: true, resetConfigFlag: i.configOnboarded, reason: "pending" };
  return { show: true, writeMarker: "pending", resetConfigFlag: i.configOnboarded, reason: "fresh-profile" };
}

// ---------------------------------------------------------------- Chức năng Agent (module `agents`)

/**
 * `agentsPref`: ai quyết định hiện chức năng Agent.
 *  unset = chưa ai quyết (cài mới: ẩn, tự bật khi thấy phiên agent thật) · on = người dùng bật (hướng dẫn/Cài đặt) ·
 *  off = người dùng chủ động tắt (KHÔNG BAO GIỜ tự bật lại) · auto = app tự bật vì thấy phiên Claude/Codex (người dùng tắt được → off).
 */
export type AgentsPref = "unset" | "on" | "off" | "auto";
export const AGENTS_PREFS: readonly AgentsPref[] = ["unset", "on", "off", "auto"];
export const isAgentsPref = (v: unknown): v is AgentsPref => typeof v === "string" && (AGENTS_PREFS as readonly string[]).includes(v);

/**
 * Chuyển đổi một lần cho cấu hình ĐÃ CÓ (chưa có `agentsPref`): người dùng cũ giữ nguyên hiện trạng.
 * Khóa `modules.agents` vắng (cấu hình rất cũ/tối thiểu) = bật như hành vi cũ; đã bật → "on"; đã tắt → "off" (họ đã tắt: không tự bật lại).
 * Sửa trực tiếp `j` (đối tượng vừa đọc từ đĩa).
 */
export function migrateAgentsPref(j: Record<string, unknown>): void {
  const modules = j.modules && typeof j.modules === "object" && !Array.isArray(j.modules) ? { ...(j.modules as Record<string, unknown>) } : {};
  if (typeof modules.agents !== "boolean") modules.agents = true;
  j.modules = modules;
  if (!isAgentsPref(j.agentsPref)) j.agentsPref = modules.agents === true ? "on" : "off";
}

/** Người dùng đổi công tắc (Cài đặt/hướng dẫn): ghi nhớ lựa chọn. Không đổi thì giữ nguyên. */
export function prefAfterUserToggle(prevOn: boolean, nextOn: boolean, pref: AgentsPref): AgentsPref {
  if (prevOn === nextOn) return pref;
  return nextOn ? "on" : "off";
}

/** Tên phiên do chính Agent Island tạo khi "Thử ngay" (không phải phiên thật của người dùng). */
export const TEST_SESSION_PREFIX = "agent-island-test";

/** Phong bì hook có phải một phiên Claude/Codex THẬT không (agent mặc định "claude"; có session_id; không phải phiên thử). */
export function isRealAgentEvent(env: { agent?: string; payload?: unknown }): boolean {
  const agent = env.agent ?? "claude";
  if (agent !== "claude" && agent !== "codex") return false;
  const p = env.payload && typeof env.payload === "object" ? (env.payload as Record<string, unknown>) : {};
  const sid = typeof p.session_id === "string" ? p.session_id : typeof p.sessionId === "string" ? p.sessionId : "";
  if (!sid || sid.startsWith(TEST_SESSION_PREFIX)) return false;
  return typeof p.hook_event_name === "string" && p.hook_event_name.length > 0;
}

/** Agent đang tắt VÀ chưa ai quyết định (unset): được phép tự bật. `off` được tôn trọng. */
export const agentsUndecided = (s: { modules: Record<string, boolean | undefined>; agentsPref?: string }): boolean => s.modules.agents !== true && (s.agentsPref ?? "unset") === "unset";

/** Có nên tự bật chức năng Agent vì phiên agent thật vừa tới không. */
export function shouldAutoEnableAgents(s: { modules: Record<string, boolean | undefined>; agentsPref?: string }, env: { agent?: string; payload?: unknown }): boolean {
  return agentsUndecided(s) && isRealAgentEvent(env);
}

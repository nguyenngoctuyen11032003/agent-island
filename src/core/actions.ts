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
  | { type: "open"; query: string }
  | { type: "search"; query: string };

const FENCE = /```island-action\s*([\s\S]*?)```/g;
const MAX_TEXT = 300;

const clean = (v: unknown, max = MAX_TEXT) => String(v ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, max);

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
  if (r.type === "open") { const query = clean(r.query, 100); return query ? { type: "open", query } : null; }
  if (r.type === "search") { const query = clean(r.query, 200); return query ? { type: "search", query } : null; }
  return null;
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
    case "search": return vi ? `Tìm trên web: “${a.query}”` : `Search the web: “${a.query}”`;
  }
}

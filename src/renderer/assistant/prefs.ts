import { DEFAULT_CTX, type CtxPrefs } from "./outgoing-model";
import { isProvider, isValidModelId, type ModelChoice, type ModelRef } from "./models";

/** Sở thích chỉ thuộc giao diện Trợ lý (lưu localStorage, dùng chung island + Cài đặt cùng origin). */
export interface AssistantPrefs {
  /** Model mặc định toàn cục cho hội thoại mới. */
  model: ModelChoice;
  effort?: "low" | "medium" | "high";
  /** Bật mục "Tự động" thông minh (tắt → mục ẩn, dùng model mặc định). */
  auto: boolean;
  showCost: boolean;
  pins: string[];
  custom: ModelRef[];
  /** Model theo hội thoại (dự phòng khi chat:set-model chưa có ở main). */
  conv: Record<string, ModelRef>;
  /** Nguồn ngữ cảnh gửi kèm câu hỏi (công tắc hàng "Sẽ gửi"). Mặc định bật như trước; hộp thư không nằm ở đây (chọn tay từng lượt). */
  ctx: CtxPrefs;
  /** Đã bỏ ghim Haiku cũ một lần (cùng đợt với migrateAssistantModel1 ở main). Chọn lại Haiku sau đó thì được giữ. */
  model1?: true;
}

export const PREFS_KEY = "agent-island.assistant.prefs.v1";
export const DEFAULT_PREFS: AssistantPrefs = { model: "auto", auto: true, showCost: false, pins: [], custom: [], conv: {}, ctx: { ...DEFAULT_CTX }, model1: true };
const MAX_CONV = 300;

function ref(v: unknown): ModelRef | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  return isProvider(r.provider) && typeof r.id === "string" && (r.id === "" || isValidModelId(r.id)) ? { provider: r.provider, id: r.id } : null;
}

/** Đọc từ chuỗi JSON bất kỳ (có thể hỏng / bị sửa tay): luôn trả về giá trị hợp lệ. */
export function parsePrefs(raw: string | null): AssistantPrefs {
  let o: Record<string, unknown> = {};
  try { const v = raw ? JSON.parse(raw) : null; if (v && typeof v === "object" && !Array.isArray(v)) o = v as Record<string, unknown>; } catch { /* hỏng → mặc định */ }
  const oldPin = (r: ModelRef) => o.model1 !== true && r.provider === "claude" && /haiku/i.test(r.id);
  const saved = o.model === "auto" ? "auto" : ref(o.model) ?? DEFAULT_PREFS.model;
  const model = saved !== "auto" && oldPin(saved) ? "auto" : saved;
  const effort = o.effort === "low" || o.effort === "medium" || o.effort === "high" ? o.effort : undefined;
  const pins = Array.isArray(o.pins) ? o.pins.filter((p): p is string => typeof p === "string" && p.length <= 120).slice(0, 8) : [];
  const custom = Array.isArray(o.custom) ? o.custom.map(ref).filter((r): r is ModelRef => !!r).slice(0, 20) : [];
  const conv: Record<string, ModelRef> = {};
  if (o.conv && typeof o.conv === "object") {
    for (const [k, v] of Object.entries(o.conv as Record<string, unknown>).slice(-MAX_CONV)) { const r = ref(v); if (r && !oldPin(r) && k.length <= 100) conv[k] = r; }
  }
  const c = o.ctx && typeof o.ctx === "object" ? (o.ctx as Record<string, unknown>) : {};
  const ctx: CtxPrefs = { agents: c.agents !== false, calendar: c.calendar !== false };
  return { model, ...(effort ? { effort } : {}), auto: o.auto !== false, showCost: o.showCost === true, pins, custom, conv, ctx, model1: true };
}

export function loadPrefs(): AssistantPrefs {
  try { return parsePrefs(localStorage.getItem(PREFS_KEY)); } catch { return { ...DEFAULT_PREFS }; }
}
export function savePrefs(p: AssistantPrefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* đầy / bị chặn: bỏ qua, không làm hỏng giao diện */ }
}
/** Nghe thay đổi từ cửa sổ khác (Cài đặt ↔ island). */
export function onPrefsChange(cb: (p: AssistantPrefs) => void): () => void {
  const h = (e: StorageEvent) => { if (e.key === PREFS_KEY) cb(parsePrefs(e.newValue)); };
  window.addEventListener("storage", h);
  return () => window.removeEventListener("storage", h);
}

import { useSyncExternalStore } from "react";
import type { ModelInfo, ProviderId, ProviderStatus } from "../../core/provider-types";
import { PREFS_KEY } from "../assistant/prefs";
import type { ModelChoice } from "../assistant/models";
import * as io from "../assistant/transport";
import type { S } from "./ctx";

/*
 * Dữ liệu dùng chung cho trang Trợ lý AI (ux-set-assist):
 *  - kho nhỏ trạng thái nhà cung cấp + danh sách model (một lần tải cho cả hàng Nhà cung cấp lẫn hàng Model mặc định);
 *  - logic THUẦN của "Model mặc định" (một nguồn sự thật): đọc/ghi/đối chiếu giữa localStorage (usePrefs, dùng cho khung chat)
 *    và cài đặt ở main (features.assistant.provider/models + assistantModel cũ), để không bao giờ lệch nhau.
 */

export interface AssistantData { providers: ProviderStatus[] | null; models: ModelInfo[] | null; checking: boolean }

let state: AssistantData = { providers: null, models: null, checking: false };
let seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Kiểm tra lại cả trạng thái nhà cung cấp lẫn model (kết quả về muộn của lần cũ bị bỏ). */
export function refreshAssistantData(): void {
  const id = ++seq;
  state = { ...state, checking: true }; emit();
  void Promise.all([io.getProviders(), io.getModels()]).then(([providers, models]) => {
    if (id !== seq) return;
    state = { providers, models, checking: false }; emit();
  });
}

function subscribe(f: () => void): () => void {
  const first = subs.size === 0;
  subs.add(f);
  if (first) queueMicrotask(refreshAssistantData); // mở trang là kiểm tra lại: trạng thái luôn mới
  return () => { subs.delete(f); if (subs.size === 0) seq++; };
}

export function useAssistantData(): AssistantData {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Đặt lại kho (test). */
export function resetAssistantData(): void { seq++; state = { providers: null, models: null, checking: false }; emit(); }

/* ---------------------------------------------------------------- Model mặc định */

type AssistantFeat = { provider?: unknown; models?: unknown };
const asProvider = (v: unknown): ProviderId => (v === "codex" ? "codex" : "claude");
const featOf = (s: Pick<S, "features">): { provider: ProviderId; models: Record<ProviderId, string> } => {
  const f = (s.features?.assistant ?? {}) as AssistantFeat;
  const m = (f.models && typeof f.models === "object" ? f.models : {}) as Record<string, unknown>;
  return { provider: asProvider(f.provider), models: { claude: typeof m.claude === "string" ? m.claude : "", codex: typeof m.codex === "string" ? m.codex : "" } };
};

/**
 * Model mặc định đang có hiệu lực phía main (cho hỏi nhanh, giọng nói, lịch "hỏi"): provider mặc định + model của provider đó.
 * Model Claude cũ `assistantModel` là mặc định khi `models.claude` trống (đúng như main/providers/runtime.ts).
 */
export function mainDefault(s: Pick<S, "features" | "assistantModel">): { provider: ProviderId; id: string } {
  const f = featOf(s);
  const id = f.provider === "claude" ? f.models.claude || s.assistantModel || "" : f.models.codex;
  return { provider: f.provider, id };
}

/** Provider có hiệu lực: của model đã chọn; "Tự động" thì theo provider mặc định ở main. */
export function effectiveProvider(choice: ModelChoice, s: Pick<S, "features">): ProviderId {
  return choice === "auto" ? featOf(s).provider : choice.provider;
}

/**
 * Bản vá cài đặt khi chọn một model cụ thể làm mặc định: provider + model của provider đó; model Claude cũng ghi vào
 * `assistantModel` (chế độ API key và tương thích cũ) → hai nơi không thể lệch. "Tự động" không đổi gì ở main.
 */
export function defaultPatch(choice: ModelChoice, s: Pick<S, "features" | "assistantModel">): Partial<S> | null {
  if (choice === "auto") return null;
  const f = featOf(s);
  const patch: Partial<S> = { features: { assistant: { provider: choice.provider, models: { ...f.models, [choice.provider]: choice.id } } } };
  if (choice.provider === "claude") patch.assistantModel = choice.id;
  return patch;
}

/** Main đang khác lựa chọn trong localStorage? (khung chat chỉ cập nhật localStorage). Có → bản vá để main khớp lại, không thì null. */
export function syncPatch(choice: ModelChoice, s: Pick<S, "features" | "assistantModel">): Partial<S> | null {
  if (choice === "auto") return null;
  const cur = mainDefault(s);
  const f = featOf(s);
  const claudeOk = choice.provider !== "claude" || s.assistantModel === choice.id;
  if (cur.provider === choice.provider && f.models[choice.provider] === choice.id && claudeOk) return null;
  return defaultPatch(choice, s);
}

/** localStorage đã lưu một model mặc định chưa? (parsePrefs luôn trả "auto" khi thiếu nên không phân biệt được). */
export function hasStoredModel(raw: string | null): boolean {
  try { const v = raw ? (JSON.parse(raw) as Record<string, unknown>) : null; return !!v && typeof v === "object" && "model" in v; } catch { return false; }
}

/**
 * Di trú nhẹ một lần: người dùng từng đặt model Claude ở hàng cũ (assistantModel / features.assistant.models) nhưng localStorage
 * chưa có model mặc định → hàng gộp phải hiện đúng model đang thực sự được dùng, thay vì "Tự động".
 */
export function migrateChoice(raw: string | null, s: Pick<S, "features" | "assistantModel">): ModelChoice | null {
  if (hasStoredModel(raw)) return null;
  const m = mainDefault(s);
  return m.id ? { provider: m.provider, id: m.id } : null;
}

export const readStoredPrefs = (): string | null => { try { return localStorage.getItem(PREFS_KEY); } catch { return null; } };

/* ---------------------------------------------------------------- Đường dẫn CLI */

/** Đường dẫn tuyệt đối hợp lệ cho main (khớp settings-fragments/assistant.ts `path`): rỗng = tự tìm. */
export function validCliPath(v: string): boolean {
  const t = v.trim();
  return t === "" || (/^([A-Za-z]:[\\/]|\/)/.test(t) && !/[\u0000-\u001f"<>|]/.test(t) && t.length <= 400);
}

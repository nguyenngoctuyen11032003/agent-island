import type { ModelInfo, ModelTier, ProviderId, ProviderStatus } from "../../core/provider-types";
import { PROVIDER_IDS } from "../../core/provider-types";
import { fold, providerState, usable } from "./models";

/** Lý do chọn (hiện thành chú thích nhỏ; khóa i18n "assistant.why_<reason>"). */
export type AutoReason = "short" | "code" | "analysis" | "general";
export type AutoKind = AutoReason;

// Từ khóa lập trình chỉ tính khi đứng trong ngữ cảnh mã ("let x =", "function f(", "class A {", "import os", "select … from"):
// "let me know", "select a color", "return this jacket", "the function of the liver" là câu thường, không được đẩy lên model sâu.
const CODE_HINTS = /```|\b(?:const|def|async|await|npm|git|pip|docker)\b|\b(?:let|var)\s+[\w$]+\s*[=:;]|\bfunction\s*[\w$]*\s*\(|\bclass\s+\w+\s*(?:\{|\(|:|extends\b)|^\s*import\s+[\w.{*$]|\b(?:select|SELECT)\b.+\b(?:from|FROM)\b|\b(?:insert|INSERT)\s+(?:into|INTO)\b|=>|[{};]\s*$|\w+\(.*\)\s*[{:]|at \S+ \(\S+:\d+:\d+\)|Traceback|Exception|error TS\d+/m;
const ANALYSIS_HINTS = /\b(analy[sz]e|analysis|compare|explain|why|step by step|trade-?offs?|design|architecture|review|debug|refactor|plan|strategy|pros and cons)\b|phan tich|so sanh|giai thich|tai sao|vi sao|tung buoc|chi tiet|danh gia|thiet ke|kien truc|ke hoach|chien luoc|uu nhuoc|toi uu|sua loi|review/;

/** Phân loại câu hỏi bằng tín hiệu rẻ (độ dài, dấu hiệu code, từ khóa phân tích Việt/Anh). */
export function classify(text: string): AutoKind {
  const t = text.trim();
  const f = fold(t);
  if (CODE_HINTS.test(t) || (t.match(/\n/g)?.length ?? 0) >= 6) return "code";
  if (ANALYSIS_HINTS.test(f) || t.length > 320) return "analysis";
  if (t.length <= 90 && !t.includes("\n")) return "short";
  return "general";
}

const WANT: Record<AutoKind, ModelTier> = { short: "fast", general: "balanced", code: "deep", analysis: "deep" };
const FALLBACK: Record<ModelTier, ModelTier[]> = { fast: ["fast", "balanced", "deep"], balanced: ["balanced", "fast", "deep"], deep: ["deep", "balanced", "fast"] };

export interface AutoInput {
  text: string;
  models: ModelInfo[];
  /** Thiếu (kênh chat:providers chưa có) → coi như chưa rõ, vẫn thử được. */
  providers?: ProviderStatus[];
  /** Nhà cung cấp ưu tiên (mặc định Claude). */
  prefer?: ProviderId;
  /** Nhà cung cấp vừa lỗi (not_installed / not_logged_in / rate_limited…) → tránh nếu còn cái khác. */
  failed?: ProviderId;
}

export interface AutoPick {
  model: ModelInfo | null;
  reason: AutoReason;
  tier: ModelTier;
  /** Đã phải chuyển khỏi nhà cung cấp ưu tiên: giao diện hỏi xác nhận trước khi gửi. */
  switchedFrom?: ProviderId;
}

function bestOf(models: ModelInfo[], tier: ModelTier): ModelInfo | undefined {
  const pool = models.filter((m) => !m.custom);
  for (const t of FALLBACK[tier]) {
    const hit = pool.find((m) => m.tier === t);
    if (hit) return hit;
  }
  return pool[0] ?? models[0];
}

/** Chọn model "Tự động". Thuần, không đụng IPC: dễ test và gọi được mỗi lần gõ. */
export function pickAuto(input: AutoInput): AutoPick {
  const reason = classify(input.text);
  const tier = WANT[reason];
  const prefer = input.prefer ?? "claude";
  const order: ProviderId[] = [prefer, ...PROVIDER_IDS.filter((p) => p !== prefer)];
  const state = (p: ProviderId) => (input.providers ? providerState(input.providers.find((s) => s.id === p)) : "unknown");
  const ok = (p: ProviderId) => usable(state(p)) && p !== input.failed && input.models.some((m) => m.provider === p);
  const chosen = order.find(ok);
  if (!chosen) {
    // Không có nhà cung cấp nào dùng được: vẫn đề xuất model của nhà cung cấp ưu tiên (gửi sẽ ra lỗi có hướng dẫn).
    const any = order.find((p) => input.models.some((m) => m.provider === p));
    return { model: any ? bestOf(input.models.filter((m) => m.provider === any), tier) ?? null : null, reason, tier };
  }
  const model = bestOf(input.models.filter((m) => m.provider === chosen), tier) ?? null;
  return chosen === prefer ? { model, reason, tier } : { model, reason, tier, switchedFrom: prefer };
}

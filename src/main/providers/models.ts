import type { Effort, ModelInfo, ModelTier, ProviderId } from "../../core/provider-types";
import { EFFORTS } from "../../core/provider-types";

/**
 * Danh sách model mặc định — SỬA Ở ĐÂY khi CLI đổi alias. Người dùng ghi đè/thêm qua
 * ~/.agent-island/config.json › features.assistant.modelOverrides / customModels (không cần build lại).
 *
 * Claude: dùng ALIAS của CLI (luôn trỏ tới bản mới nhất) thay vì id cố định. `claude --help` (2.1.348):
 *   "--model <model>  Use an alias for the latest model (e.g. 'fable', 'opus', or 'sonnet') or a model's full name."
 *   "--effort <level> (low, medium, high, xhigh, max)". "haiku" cũng chạy được (thử thật → claude-haiku-5-5).
 * Codex: đọc ~/.codex/models_cache.json do CLI tự làm mới; không có cache → chỉ "Mặc định của Codex" + nhập tay.
 */
/**
 * Mặc định của TRỢ LÝ khi người dùng không chọn gì (model "" / effort ""): model tầng cân bằng ở mức suy nghĩ vừa, để không tốn token
 * theo mặc định của CLI (trên nhiều máy là model đắt nhất). Claude: alias "sonnet". Codex: dòng "-sol" đứng đầu cache của CLI.
 * Người dùng chọn tay model/effort khác thì theo đúng lựa chọn đó.
 */
export const DEFAULT_CLAUDE_MODEL = "sonnet";
export const DEFAULT_EFFORT = "medium";
/** Model Codex tầng cân bằng trong danh sách đã sắp theo ưu tiên; không có → "" (để CLI tự chọn). */
export const balancedCodexModel = (list: readonly { id: string }[]): string => list.find((m) => /-sol$/i.test(m.id))?.id ?? "";
/** Tầng suy từ tên model Codex (cache của CLI không ghi tầng). */
const codexTier = (slug: string): ModelTier | undefined => (/-sol$/i.test(slug) ? "balanced" : /-(luna|mini)$/i.test(slug) ? "fast" : /-astra$/i.test(slug) ? "deep" : undefined);

export interface ModelSpec {
  id: string;
  label?: string;
  description?: string;
  tier?: ModelTier;
  efforts?: string[];
  contextWindow?: number;
}

export const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export { claudeEffortFor } from "../../core/model-effort";

/**
 * Model dùng cho việc LÀM THẬT (hành động work/computer) từ chat: cài đặt trợ lý `workModel`.
 * "" = mặc định của CLI (không ép); "deep" = tầng sâu của provider (Claude → opus; Codex → mặc định của Codex); id khác = đúng id đó.
 * KHÔNG bao giờ do chọn model tự động (theo độ dài câu) quyết.
 */
export function resolveWorkModel(provider: ProviderId, setting: string | undefined): string {
  const s = (setting ?? "").trim();
  if (s === "deep") return provider === "claude" ? "opus" : "";
  return s && isModelId(s) ? s : "";
}

export const DEFAULT_MODELS: Record<ProviderId, ModelSpec[]> = {
  claude: [
    { id: "fable", label: "Fable", description: "Mạnh nhất, cho việc khó và dài", tier: "deep", efforts: [...CLAUDE_EFFORTS] },
    { id: "opus", label: "Opus", description: "Suy luận sâu, phân tích và viết mã", tier: "deep", efforts: [...CLAUDE_EFFORTS] },
    { id: "sonnet", label: "Sonnet", description: "Cân bằng tốc độ và chất lượng", tier: "balanced", efforts: [...CLAUDE_EFFORTS] },
    { id: "haiku", label: "Haiku", description: "Nhanh, rẻ, hỏi đáp ngắn", tier: "fast" },
  ],
  codex: [],
};

const DEFAULT_LABEL: Record<ProviderId, string> = { claude: "Mặc định (Sonnet · medium)", codex: "Mặc định (Sol · medium)" };
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:\-/[\]]{0,99}$/;
export const isModelId = (s: unknown): s is string => typeof s === "string" && MODEL_ID.test(s);
const EFFORT_LEVEL = /^[a-z]{2,12}$/;

/** Giao mức effort của CLI với low/medium/high của hợp đồng (trường `efforts` cũ). */
const contractEfforts = (levels?: string[]): Effort[] | undefined => {
  const e = (levels ?? []).filter((x): x is Effort => (EFFORTS as readonly string[]).includes(x));
  return e.length ? e : undefined;
};

export function toModelInfo(provider: ProviderId, s: ModelSpec, extra: Partial<ModelInfo> = {}): ModelInfo {
  const levels = s.efforts?.filter((x) => EFFORT_LEVEL.test(x));
  return {
    id: s.id, provider, label: s.label || s.id,
    ...(s.description ? { description: s.description } : {}),
    ...(s.tier ? { tier: s.tier } : {}),
    ...(contractEfforts(levels) ? { efforts: contractEfforts(levels) } : {}),
    ...(levels?.length ? { effortLevels: levels } : {}),
    ...(s.contextWindow ? { contextWindow: s.contextWindow } : {}),
    ...extra,
  };
}

interface CodexCacheModel {
  slug?: unknown; display_name?: unknown; description?: unknown; visibility?: unknown; priority?: unknown;
  supported_reasoning_levels?: Array<{ effort?: unknown }>; context_window?: unknown;
}

const prio = (v: unknown): number => { const n = typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN; return Number.isFinite(n) ? n : 999; };

/** ~/.codex/models_cache.json → ModelSpec[] (chỉ model visibility "list", theo priority). Sai định dạng → []. */
export function parseCodexCache(raw: unknown): ModelSpec[] {
  const models = (raw && typeof raw === "object" ? (raw as { models?: unknown }).models : undefined);
  if (!Array.isArray(models)) return [];
  return (models as CodexCacheModel[])
    .filter((m) => m && isModelId(m.slug) && m.visibility === "list")
    // priority 0 là ưu tiên cao nhất (không dùng `|| 999`, vì 0 là giá trị hợp lệ); thiếu/sai kiểu thì xếp cuối.
    .sort((a, b) => prio(a.priority) - prio(b.priority))
    .slice(0, 40)
    .map((m) => {
      const levels = Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels.map((l) => l?.effort).filter((e): e is string => typeof e === "string" && EFFORT_LEVEL.test(e)) : [];
      const cw = Number(m.context_window);
      const tier = codexTier(m.slug as string);
      return {
        ...(tier ? { tier } : {}),
        id: m.slug as string,
        label: typeof m.display_name === "string" ? m.display_name.slice(0, 60) : (m.slug as string),
        ...(typeof m.description === "string" ? { description: m.description.slice(0, 160) } : {}),
        ...(levels.length ? { efforts: levels } : {}),
        ...(Number.isFinite(cw) && cw > 0 ? { contextWindow: cw } : {}),
      };
    });
}

/**
 * Danh sách cuối: [mục mặc định "" (CLI tự chọn)] + (ghi đè nếu có, không thì cơ sở) + model người dùng thêm (custom, không trùng).
 */
export function buildModelList(provider: ProviderId, base: ModelSpec[], overrides: ModelSpec[] | undefined, custom: ModelSpec[]): ModelInfo[] {
  const main = overrides?.length ? overrides : base;
  const out: ModelInfo[] = [{ id: "", provider, label: DEFAULT_LABEL[provider], description: "Đủ tốt cho hầu hết việc và đỡ tốn token", isDefault: true }];
  const ids = new Set<string>([""]);
  for (const s of main) if (isModelId(s.id) && !ids.has(s.id)) { ids.add(s.id); out.push(toModelInfo(provider, s)); }
  for (const s of custom) if (isModelId(s.id) && !ids.has(s.id)) { ids.add(s.id); out.push(toModelInfo(provider, s, { custom: true })); }
  return out;
}

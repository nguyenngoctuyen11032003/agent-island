import type { ModelTier, ProviderId } from "../../core/provider-types";
import { defineFragment } from "./types";
import { int, oneOf, record, str } from "./validate";

/**
 * Cài đặt "assistant" — thuộc Agent A (xem OWNERSHIP.md). Main: fragmentOf(settings, assistant);
 * renderer: settings.features.assistant, lưu bằng settings:set { features: { assistant: { …phần đổi } } }.
 * Lưu ý: settings cũ `assistantProvider` ("cli"|"api"), `assistantModel`, `assistantWeb` vẫn dùng (index.ts/Settings.tsx);
 * `assistantModel` cũ là model Claude mặc định khi `models.claude` trống.
 */
export interface ModelSpecSetting { id: string; label?: string; description?: string; tier?: ModelTier; efforts?: string[] }
export interface CustomModelSetting extends ModelSpecSetting { provider: ProviderId }

export interface AssistantSettings {
  /** Provider mặc định cho hội thoại mới. */
  provider: ProviderId;
  /** Model mặc định theo provider ("" = để CLI tự chọn). */
  models: Record<ProviderId, string>;
  /** Mức effort mặc định ("" = mặc định của model). */
  effort: string;
  /** Đường dẫn file chạy tùy chỉnh (trống = tự tìm). */
  claudePath: string;
  codexPath: string;
  /** Thời gian tối đa một câu trả lời (giây). */
  timeoutSec: number;
  /** Model người dùng tự thêm. */
  customModels: CustomModelSetting[];
  /** Thay danh sách mặc định của provider (models.ts) nếu có. */
  modelOverrides: Partial<Record<ProviderId, ModelSpecSetting[]>>;
  /** M6: cho phép đưa tin hộp thư (từng mục do người dùng chọn, không nhạy cảm) vào ngữ cảnh. Mặc định TẮT. */
  inboxContext: boolean;
  /** G3: cho phép đưa "ghi nhớ" (các câu người dùng tự viết trong Cài đặt › Trợ lý) vào ngữ cảnh. Mặc định TẮT; vẫn có công tắc từng lượt ở hàng "Sẽ gửi:". */
  memoryContext: boolean;
  /**
   * "Tự làm khi được giao": việc người dùng giao qua tin nhắn/giọng nói (hành động `work`, `computer`) chạy NGAY, không chờ bấm thẻ.
   * Từng thao tác vẫn qua bộ duyệt (thao tác nguy hiểm luôn hỏi; điều khiển máy cần phiên người dùng đồng ý). Mặc định BẬT.
   */
  autoAct: boolean;
  /** Mức quyền khi trợ lý làm việc thật (hành động `work`): ask | edits | full. Mặc định full = an toàn chạy thẳng, nguy hiểm vẫn hỏi. */
  workLevel: "ask" | "edits" | "full";
  /**
   * Model cho việc LÀM THẬT từ chat (work/computer) khi người dùng không chọn tay model: "" = mặc định của CLI; "deep" = tầng sâu của provider
   * (Claude → opus); hoặc một id model. KHÔNG bao giờ do chọn tự động theo độ dài câu quyết.
   */
  workModel: string;
}

const PROVIDERS = ["claude", "codex"] as const;
const TIERS = ["fast", "balanced", "deep"] as const;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:\-/[\]]{0,99}$/;
const LEVEL = /^[a-z]{2,12}$/;
const PATH_MAX = 400;

const path = (v: unknown, d: string) => {
  const s = str(v, PATH_MAX, d).trim();
  // Chỉ đường dẫn tuyệt đối, không ký tự điều khiển / dấu nháy (đường dẫn này được spawn trực tiếp).
  return s === "" || (/^([A-Za-z]:[\\/]|\/)/.test(s) && !/[\u0000-\u001f"<>|]/.test(s)) ? s : d;
};

function spec(v: unknown): ModelSpecSetting | null {
  const r = record(v);
  if (typeof r.id !== "string" || !ID.test(r.id)) return null;
  const out: ModelSpecSetting = { id: r.id };
  if (typeof r.label === "string" && r.label.trim()) out.label = r.label.trim().slice(0, 60);
  if (typeof r.description === "string" && r.description.trim()) out.description = r.description.trim().slice(0, 160);
  if (typeof r.tier === "string" && (TIERS as readonly string[]).includes(r.tier)) out.tier = r.tier as ModelTier;
  if (Array.isArray(r.efforts)) {
    const e = r.efforts.filter((x): x is string => typeof x === "string" && LEVEL.test(x)).slice(0, 8);
    if (e.length) out.efforts = e;
  }
  return out;
}

const specs = (v: unknown, max: number) => (Array.isArray(v) ? v.map(spec).filter((x): x is ModelSpecSetting => !!x).slice(0, max) : undefined);

export const ASSISTANT_DEFAULTS: AssistantSettings = {
  provider: "claude",
  models: { claude: "", codex: "" },
  effort: "",
  claudePath: "",
  codexPath: "",
  timeoutSec: 300,
  customModels: [],
  modelOverrides: {},
  inboxContext: false,
  memoryContext: false,
  autoAct: true,
  workLevel: "full",
  workModel: "",
};

const assistant = defineFragment<AssistantSettings>({
  ns: "assistant",
  defaults: ASSISTANT_DEFAULTS,
  validate: (raw, fb) => {
    const r = record(raw);
    const m = record(r.models);
    const modelOf = (p: ProviderId) => (typeof m[p] === "string" && (m[p] === "" || ID.test(m[p] as string)) ? (m[p] as string) : fb.models[p]);
    const custom = Array.isArray(r.customModels)
      ? r.customModels.flatMap((x) => {
        const s = spec(x); const p = record(x).provider;
        return s && (PROVIDERS as readonly unknown[]).includes(p) ? [{ ...s, provider: p as ProviderId }] : [];
      }).slice(0, 30)
      : fb.customModels;
    const o = record(r.modelOverrides);
    const overrides: AssistantSettings["modelOverrides"] = "modelOverrides" in r ? {} : fb.modelOverrides;
    if ("modelOverrides" in r) for (const p of PROVIDERS) { const l = specs(o[p], 40); if (l?.length) overrides[p] = l; }
    return {
      provider: oneOf(r.provider, PROVIDERS, fb.provider),
      models: { claude: modelOf("claude"), codex: modelOf("codex") },
      effort: typeof r.effort === "string" && (r.effort === "" || LEVEL.test(r.effort)) ? r.effort : fb.effort,
      claudePath: path(r.claudePath, fb.claudePath),
      codexPath: path(r.codexPath, fb.codexPath),
      timeoutSec: int(r.timeoutSec, 30, 1800, fb.timeoutSec),
      customModels: custom,
      modelOverrides: overrides,
      inboxContext: r.inboxContext === true ? true : "inboxContext" in r ? false : fb.inboxContext,
      memoryContext: r.memoryContext === true ? true : "memoryContext" in r ? false : fb.memoryContext,
      autoAct: typeof r.autoAct === "boolean" ? r.autoAct : fb.autoAct,
      workLevel: oneOf(r.workLevel, ["ask", "edits", "full"] as const, fb.workLevel),
      workModel: typeof r.workModel === "string" && (r.workModel === "" || r.workModel === "deep" || ID.test(r.workModel)) ? r.workModel : fb.workModel,
    };
  },
  dataNotice: {
    vi: "Trợ lý chạy `claude` hoặc `codex` đã đăng nhập trên máy bạn; câu hỏi được gửi tới Anthropic/OpenAI qua CLI đó, tính vào gói của bạn.",
    en: "The assistant runs the `claude` or `codex` CLI you are signed in to; questions go to Anthropic/OpenAI through that CLI and count against your plan.",
  },
});
export default assistant;

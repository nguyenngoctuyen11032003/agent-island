import type { ModelInfo, ModelTier, ProviderId, ProviderStatus } from "../../core/provider-types";
import { PROVIDER_IDS } from "../../core/provider-types";
import { fold, providerState, usable } from "./models";

/** Lý do chọn (hiện thành chú thích nhỏ; khóa i18n "assistant.why_<reason>"). */
export type AutoReason = "short" | "code" | "analysis" | "task" | "general";
export type AutoKind = AutoReason;

// Từ khóa lập trình chỉ tính khi đứng trong ngữ cảnh mã ("let x =", "function f(", "class A {", "import os", "select … from"):
// "let me know", "select a color", "return this jacket", "the function of the liver" là câu thường, không được đẩy lên model sâu.
const CODE_HINTS = /```|\b(?:const|def|async|await|npm|git|pip|docker)\b|\b(?:let|var)\s+[\w$]+\s*[=:;]|\bfunction\s*[\w$]*\s*\(|\bclass\s+\w+\s*(?:\{|\(|:|extends\b)|^\s*import\s+[\w.{*$]|\b(?:select|SELECT)\b.+\b(?:from|FROM)\b|\b(?:insert|INSERT)\s+(?:into|INTO)\b|=>|[{};]\s*$|\w+\(.*\)\s*[{:]|at \S+ \(\S+:\d+:\d+\)|Traceback|Exception|error TS\d+/m;
const ANALYSIS_HINTS = /\b(analy[sz]e|analysis|compare|explain|why|step by step|trade-?offs?|design|architecture|review|debug|refactor|plan|strategy|pros and cons)\b|phan tich|so sanh|giai thich|tai sao|vi sao|tung buoc|chi tiet|danh gia|thiet ke|kien truc|ke hoach|chien luoc|uu nhuoc|toi uu|sua loi|review/;

// Câu GIAO VIỆC (tạo/sửa/cài/tìm/tóm tắt/dọn… một thứ gì đó trên máy): dù ngắn vẫn cần model đủ mạnh để viết đúng "task" cho agent và hiểu ý,
// nên không xuống tầng nhanh. (Model chạy việc làm thật không do tệp này quyết: xem ChatController.decide / cài đặt workModel.)
const TASK_OBJ = "file|tep|thu muc|folder|directory|desktop|downloads?|documents|o dia|man hinh|app|ung dung|trinh duyet|browser|website|web|trang web|excel|word|pdf|anh|hinh|script|lenh|command|npm|git|repo|ban sao|sao luu|backup|csv|bao cao|report|may tinh|may nay|computer|\\bpc\\b|test|build|code|ma nguon";
const TASK_HINTS = new RegExp(`\\b(?:tao|lam|sua|tim|tom tat|don dep|don(?!['’])|sap xep|doi ten|chuyen|xoa|tai|xuat|trich|gui|chay|mo|cai dat|dong goi|bien dich|dat lich|create|make|fix|find|search for|summari[sz]e|clean ?up|organi[sz]e|rename|move|delete|download|convert|extract|run|open|send|deploy|generate|scrape|compile)\\b.{0,40}(?:${TASK_OBJ})|\\b(?:cai dat|install|setup|set up|automate|tu dong hoa)\\b.{0,30}\\w|\\b(?:tao|lam|sua|tim|cai|xoa|mo|chay)\\b.{0,12}giup (?:minh|toi|em)`);

/** Phân loại câu hỏi bằng tín hiệu rẻ (độ dài, dấu hiệu code, từ khóa phân tích Việt/Anh). */
export function classify(text: string): AutoKind {
  const t = text.trim();
  const f = fold(t);
  if (CODE_HINTS.test(t) || (t.match(/\n/g)?.length ?? 0) >= 6) return "code";
  if (ANALYSIS_HINTS.test(f) || t.length > 320) return "analysis";
  if (TASK_HINTS.test(f)) return "task";
  if (t.length <= 90 && !t.includes("\n")) return "short";
  return "general";
}

// Câu ngắn KHÔNG xuống tầng nhanh: "vẽ thêm con gà", "mở phim X" ngắn nhưng cần hiểu đúng ý, và đo thật thì tầng nhanh không cho chữ đầu sớm hơn.
// Mọi loại đều ở tầng cân bằng (Sonnet / Sol): không tự nhảy lên model đắt. Cần sâu hơn thì người dùng chọn tay.
const WANT: Record<AutoKind, ModelTier> = { short: "balanced", general: "balanced", task: "balanced", code: "balanced", analysis: "balanced" };
const FALLBACK: Record<ModelTier, ModelTier[]> = { fast: ["fast", "balanced", "deep"], balanced: ["balanced", "deep", "fast"], deep: ["deep", "balanced", "fast"] };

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

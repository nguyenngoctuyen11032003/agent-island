import type { ModelInfo, ModelTier, ProviderId, ProviderStatus } from "../../core/provider-types";
import { PROVIDER_IDS } from "../../core/provider-types";

/** Model được chọn: một model cụ thể, hoặc "auto" (Tự động). */
export interface ModelRef { provider: ProviderId; id: string }
export type ModelChoice = ModelRef | "auto";

export const modelKey = (m: ModelRef): string => `${m.provider}/${m.id}`;
export const sameModel = (a: ModelChoice | null | undefined, b: ModelChoice | null | undefined): boolean =>
  a === b || (!!a && !!b && a !== "auto" && b !== "auto" && a.provider === b.provider && a.id === b.id);

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@\/\[\]-]{0,99}$/;
/** id model tự nhập: chỉ ký tự an toàn, ≤ 100 ký tự (main vẫn phải kiểm tra lại). */
export const isValidModelId = (id: string): boolean => ID.test(id);

export const isProvider = (v: unknown): v is ProviderId => typeof v === "string" && (PROVIDER_IDS as readonly string[]).includes(v);

/** Bỏ dấu + chữ thường để lọc/tìm: "Sâu" khớp "sau", "Đ" khớp "d". */
export const fold = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

export type ProviderState = "ready" | "login" | "missing" | "unknown";
/** Chấm trạng thái: xanh = sẵn sàng, vàng = chưa đăng nhập, xám = chưa cài; chưa biết (chưa có kênh) = "unknown". */
export function providerState(s: ProviderStatus | undefined): ProviderState {
  if (!s) return "unknown";
  if (!s.installed) return "missing";
  if (s.loggedIn === false) return "login";
  return "ready";
}
/** Nhà cung cấp có thể thử gửi: sẵn sàng hoặc chưa rõ (loggedIn "unknown" → lần chạy đầu sẽ quyết định). */
export const usable = (st: ProviderState): boolean => st === "ready" || st === "unknown";

/** Gộp danh sách model từ main với model người dùng tự thêm (không trùng). */
export function mergeCustom(models: ModelInfo[], custom: ModelRef[]): ModelInfo[] {
  const have = new Set(models.map((m) => modelKey(m)));
  const extra = custom.filter((c) => !have.has(modelKey(c))).map((c): ModelInfo => ({ id: c.id, provider: c.provider, label: c.id, custom: true }));
  return [...models, ...extra];
}

export function filterModels(models: ModelInfo[], query: string): ModelInfo[] {
  const q = fold(query.trim());
  if (!q) return models;
  const words = q.split(/\s+/);
  return models.filter((m) => {
    const hay = fold(`${m.label} ${m.id} ${m.description ?? ""} ${m.provider} ${m.tier ?? ""}`);
    return words.every((w) => hay.includes(w));
  });
}

export interface ModelGroup { id: "pinned" | ProviderId; items: ModelInfo[] }
const TIER_ORDER: Record<ModelTier, number> = { fast: 0, balanced: 1, deep: 2 };

/** Nhóm: "Đã ghim" (theo thứ tự ghim) rồi Claude, Codex. Trong nhóm: tầng nhanh → sâu, tự thêm ở cuối. Nhóm rỗng bị bỏ. */
export function groupModels(models: ModelInfo[], pins: string[]): ModelGroup[] {
  const pinned = pins.map((k) => models.find((m) => modelKey(m) === k)).filter((m): m is ModelInfo => !!m);
  const pinSet = new Set(pinned.map(modelKey));
  const rank = (m: ModelInfo) => (m.custom ? 10 : m.tier ? TIER_ORDER[m.tier] : 5);
  const groups: ModelGroup[] = [{ id: "pinned", items: pinned }];
  for (const p of PROVIDER_IDS) {
    groups.push({ id: p, items: models.filter((m) => m.provider === p && !pinSet.has(modelKey(m))).map((m, i) => ({ m, i })).sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).map((x) => x.m) });
  }
  return groups.filter((g) => g.items.length > 0);
}

/** Tên ngắn cho nút picker: bỏ tiền tố nhà cung cấp lặp lại ("Claude Sonnet 4" → "Sonnet 4"). */
export function shortName(m: Pick<ModelInfo, "label" | "id">): string {
  const s = (m.label || m.id).trim().replace(/^(claude|codex|openai)[\s-]+/i, "");
  return s.length > 22 ? `${s.slice(0, 21)}…` : s || m.id;
}

export function findModel(models: ModelInfo[], ref: ModelRef | null | undefined): ModelInfo | undefined {
  return ref ? models.find((m) => m.provider === ref.provider && m.id === ref.id) : undefined;
}

export function togglePin(pins: string[], key: string, max = 8): string[] {
  return pins.includes(key) ? pins.filter((k) => k !== key) : [key, ...pins].slice(0, max);
}

/** Chiều cao tối đa của popover chọn model theo chỗ trống bên dưới nút (px): chừa 6px tới đáy, không dưới 150, không quá 420. */
export const popMaxHeight = (room: number): number => Math.max(150, Math.min(Math.floor(room) - 6, 420));

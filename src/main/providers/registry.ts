import type { ChatProvider, ModelInfo, ProviderId, ProviderStatus, ProviderSuggestion, StreamErrorCode } from "../../core/provider-types";
import { PROVIDER_IDS } from "../../core/provider-types";
import { NAME } from "./errors";

/** Các lỗi "provider này không dùng được" — đáng gợi ý chuyển sang provider kia. */
const SWITCHABLE: readonly StreamErrorCode[] = ["not_installed", "not_logged_in", "rate_limited"];

export const isProviderId = (v: unknown): v is ProviderId => typeof v === "string" && (PROVIDER_IDS as readonly string[]).includes(v);

/** Tập provider + gợi ý chuyển. KHÔNG tự đổi provider: chỉ trả gợi ý để UI hỏi người dùng. */
export class ProviderRegistry {
  constructor(private readonly providers: Record<ProviderId, ChatProvider & { refresh?(): void }>) {}

  get(id: ProviderId): ChatProvider { return this.providers[id]; }

  refresh() { for (const p of Object.values(this.providers)) p.refresh?.(); }

  async statuses(fast = false): Promise<ProviderStatus[]> {
    return Promise.all(PROVIDER_IDS.map(async (id) => {
      const p = this.providers[id];
      try { return await (fast && p.detectFast ? p.detectFast() : p.detect()); }
      catch (e) { return { id, installed: false, loggedIn: "unknown" as const, error: (e as Error).message }; }
    }));
  }

  async models(id?: ProviderId): Promise<ModelInfo[]> {
    const ids = id ? [id] : PROVIDER_IDS;
    const lists = await Promise.all(ids.map((p) => this.providers[p].listModels().catch(() => [] as ModelInfo[])));
    return lists.flat();
  }

  /** Provider `failed` lỗi `code`: nếu provider kia đã cài và không chắc là chưa đăng nhập → gợi ý chuyển. */
  async suggestion(failed: ProviderId, code: StreamErrorCode, preferredModel?: (p: ProviderId) => string): Promise<ProviderSuggestion | undefined> {
    if (!SWITCHABLE.includes(code)) return undefined;
    for (const other of PROVIDER_IDS) {
      if (other === failed) continue;
      try {
        const st = await this.providers[other].detect();
        if (!st.installed || st.loggedIn === false) continue;
        const why = code === "rate_limited" ? "đã chạm giới hạn sử dụng" : code === "not_logged_in" ? "chưa đăng nhập" : "chưa được cài";
        return { provider: other, ...(preferredModel?.(other) ? { model: preferredModel(other) } : {}), reason: `${NAME[failed]} ${why}; ${NAME[other]} đang sẵn sàng.` };
      } catch { /* provider kia lỗi khi kiểm tra: không gợi ý */ }
    }
    return undefined;
  }
}

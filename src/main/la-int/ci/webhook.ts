/**
 * Bộ xử lý webhook của connector `ci` (POST /v1/webhook/:provider).
 * Thứ tự kiểm: cờ cấu hình (forbidden) → kích thước (too_large) → bí mật đã cấu hình + chữ ký/token (unauthorized) → JSON (bad_json) → ánh xạ.
 * Chưa có bí mật thì TỪ CHỐI mọi webhook: không bao giờ nhận không ký. Không ném, không ghi nội dung/bí mật ra log.
 */
import { mapGithubEventDetailed, type CiMapped } from "../../../core/lai-ci-github";
import { mapGitlabEventDetailed } from "../../../core/lai-ci-gitlab";
import type { LaCiSettings, LaError, LaErrorCode, LaResult, LaWebhookHandler, LaWebhookRequest, LiveActivityInput } from "../../../core/m9-types";
import { verifyGithubSignature, verifyGitlabToken } from "./verify";

/** Thân webhook tối đa (byte). Lớn hơn → too_large, không parse. */
export const CI_WEBHOOK_MAX_BODY = 64 * 1024;
export const CI_SECRET_KEYS = { github: "la.ci.github.secret", gitlab: "la.ci.gitlab.token" } as const;
export type CiProvider = keyof typeof CI_SECRET_KEYS;

const fail = (code: LaErrorCode, message: string, field?: string): { ok: false; error: LaError } => ({ ok: false, error: { code, message, ...(field ? { field } : {}) } });
/** Cùng một thông điệp cho thiếu bí mật / sai chữ ký để người gọi không dò được trạng thái cấu hình. */
const UNAUTH = "Xác thực webhook thất bại.";

const TRACK_MAX = 200;
/** Một sự kiện kết thúc được nhớ chừng này ms để chặn sự kiện "đang chạy" đến muộn đè lên kết quả. */
const FINISHED_MEMORY_MS = 10 * 60_000;
/** GitLab không báo số lần chạy (attempt luôn 1) nên không phân biệt được "đến muộn" với "chạy lại": chỉ coi là đến muộn trong khoảng ngắn sau khi kết thúc. */
const UNNUMBERED_LATE_MS = 15_000;

/** Nhớ activity đã trả ra (để `stop()` gỡ) và các lần chạy đã xong (chống sự kiện đến sai thứ tự). Có trần kích thước. */
export class CiTracker {
  private ids = new Map<string, number>();
  private finished = new Map<string, { attempt: number; until: number; at: number }>();

  /** true = bỏ qua: sự kiện "đang chạy" của một lần chạy đã kết thúc (cùng lần chạy hoặc cũ hơn). */
  shouldDrop(id: string, m: CiMapped, now: number): boolean {
    if (m.phase !== "running") return false;
    const f = this.finished.get(id);
    if (!f || f.until <= now || m.attempt > f.attempt) return false;
    // Nhà cung cấp không đánh số lần chạy (GitLab): chạy lại job cùng pipeline sau cửa sổ ngắn là sự kiện thật, không phải đến muộn.
    return !id.startsWith("ci:gitlab:") || now - f.at <= UNNUMBERED_LATE_MS;
  }
  record(id: string, m: CiMapped, now: number): void {
    this.prune(now);
    this.ids.delete(id);
    this.ids.set(id, now + m.input.expiresIn * 1000);
    if (m.phase === "done") { this.finished.delete(id); this.finished.set(id, { attempt: m.attempt, until: now + FINISHED_MEMORY_MS, at: now }); }
    else this.finished.delete(id);
    for (const map of [this.ids, this.finished] as Array<Map<string, unknown>>) {
      while (map.size > TRACK_MAX) map.delete(map.keys().next().value as string);
    }
  }
  /** Lấy mọi id còn theo dõi rồi xóa sạch. */
  drain(): string[] {
    const out = [...this.ids.keys()];
    this.ids.clear();
    this.finished.clear();
    return out;
  }
  size(): number { return this.ids.size; }
  private prune(now: number): void {
    for (const [k, until] of this.ids) if (until <= now) this.ids.delete(k);
    for (const [k, v] of this.finished) if (v.until <= now) this.finished.delete(k);
  }
}

const headerOf = (headers: LaWebhookRequest["headers"], name: string): string | undefined => {
  if (!headers || typeof headers !== "object") return undefined;
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === name) { const v = headers[k]; return typeof v === "string" ? v : undefined; }
  }
  return undefined;
};

export interface CiWebhookOptions { getConfig: () => LaCiSettings; tracker: CiTracker; /** true khi connector đã bị stop(): từ chối để không đẩy activity "ma". */ isStopped: () => boolean }

export function createCiWebhookHandlers(o: CiWebhookOptions): Record<CiProvider, LaWebhookHandler> {
  const make = (provider: CiProvider): LaWebhookHandler => (req, deps): LaResult<LiveActivityInput | null> => {
    try {
      if (o.isStopped()) return fail("disabled", "Connector CI đang tắt.");
      let cfg: LaCiSettings | undefined;
      try { cfg = o.getConfig(); } catch { cfg = undefined; }
      if (!cfg || cfg.enabled !== true || cfg[provider] !== true) return fail("forbidden", `Webhook ${provider} đang tắt trong cài đặt.`);

      const body = req && typeof req.body === "string" ? req.body : undefined;
      if (body === undefined) return fail("bad_json", "Thân webhook phải là chuỗi.");
      // Độ dài UTF-16 × 3 ≥ số byte UTF-8: chỉ cần đo chính xác khi thân có thể gần/vượt trần.
      if (body.length > CI_WEBHOOK_MAX_BODY || (body.length * 3 > CI_WEBHOOK_MAX_BODY && Buffer.byteLength(body, "utf8") > CI_WEBHOOK_MAX_BODY)) {
        return fail("too_large", "Thân webhook quá lớn.");
      }

      let secret: string | undefined;
      try { secret = deps.secrets.get(CI_SECRET_KEYS[provider]); } catch { secret = undefined; }
      if (!secret) return fail("unauthorized", UNAUTH);
      const ok = provider === "github"
        ? verifyGithubSignature(secret, body, headerOf(req.headers, "x-hub-signature-256"))
        : verifyGitlabToken(secret, headerOf(req.headers, "x-gitlab-token"));
      if (!ok) return fail("unauthorized", UNAUTH);

      let payload: unknown;
      try { payload = JSON.parse(body); } catch { return fail("bad_json", "Thân webhook không phải JSON hợp lệ."); }

      const event = provider === "github" ? headerOf(req.headers, "x-github-event") : headerOf(req.headers, "x-gitlab-event");
      if (provider === "github" && !event) return fail("bad_schema", "Thiếu header X-GitHub-Event.", "X-GitHub-Event");
      const r = provider === "github" ? mapGithubEventDetailed(event, payload) : mapGitlabEventDetailed(event, payload);
      if (!r.ok) return r;
      if (!r.value) return { ok: true, value: null };

      const now = deps.now();
      const id = r.value.input.id;
      if (o.tracker.shouldDrop(id, r.value, now)) return { ok: true, value: null };
      o.tracker.record(id, r.value, now);
      return { ok: true, value: r.value.input };
    } catch {
      // Phòng thủ: bất kỳ lỗi bất ngờ nào cũng thành lỗi nội bộ, không ném ra máy chủ và không kèm nội dung.
      return fail("internal", "Lỗi xử lý webhook.");
    }
  };
  return { github: make("github"), gitlab: make("gitlab") };
}

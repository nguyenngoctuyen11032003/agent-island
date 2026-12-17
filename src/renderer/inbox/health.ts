// Dải Source Health: chọn nguồn đang hỏng, mức nặng, số phút chưa đồng bộ, hành động sửa. Test: tests/inbox-ui/keys-health.test.ts.
import type { InboxHealthView } from "../../core/inbox-ipc";
import type { HealthReason, SourceStatus } from "../../core/inbox-types";

export interface HealthProblem {
  sourceId: string;
  label: string;
  status: SourceStatus;
  reason?: HealthReason;
  tone: "danger" | "warn";
  /** Số phút kể từ lần đồng bộ thành công cuối (chỉ khi ≥ 1). */
  staleMin?: number;
  /** Gợi ý việc cần làm (i18n "inbox.fix_<action>"). */
  action: "reauth" | "openSettings" | "openApp" | null;
  /** Câu của main (đã che bí mật); dùng khi không có reason để dịch. */
  message?: string;
  /** fixUri hợp lệ (ms-settings: / https) — chỉ khi đó mới hiện liên kết sửa nhanh. */
  fixable: boolean;
}

const BAD: Partial<Record<SourceStatus, { tone: "danger" | "warn"; rank: number }>> = {
  "needs-auth": { tone: "danger", rank: 3 },
  failing: { tone: "danger", rank: 2 },
  degraded: { tone: "warn", rank: 1 },
};

/** Chỉ ms-settings:<trang> hoặc https://<host>…, dài ≤ 2000. Không bao giờ http, file:, javascript:… */
export function isSafeFixUri(u: string | undefined): boolean {
  if (typeof u !== "string" || u.length > 2000) return false;
  return /^ms-settings:[a-z0-9-]*(?:[?#][^\s]*)?$/i.test(u) || /^https:\/\/[^\s/?#]+[^\s]*$/i.test(u);
}

function actionFor(h: InboxHealthView): HealthProblem["action"] {
  if (h.status === "needs-auth" || h.reason === "token-expired") return "reauth";
  if (h.reason === "app-notifications-off" || h.reason === "permission-revoked") return "openSettings";
  if (h.reason === "source-app-not-running") return "openApp";
  return null;
}

export function healthProblems(list: readonly InboxHealthView[], now: number): HealthProblem[] {
  const out: Array<HealthProblem & { rank: number }> = [];
  for (const h of list) {
    const b = BAD[h.status];
    if (!b) continue;
    const m = h.lastSuccessAt !== undefined ? Math.floor((now - h.lastSuccessAt) / 60_000) : undefined;
    out.push({
      sourceId: h.sourceId, label: h.label, status: h.status, reason: h.reason, tone: b.tone, rank: b.rank,
      staleMin: m !== undefined && m >= 1 ? m : undefined, action: actionFor(h), message: h.message, fixable: isSafeFixUri(h.fixUri),
    });
  }
  return out.sort((a, b) => b.rank - a.rank).map(({ rank: _r, ...x }) => x);
}

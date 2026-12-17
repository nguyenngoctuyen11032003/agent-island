/**
 * Connector `linear` (13.4): việc Linear được giao cho tôi + việc đến hạn. GraphQL `https://api.linear.app/graphql`, CHỈ ĐỌC (một truy vấn `query`).
 * Xác thực: header `Authorization: <khóa API cá nhân>` — KHÔNG có tiền tố "Bearer" (tài liệu Linear); chỉ token OAuth mới dùng `Bearer <token>`.
 * Connector này dùng khóa cá nhân. Token lấy từ deps.secrets.get("la.linear.token").
 */
import type { LaConnector, LaLinearSettings } from "../../../core/m9-types";
import { inspectLinear, LINEAR_DUE_ID, LINEAR_ENDPOINT, LINEAR_LIST_ID, LINEAR_QUERY, mapLinearIssues } from "../../../core/lai-linear-map";
import { createPollConnector, type PollPrepare } from "../../../core/lai-jira-poll";

export const LINEAR_SECRET_KEY = "la.linear.token";

export function createLinearConnector(getConfig: () => LaLinearSettings): LaConnector {
  return createPollConnector({
    id: "linear",
    label: "Linear",
    ids: [LINEAR_LIST_ID, LINEAR_DUE_ID],
    getPollMin: () => getConfig().pollMin,
    prepare: (deps): PollPrepare => {
      if (!deps.secrets.available()) return { ok: false, reason: "Linear: kho bí mật của Windows không dùng được" };
      const token = deps.secrets.get(LINEAR_SECRET_KEY)?.trim();
      if (!token || /[\r\n\0]/.test(token)) return { ok: false, reason: "Linear: chưa lưu khóa API" };
      return {
        ok: true,
        request: {
          url: LINEAR_ENDPOINT,
          init: { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: token }, body: JSON.stringify({ query: LINEAR_QUERY }) },
        },
      };
    },
    map: (json, now, tz, expires) => { const r = mapLinearIssues(json, now, tz, expires); return { [LINEAR_LIST_ID]: r.list, [LINEAR_DUE_ID]: r.due }; },
    inspect: inspectLinear,
  });
}

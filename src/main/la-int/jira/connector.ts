/**
 * Connector `jira` (13.4): số việc Jira Cloud được giao cho tôi + việc đến hạn. API chính thức (REST v3), token của người dùng, CHỈ ĐỌC.
 * Endpoint: `GET {baseUrl}/rest/api/3/search/jql?jql=…&fields=summary,duedate,status,priority&maxResults=20`
 * (`/rest/api/3/search` cũ đã bị Atlassian gỡ). Xác thực Basic `email:apiToken`; token lấy từ deps.secrets.get("la.jira.token").
 * Mọi thứ khác (timer, lùi dần, giới hạn, dọn) nằm ở lõi dùng chung `core/lai-jira-poll.ts`.
 */
import { DEFAULT_LA_SETTINGS, type LaConnector, type LaJiraSettings } from "../../../core/m9-types";
import { parseJiraBaseUrl } from "../../../core/lai-jira-url";
import { JIRA_DUE_ID, JIRA_FIELDS, JIRA_LIST_ID, mapJiraIssues } from "../../../core/lai-jira-map";
import { createPollConnector, type PollPrepare } from "../../../core/lai-jira-poll";

export const JIRA_SECRET_KEY = "la.jira.token";
export const JIRA_MAX_RESULTS = 20;
const JQL_MAX = 500;

export function createJiraConnector(getConfig: () => LaJiraSettings): LaConnector {
  return createPollConnector({
    id: "jira",
    label: "Jira",
    ids: [JIRA_LIST_ID, JIRA_DUE_ID],
    getPollMin: () => getConfig().pollMin,
    prepare: (deps): PollPrepare => {
      const cfg = getConfig();
      const b = parseJiraBaseUrl(cfg.baseUrl);
      if (!b.ok) return { ok: false, reason: b.reason === "empty" ? "Jira: chưa nhập địa chỉ" : "Jira: địa chỉ không hợp lệ (cần https, không kèm tên/mật khẩu)" };
      const email = typeof cfg.email === "string" ? cfg.email.trim() : "";
      if (!email || email.length > 200 || /[\r\n\0:]/.test(email)) return { ok: false, reason: "Jira: email không hợp lệ" };
      if (!deps.secrets.available()) return { ok: false, reason: "Jira: kho bí mật của Windows không dùng được" };
      const token = deps.secrets.get(JIRA_SECRET_KEY);
      if (!token || /[\r\n\0]/.test(token)) return { ok: false, reason: "Jira: chưa lưu token" };
      const jql = (typeof cfg.jql === "string" ? cfg.jql.trim() : "") || DEFAULT_LA_SETTINGS.integrations.jira.jql;
      const q = new URLSearchParams({ jql: jql.slice(0, JQL_MAX), fields: JIRA_FIELDS, maxResults: String(JIRA_MAX_RESULTS) });
      return {
        ok: true,
        request: {
          url: `${b.base}/rest/api/3/search/jql?${q.toString()}`,
          init: { method: "GET", headers: { Accept: "application/json", Authorization: `Basic ${Buffer.from(`${email}:${token}`, "utf8").toString("base64")}` } },
        },
      };
    },
    map: (json, now, tz, expires) => { const r = mapJiraIssues(json, now, tz, expires); return { [JIRA_LIST_ID]: r.list, [JIRA_DUE_ID]: r.due }; },
  });
}

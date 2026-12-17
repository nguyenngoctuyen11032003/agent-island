/**
 * Ánh xạ phản hồi Jira Cloud REST v3 (`GET /rest/api/3/search/jql`) → activity (13.4). Thuần, chịu được JSON lạ/thiếu trường.
 * Dạng phản hồi (tài liệu Atlassian): { issues: [{ id, key, fields: { summary, duedate: "YYYY-MM-DD"|null, status: { name }, priority: { name } } }], nextPageToken?, isLast? }.
 */
import type { LiveActivityInput } from "./m9-types";
import { cleanText, localTzOffsetMin, parseDay } from "./lai-jira-text";
import { buildWorkActivities, WORK_KEY_MAX, type WorkItem } from "./lai-jira-work";

export const JIRA_LIST_ID = "jira:assigned";
export const JIRA_DUE_ID = "jira:due";
/** Số việc tối đa đọc từ một phản hồi (chặn phản hồi to bất thường). */
export const JIRA_MAX_ISSUES = 50;
/** Trường tối thiểu xin từ Jira (endpoint mới chỉ trả `id` nếu không xin). */
export const JIRA_FIELDS = "summary,duedate,status,priority";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * @param tzOffsetMin phút lệch so với UTC, dương = phía đông (UTC+7 → 420). Vắng = múi giờ máy.
 * @param expiresInSec thời sống của activity (giây).
 */
export function mapJiraIssues(json: unknown, now: number, tzOffsetMin?: number, expiresInSec = 600): { list: LiveActivityInput | null; due: LiveActivityInput | null } {
  if (!isObj(json) || !Array.isArray(json.issues)) return { list: null, due: null };
  const items: WorkItem[] = [];
  for (const raw of json.issues.slice(0, JIRA_MAX_ISSUES)) {
    if (!isObj(raw)) continue;
    const key = cleanText(raw.key, WORK_KEY_MAX);
    if (!key) continue;
    const f = isObj(raw.fields) ? raw.fields : {};
    items.push({ key, title: cleanText(f.summary, 200), due: parseDay(f.duedate) });
  }
  const more = json.isLast === false || (typeof json.nextPageToken === "string" && json.nextPageToken.length > 0);
  const tz = typeof tzOffsetMin === "number" && Number.isFinite(tzOffsetMin) ? tzOffsetMin : localTzOffsetMin(now);
  return buildWorkActivities({ prefix: "jira", name: "Jira", items, more, now, tzOffsetMin: tz, expiresIn: expiresInSec });
}

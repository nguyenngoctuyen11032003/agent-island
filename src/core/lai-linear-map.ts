/**
 * Ánh xạ phản hồi GraphQL của Linear → activity (13.4). Thuần, chịu được JSON lạ/thiếu trường.
 * Dạng phản hồi: { data: { viewer: { assignedIssues: { nodes: [{ identifier, title, dueDate: "YYYY-MM-DD"|null, priority, state: { name } }], pageInfo: { hasNextPage } } } }, errors?: [...] }.
 */
import type { LiveActivityInput } from "./m9-types";
import { cleanText, localTzOffsetMin, parseDay } from "./lai-jira-text";
import { buildWorkActivities, WORK_KEY_MAX, type WorkItem } from "./lai-jira-work";

export const LINEAR_LIST_ID = "linear:assigned";
export const LINEAR_DUE_ID = "linear:due";
export const LINEAR_MAX_ISSUES = 50;
export const LINEAR_ENDPOINT = "https://api.linear.app/graphql";
/**
 * Truy vấn (cú pháp theo tài liệu Linear: `viewer.assignedIssues(filter, first, orderBy)`, bộ lọc `state.type` với `nin`).
 * Loại việc đã xong/đã hủy; 20 việc cập nhật gần nhất; chỉ xin các trường cần hiển thị.
 */
export const LINEAR_QUERY = 'query AgentIslandAssigned { viewer { assignedIssues(filter: { state: { type: { nin: ["completed", "canceled"] } } }, first: 20, orderBy: updatedAt) { nodes { identifier title dueDate priority state { name } } pageInfo { hasNextPage } } } }';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function mapLinearIssues(json: unknown, now: number, tzOffsetMin?: number, expiresInSec = 600): { list: LiveActivityInput | null; due: LiveActivityInput | null } {
  const data = isObj(json) && isObj(json.data) ? json.data : null;
  const viewer = data && isObj(data.viewer) ? data.viewer : null;
  const ai = viewer && isObj(viewer.assignedIssues) ? viewer.assignedIssues : null;
  if (!ai || !Array.isArray(ai.nodes)) return { list: null, due: null };
  const items: WorkItem[] = [];
  for (const raw of ai.nodes.slice(0, LINEAR_MAX_ISSUES)) {
    if (!isObj(raw)) continue;
    const key = cleanText(raw.identifier, WORK_KEY_MAX);
    if (!key) continue;
    items.push({ key, title: cleanText(raw.title, 200), due: parseDay(raw.dueDate) });
  }
  const more = isObj(ai.pageInfo) && ai.pageInfo.hasNextPage === true;
  const tz = typeof tzOffsetMin === "number" && Number.isFinite(tzOffsetMin) ? tzOffsetMin : localTzOffsetMin(now);
  return buildWorkActivities({ prefix: "linear", name: "Linear", items, more, now, tzOffsetMin: tz, expiresIn: expiresInSec });
}

/**
 * Lỗi GraphQL trong thân phản hồi (HTTP có thể là 200 hoặc 4xx): "auth" (sai khóa/không đủ quyền), "ratelimit", "fatal" (truy vấn bị từ chối, không có dữ liệu), "ok".
 * Không bao giờ trả/ghi nội dung thông báo lỗi.
 */
export function inspectLinear(json: unknown): "ok" | "auth" | "ratelimit" | "fatal" {
  if (!isObj(json) || !Array.isArray(json.errors) || json.errors.length === 0) return "ok";
  const tags = json.errors.flatMap((e): string[] => {
    const ex = isObj(e) && isObj(e.extensions) ? e.extensions : {};
    return [ex.code, ex.type].filter((x): x is string => typeof x === "string").map((x) => x.toLowerCase().replace(/[\s_-]/g, ""));
  });
  if (tags.some((t) => t.includes("authentication") || t.includes("forbidden") || t.includes("unauthor"))) return "auth";
  if (tags.some((t) => t.includes("ratelimit"))) return "ratelimit";
  const hasData = isObj(json.data) && isObj((json.data as Record<string, unknown>).viewer);
  return hasData ? "ok" : "fatal";
}

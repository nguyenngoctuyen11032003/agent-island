/**
 * Nguồn Google Tasks (REST API v1). Nhận `fetch` và `getToken` từ bên ngoài: KHÔNG đăng nhập, KHÔNG lưu token.
 * Đọc: users/@me/lists, lists/{id}/tasks (có việc đã xong, không có việc đã "xóa/ẩn"). Ghi: PATCH lists/{l}/tasks/{t} (cần scope `tasks`).
 * remoteId = "<listId>|<taskId>".
 */
import type { TaskItem } from "../../core/m8-types";
import { googlePatchBody, mapGoogleTask, splitRemoteKey } from "../../core/task-remote";
import { call, isFailure, parseJson } from "./http";
import type { PullResult, PushResult, RemoteTaskSource, SourceOptions } from "./types";

export const GOOGLE_TASKS_BASE = "https://tasks.googleapis.com/tasks/v1";
export const MAX_LISTS = 20;
export const MAX_PAGES_PER_LIST = 5;
export const MAX_TASKS_PER_SOURCE = 1000;
const enc = encodeURIComponent;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function createGoogleTasksSource(o: SourceOptions): RemoteTaskSource {
  const base = (o.baseUrl ?? GOOGLE_TASKS_BASE).replace(/\/+$/, "");
  const now = o.now ?? Date.now;
  return {
    id: "google",
    async pull(): Promise<PullResult> {
      let complete = true;
      const lists: Array<{ id: string }> = [];
      let page: string | undefined;
      for (let i = 0; i < 3; i++) {
        const r = await call(o, { url: `${base}/users/@me/lists?maxResults=100${page ? `&pageToken=${enc(page)}` : ""}`, method: "GET" });
        if (r.kind === "notfound") return { kind: "error", detail: "http-404", status: 404 };
        if (isFailure(r)) return r;
        if (r.kind !== "ok") return { kind: "error", detail: "unexpected" };
        const j = parseJson(r.text);
        if (!j) return { kind: "error", detail: "invalid-response" };
        for (const l of arr(j.items)) if (l && typeof l === "object" && typeof (l as { id?: unknown }).id === "string") lists.push({ id: (l as { id: string }).id });
        page = typeof j.nextPageToken === "string" ? j.nextPageToken : undefined;
        if (!page) break;
        if (i === 2) complete = false;
      }
      if (lists.length > MAX_LISTS) { lists.length = MAX_LISTS; complete = false; }

      const tasks: TaskItem[] = [];
      for (const l of lists) {
        let tp: string | undefined;
        for (let p = 0; p < MAX_PAGES_PER_LIST; p++) {
          const r = await call(o, { url: `${base}/lists/${enc(l.id)}/tasks?showCompleted=true&showHidden=false&showDeleted=false&maxResults=100${tp ? `&pageToken=${enc(tp)}` : ""}`, method: "GET" });
          if (r.kind === "notfound") { complete = false; break; } // danh sách vừa bị xóa giữa chừng
          if (isFailure(r)) return r;
          if (r.kind !== "ok") return { kind: "error", detail: "unexpected" };
          const j = parseJson(r.text);
          if (!j) return { kind: "error", detail: "invalid-response" };
          for (const raw of arr(j.items)) {
            const t = mapGoogleTask(l.id, raw, now());
            if (!t) continue;
            if (tasks.length >= MAX_TASKS_PER_SOURCE) { complete = false; break; }
            tasks.push(t);
          }
          tp = typeof j.nextPageToken === "string" ? j.nextPageToken : undefined;
          if (!tp) break;
          if (p === MAX_PAGES_PER_LIST - 1) complete = false;
        }
        if (tasks.length >= MAX_TASKS_PER_SOURCE) break;
      }
      return { kind: "ok", tasks, complete };
    },
    async push(task: TaskItem): Promise<PushResult> {
      const k = task.remoteId ? splitRemoteKey(task.remoteId) : null;
      if (!k) return { kind: "error", detail: "bad-remote-id" };
      const r = await call(o, { url: `${base}/lists/${enc(k[0])}/tasks/${enc(k[1])}`, method: "PATCH", body: googlePatchBody(task) });
      if (r.kind === "notfound") return { kind: "gone" };
      if (isFailure(r)) return r;
      if (r.kind !== "ok") return { kind: "error", detail: "unexpected" };
      const j = parseJson(r.text);
      const u = j && typeof j.updated === "string" ? Date.parse(j.updated) : NaN;
      return { kind: "ok", ...(Number.isFinite(u) ? { updatedAt: u } : {}) };
    },
  };
}

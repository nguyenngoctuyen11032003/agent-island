/**
 * Nguồn Microsoft To Do (Microsoft Graph v1.0: /me/todo/lists/{id}/tasks). Nhận `fetch` và `getToken` từ bên ngoài:
 * KHÔNG đăng nhập, KHÔNG lưu token. Đọc cần `Tasks.Read`, ghi (PATCH) cần `Tasks.ReadWrite`. remoteId = "<listId>|<taskId>".
 * Liên kết phân trang `@odata.nextLink` chỉ được theo nếu cùng origin với gốc API (chống chuyển hướng token sang host lạ).
 */
import type { TaskItem } from "../../core/m8-types";
import { graphPatchBody, mapGraphTask, splitRemoteKey } from "../../core/task-remote";
import { call, isFailure, parseJson } from "./http";
import { MAX_LISTS, MAX_PAGES_PER_LIST, MAX_TASKS_PER_SOURCE } from "./google";
import type { Failure, PullResult, PushResult, RemoteTaskSource, SourceOptions } from "./types";

export const GRAPH_BASE = "https://graph.microsoft.com/v1.0";
const enc = encodeURIComponent;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function createMicrosoftTodoSource(o: SourceOptions): RemoteTaskSource {
  const base = (o.baseUrl ?? GRAPH_BASE).replace(/\/+$/, "");
  const origin = new URL(base).origin;
  const now = o.now ?? Date.now;
  const sameOrigin = (u: string): boolean => { try { return new URL(u).origin === origin; } catch { return false; } };

  return {
    id: "microsoft",
    async pull(): Promise<PullResult> {
      let complete = true;
      const lists: string[] = [];
      let url: string | undefined = `${base}/me/todo/lists?$top=20`;
      for (let i = 0; i < 3 && url; i++) {
        const r = await call(o, { url, method: "GET" });
        if (r.kind === "notfound") return { kind: "error", detail: "http-404", status: 404 };
        if (isFailure(r)) return r;
        if (r.kind !== "ok") return { kind: "error", detail: "unexpected" };
        const j = parseJson(r.text);
        if (!j) return { kind: "error", detail: "invalid-response" };
        for (const l of arr(j.value)) if (l && typeof l === "object" && typeof (l as { id?: unknown }).id === "string") lists.push((l as { id: string }).id);
        const next: unknown = j["@odata.nextLink"];
        url = typeof next === "string" ? next : undefined;
        if (url && !sameOrigin(url)) return { kind: "error", detail: "foreign-link" };
        if (url && i === 2) complete = false;
      }
      if (lists.length > MAX_LISTS) { lists.length = MAX_LISTS; complete = false; }

      const tasks: TaskItem[] = [];
      for (const id of lists) {
        let tu: string | undefined = `${base}/me/todo/lists/${enc(id)}/tasks?$top=100`;
        for (let p = 0; p < MAX_PAGES_PER_LIST && tu; p++) {
          const r = await call(o, { url: tu, method: "GET" });
          if (r.kind === "notfound") { complete = false; break; }
          if (isFailure(r)) return r satisfies Failure;
          if (r.kind !== "ok") return { kind: "error", detail: "unexpected" };
          const j = parseJson(r.text);
          if (!j) return { kind: "error", detail: "invalid-response" };
          for (const raw of arr(j.value)) {
            const t = mapGraphTask(id, raw, now());
            if (!t) continue;
            if (tasks.length >= MAX_TASKS_PER_SOURCE) { complete = false; break; }
            tasks.push(t);
          }
          const next: unknown = j["@odata.nextLink"];
          tu = typeof next === "string" ? next : undefined;
          if (tu && !sameOrigin(tu)) return { kind: "error", detail: "foreign-link" };
          if (tu && p === MAX_PAGES_PER_LIST - 1) complete = false;
        }
        if (tasks.length >= MAX_TASKS_PER_SOURCE) break;
      }
      return { kind: "ok", tasks, complete };
    },
    async push(task: TaskItem): Promise<PushResult> {
      const k = task.remoteId ? splitRemoteKey(task.remoteId) : null;
      if (!k) return { kind: "error", detail: "bad-remote-id" };
      const r = await call(o, { url: `${base}/me/todo/lists/${enc(k[0])}/tasks/${enc(k[1])}`, method: "PATCH", body: graphPatchBody(task) });
      if (r.kind === "notfound") return { kind: "gone" };
      if (isFailure(r)) return r;
      if (r.kind !== "ok") return { kind: "error", detail: "unexpected" };
      const j = parseJson(r.text);
      const u = j && typeof j.lastModifiedDateTime === "string" ? Date.parse(j.lastModifiedDateTime) : NaN;
      return { kind: "ok", ...(Number.isFinite(u) ? { updatedAt: u } : {}) };
    },
  };
}

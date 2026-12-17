/**
 * Gộp đồng bộ hai chiều ĐƠN GIẢN giữa danh sách cục bộ và một nguồn ngoài (Google Tasks / Microsoft To Do). Lõi thuần.
 *
 * Khóa ghép: (source, remoteId). `base[id]` = `updatedAt` của bản cục bộ ở lần cuối hai phía còn khớp nhau.
 * Bản cục bộ "chưa đồng bộ" (dirty) khi chưa có base hoặc `updatedAt > base[id]`.
 *  - Chỉ có ở xa: thêm vào (trừ khi người dùng đã ẩn nó: `hidden`).
 *  - Có cả hai, cục bộ sạch: lấy bản xa nếu nội dung (tiêu đề/xong/hạn) khác.
 *  - Có cả hai, cục bộ chưa đồng bộ: bản NÀO `updatedAt` mới hơn thắng (bằng nhau thì cục bộ thắng); cục bộ thắng → đưa vào `pushes`.
 *  - Chỉ có ở cục bộ (xa không còn, tức đã xóa/ẩn phía xa) và danh sách xa ĐẦY ĐỦ (`complete`):
 *      sạch → xóa theo; chưa đồng bộ → KHÔNG xóa, tách thành việc cục bộ (`source: "local"`, bỏ remoteId) để không mất công người dùng.
 *    Danh sách xa bị cắt (`complete=false`) → giữ nguyên mọi thứ không thấy.
 *  - `calendarEventId` (liên kết) là dữ liệu riêng của máy này: luôn giữ bản cục bộ.
 */
import type { TaskItem } from "./m8-types";
import type { RemoteSource } from "./task-model";
import { remoteLocalId } from "./task-model";

export type SyncBase = Record<string, number>;

export interface MergeInput {
  source: RemoteSource;
  local: readonly TaskItem[];
  /** Việc đọc từ nguồn: source = `source`, có remoteId. Phần tử sai nguồn/thiếu remoteId bị bỏ qua. */
  remote: readonly TaskItem[];
  base: Readonly<SyncBase>;
  /** Đã đọc hết mọi danh sách/trang (không bị cắt bởi trần). */
  complete: boolean;
  /** remoteId mà người dùng đã xóa khỏi máy này (không nhập lại). */
  hidden?: ReadonlySet<string>;
}
export interface MergeResult {
  tasks: TaskItem[];
  base: SyncBase;
  /** Việc cục bộ mới hơn bản xa, cần đẩy lên. */
  pushes: TaskItem[];
  /** id việc đã bị tách thành việc cục bộ vì phía xa đã xóa mà máy này còn thay đổi chưa đồng bộ. */
  detached: string[];
  /** id việc đã xóa vì phía xa đã xóa và máy này không có thay đổi nào. */
  removed: string[];
  changed: boolean;
}

export const isDirty = (t: Pick<TaskItem, "id" | "updatedAt">, base: Readonly<SyncBase>): boolean => base[t.id] === undefined || t.updatedAt > base[t.id]!;
/** Cùng nội dung (bỏ qua mốc thời gian và liên kết cục bộ). */
export const sameContent = (a: TaskItem, b: TaskItem): boolean => a.title === b.title && a.done === b.done && a.due === b.due;

function fromRemote(r: TaskItem, keep?: TaskItem): TaskItem {
  const t: TaskItem = { ...r, id: keep?.id ?? r.id };
  if (keep) { t.createdAt = keep.createdAt; if (keep.calendarEventId) t.calendarEventId = keep.calendarEventId; else delete t.calendarEventId; }
  return t;
}

export function mergeSource(inp: MergeInput): MergeResult {
  const { source } = inp;
  const base: SyncBase = { ...inp.base };
  const others = inp.local.filter((t) => t.source !== source);
  const mine = inp.local.filter((t) => t.source === source);
  const byKey = new Map<string, TaskItem>();
  for (const t of mine) if (t.remoteId) byKey.set(t.remoteId, t);

  const out: TaskItem[] = [...others];
  const pushes: TaskItem[] = [];
  const detached: string[] = [];
  const removed: string[] = [];
  const seen = new Set<string>();
  let changed = false;

  for (const r of inp.remote) {
    if (r.source !== source || !r.remoteId || seen.has(r.remoteId)) continue;
    seen.add(r.remoteId);
    if (inp.hidden?.has(r.remoteId)) continue;
    const l = byKey.get(r.remoteId);
    if (!l) { const t = fromRemote(r, undefined); t.id = remoteLocalId(source, r.remoteId); out.push(t); base[t.id] = t.updatedAt; changed = true; continue; }
    if (sameContent(l, r)) { out.push(l); base[l.id] = l.updatedAt; continue; }
    const dirty = isDirty(l, base);
    if (!dirty || r.updatedAt > l.updatedAt) { const t = fromRemote(r, l); out.push(t); base[l.id] = t.updatedAt; changed = true; continue; }
    out.push(l);
    pushes.push(l);
  }

  for (const l of mine) {
    if (l.remoteId && seen.has(l.remoteId)) continue;
    if (!l.remoteId) { out.push(l); continue; }
    if (inp.hidden?.has(l.remoteId)) { out.push(l); continue; }
    if (!inp.complete) { out.push(l); continue; }
    changed = true;
    if (isDirty(l, base)) {
      const t: TaskItem = { ...l, source: "local" };
      delete t.remoteId;
      out.push(t);
      detached.push(l.id);
    } else removed.push(l.id);
    delete base[l.id];
  }

  // Dọn base của việc không còn tồn tại.
  const alive = new Set(out.map((t) => t.id));
  for (const id of Object.keys(base)) if (!alive.has(id)) delete base[id];
  return { tasks: out, base, pushes, detached, removed, changed };
}

/** Sau khi đẩy thành công: ghi nhận mốc mới (nếu nguồn trả `updated` mới hơn thì dùng, để lần kéo sau không thấy "xa mới hơn"). */
export function markPushed(tasks: readonly TaskItem[], base: Readonly<SyncBase>, id: string, remoteUpdatedAt?: number): { tasks: TaskItem[]; base: SyncBase } {
  const b: SyncBase = { ...base };
  const next = tasks.map((t) => {
    if (t.id !== id) return t;
    const u = remoteUpdatedAt !== undefined && remoteUpdatedAt > t.updatedAt ? remoteUpdatedAt : t.updatedAt;
    b[id] = u;
    return u === t.updatedAt ? t : { ...t, updatedAt: u };
  });
  return { tasks: next, base: b };
}

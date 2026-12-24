// Sắp xếp / nhóm / tìm kiếm của bảng agent khi có 10–20 phiên (thuần, test không cần DOM). G2 (quản lý nhiều phiên).
// Không đổi dữ liệu của lõi (core/agent-board.ts): chỉ chọn và xếp lại các mục đã có theo ý người dùng.
import type { AgentBoard, BoardItem, BoardStatus } from "../../../core/agent-board";
import { heldOrder } from "../../../core/held-rows";
import type { Lang } from "../../i18n";
import { placeText, type BoardFilter } from "./model";

/** Cách xếp bảng: theo trạng thái (mặc định), nhóm theo dự án, hoặc phiên có động tĩnh gần nhất trước. */
export type SortMode = "status" | "project" | "recent";
export const SORT_MODES: readonly SortMode[] = ["status", "project", "recent"];
export const DEFAULT_SORT: SortMode = "status";
export const isSortMode = (v: unknown): v is SortMode => typeof v === "string" && (SORT_MODES as readonly string[]).includes(v);

/** Dữ liệu phụ của phiên (từ ảnh chụp) mà mục bảng không mang: dự án thật, lần động tĩnh cuối, nhắc lại, nhánh git. */
export interface ItemMeta {
  project?: string;
  lastEventAt?: number;
  startedAt?: number;
  snoozedUntil?: number;
  branch?: string;
}
export type MetaOf = (sessionId: string) => ItemMeta | undefined;

/** Bỏ dấu tiếng Việt + hạ chữ: "Đang chạy" ≈ "dang chay". */
export const foldText = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();

/** Chuỗi để tìm: tên phiên, dự án, việc/prompt, nơi chạy (và nhánh git nếu có). Không gồm câu hỏi/lỗi của agent. */
export function searchText(it: BoardItem, lang: Lang, meta?: ItemMeta): string {
  return foldText([it.dup ? `${it.name} #${it.dup}` : it.name, it.project, meta?.project, it.task, placeText(it, lang), meta?.branch].filter(Boolean).join(" \n "));
}

/** Mọi từ của truy vấn đều phải có mặt (không phân biệt dấu/hoa thường, không cần đúng thứ tự). Truy vấn rỗng = khớp hết. */
export function matchesQuery(it: BoardItem, query: string, lang: Lang, meta?: ItemMeta): boolean {
  const tokens = foldText(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const hay = searchText(it, lang, meta);
  return tokens.every((t) => hay.includes(t));
}

export type SectionKind = "status" | "project" | "flat";
export interface Section {
  /** Khóa ổn định (trạng thái, hoặc tên dự án đã bỏ dấu) cho React key và aria. */
  key: string;
  kind: SectionKind;
  status?: BoardStatus;
  /** Tên dự án (nhóm theo dự án); null = nhóm "không rõ dự án". */
  project?: string | null;
  items: BoardItem[];
  /** Số phiên Cần bạn trong nhóm (kể cả đã nhắc lại sau). */
  needs: number;
}

export interface ArrangeOptions {
  filter: BoardFilter;
  query: string;
  sort: SortMode;
  pinned: ReadonlySet<string>;
  lang: Lang;
  meta?: MetaOf;
  now?: number;
}

export interface Arranged {
  sections: Section[];
  /** Số mục sau khi lọc + tìm. */
  shown: number;
  /** Số mục chỉ lọc theo trạng thái (trước khi tìm): để nói "khớp 3/12". */
  total: number;
}

const STATUS_ORDER: readonly BoardStatus[] = ["needs", "running", "done", "idle"];

/** Ghim lên đầu (giữ nguyên thứ tự còn lại). */
export const pinFirst = (list: readonly BoardItem[], pinned: ReadonlySet<string>): BoardItem[] => [...list.filter((i) => pinned.has(i.sessionId)), ...list.filter((i) => !pinned.has(i.sessionId))];

const isSnoozed = (it: BoardItem, meta: MetaOf | undefined, now: number | undefined): boolean => {
  const u = it.status === "needs" ? meta?.(it.sessionId)?.snoozedUntil : undefined;
  return u !== undefined && (now === undefined || u > now);
};
/** Trong mục Cần bạn: phiên đã hẹn nhắc lại xuống cuối (vẫn nằm trong mục, không biến mất). Ghim vẫn đứng đầu. */
const snoozeLast = (list: BoardItem[], meta: MetaOf | undefined, now: number | undefined): BoardItem[] => {
  const a = list.filter((i) => !isSnoozed(i, meta, now)), b = list.filter((i) => isSnoozed(i, meta, now));
  return b.length ? [...a, ...b] : list;
};

const projectOf = (it: BoardItem, meta: MetaOf | undefined): string | null => {
  const p = (meta?.(it.sessionId)?.project ?? it.project ?? "").trim();
  return p && p !== "(không rõ)" ? p : null;
};

export function arrange(board: AgentBoard, o: ArrangeOptions): Arranged {
  const byFilter = o.filter === "all" ? board.items : board.items.filter((i) => i.status === o.filter);
  const items = o.query.trim() ? byFilter.filter((i) => matchesQuery(i, o.query, o.lang, o.meta?.(i.sessionId))) : byFilter;
  const base = { shown: items.length, total: byFilter.length };
  if (items.length === 0) return { sections: [], ...base };
  const needsOf = (l: BoardItem[]) => l.filter((i) => i.status === "needs").length;

  if (o.sort === "project") {
    const groups = new Map<string, { project: string | null; items: BoardItem[]; first: number }>();
    items.forEach((it, idx) => {
      const p = projectOf(it, o.meta);
      const k = p === null ? "" : foldText(p);
      const g = groups.get(k) ?? groups.set(k, { project: p, items: [], first: idx }).get(k)!;
      g.items.push(it);
    });
    const list = [...groups.entries()].map(([key, g]) => ({ key, ...g, needs: needsOf(g.items) }));
    // Nhóm có việc Cần bạn lên trước (theo mục khẩn nhất của lõi), rồi theo tên dự án; "không rõ" cuối cùng.
    list.sort((a, b) => Number(b.needs > 0) - Number(a.needs > 0) || (a.needs > 0 && b.needs > 0 ? a.first - b.first : 0) || (a.key === "" ? 1 : b.key === "" ? -1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return { sections: list.map((g) => ({ key: `p:${g.key}`, kind: "project" as const, project: g.project, items: pinFirst(g.items, o.pinned), needs: g.needs })), ...base };
  }

  if (o.sort === "recent") {
    const at = (i: BoardItem) => o.meta?.(i.sessionId)?.lastEventAt ?? i.since;
    const sorted = [...items].sort((a, b) => at(b) - at(a) || (a.sessionId < b.sessionId ? -1 : 1));
    return { sections: [{ key: "recent", kind: "flat", items: pinFirst(sorted, o.pinned), needs: needsOf(sorted) }], ...base };
  }

  // Theo trạng thái: tất cả → bốn mục; một trạng thái → danh sách phẳng.
  if (o.filter === "all") {
    const out: Section[] = [];
    for (const st of STATUS_ORDER) {
      const l = items.filter((i) => i.status === st);
      if (!l.length) continue;
      out.push({ key: st, kind: "status", status: st, items: pinFirst(st === "needs" ? snoozeLast(l, o.meta, o.now) : l, o.pinned), needs: st === "needs" ? l.length : 0 });
    }
    return { sections: out, ...base };
  }
  return { sections: [{ key: "flat", kind: "flat", items: pinFirst(o.filter === "needs" ? snoozeLast(items, o.meta, o.now) : items, o.pinned), needs: needsOf(items) }], ...base };
}

/**
 * AG-06: đang trỏ/focus vào bảng thì mọi hàng đứng yên (mục và thứ tự), nội dung lấy bản mới. Hàng biến mất giữ chỗ (`gone`),
 * hàng mới xuống một mục không tiêu đề ở CUỐI: không có gì chen vào phía trên con trỏ.
 */
export function holdSections(held: readonly Section[] | null, live: readonly Section[]): { sections: readonly Section[]; gone: ReadonlySet<string> } {
  if (!held?.length) return { sections: live, gone: new Set() };
  const rows = heldOrder(held.flatMap((s) => s.items), live.flatMap((s) => s.items), (i) => i.sessionId);
  const by = new Map(rows.map((r) => [r.item.sessionId, r]));
  const had = new Set(held.flatMap((s) => s.items.map((i) => i.sessionId)));
  const sections: Section[] = held.map((s) => ({ ...s, items: s.items.map((i) => by.get(i.sessionId)!.item) }));
  const added = rows.filter((r) => !had.has(r.item.sessionId)).map((r) => r.item);
  if (added.length) sections.push({ key: "held-new", kind: "flat", items: added, needs: added.filter((i) => i.status === "needs").length });
  return { sections, gone: new Set(rows.filter((r) => r.gone).map((r) => r.item.sessionId)) };
}

/** Thứ tự phẳng của mọi mục đang hiện (cho điều hướng mũi tên). */
export const flatIds = (sections: readonly Section[]): string[] => sections.flatMap((s) => s.items.map((i) => i.sessionId));

/** Hàng kế/trước trong danh sách phẳng (không vòng); null = đã ở đầu/cuối hoặc danh sách rỗng. */
export function stepId(ids: readonly string[], current: string | undefined, dir: 1 | -1 | "first" | "last"): string | null {
  if (ids.length === 0) return null;
  if (dir === "first") return ids[0]!;
  if (dir === "last") return ids[ids.length - 1]!;
  const i = current === undefined ? -1 : ids.indexOf(current);
  if (i < 0) return dir === 1 ? ids[0]! : ids[ids.length - 1]!;
  const n = i + dir;
  return n < 0 || n >= ids.length ? null : ids[n]!;
}

// ---------------------------------------------------------------- thao tác hàng loạt (chọn mục, không gọi gì)

/** Mục Xong chưa xem (để "Đánh dấu đã xem tất cả"). Không bao giờ gồm mục Cần bạn. */
export const unseenDone = (b: AgentBoard): BoardItem[] => b.items.filter((i) => i.status === "done" && i.unseen === true);

/**
 * Mục Xong cũ (để "Ẩn các phiên Xong cũ"): đã xem, không có câu hỏi/lỗi chưa xử lý, xong từ ≥ `olderMs` trước.
 * Không gồm phiên ghim, phiên Cần bạn, phiên đang chạy, và phiên Xong chưa xem (nó còn là tin chưa đọc).
 */
export function oldDone(b: AgentBoard, now: number, pinned: ReadonlySet<string>, olderMs = OLD_DONE_MS): BoardItem[] {
  return b.items.filter((i) => i.status === "done" && !i.unseen && !pinned.has(i.sessionId) && now - i.since >= olderMs);
}
export const OLD_DONE_MS = 30 * 60_000;

/** Các lựa chọn "Nhắc lại sau N phút". */
export const SNOOZE_MINUTES: readonly number[] = [5, 15, 30, 60];

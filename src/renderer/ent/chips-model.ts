// Mô hình thuần của chip tải xuống/sao chép. Test: tests/ent-ui/chips-model.test.ts.
import type { ProgressChip } from "../../core/ent-types";
import type { Lang } from "../i18n";
import { clipName, formatBytes, formatRate } from "./format";

export interface ChipView {
  id: string;
  kind: ProgressChip["kind"];
  state: ProgressChip["state"];
  /** Tên đầy đủ (cho gợi ý/aria). */
  name: string;
  /** Tên cắt gọn giữa, giữ phần mở rộng. */
  shortName: string;
  /** 0..100 hoặc null khi không biết tổng. */
  pct: number | null;
  /** Không biết tổng và chưa xong: vẽ thanh bất định TĨNH (không hoạt ảnh lặp). */
  indeterminate: boolean;
  rate?: string;
  size?: string;
}

export function pctOf(c: Pick<ProgressChip, "pct" | "bytes" | "totalBytes" | "state">): number | null {
  if (c.state === "done") return 100;
  if (typeof c.pct === "number" && Number.isFinite(c.pct)) return Math.min(100, Math.max(0, c.pct));
  if (c.totalBytes && c.totalBytes > 0) return Math.min(100, Math.max(0, (c.bytes / c.totalBytes) * 100));
  return null;
}

export function chipView(c: ProgressChip, lang: Lang, maxName: number): ChipView {
  const pct = pctOf(c);
  const v: ChipView = { id: c.id, kind: c.kind, state: c.state, name: c.name, shortName: clipName(c.name, maxName), pct, indeterminate: pct === null && c.state !== "done" };
  if (c.state === "active" && typeof c.rate === "number" && c.rate > 0) v.rate = formatRate(c.rate, lang);
  if (c.totalBytes && c.totalBytes > 0) v.size = `${formatBytes(c.bytes, lang)} / ${formatBytes(c.totalBytes, lang)}`;
  else if (c.bytes > 0) v.size = formatBytes(c.bytes, lang);
  return v;
}

const RANK: Record<ProgressChip["state"], number> = { active: 0, stalled: 1, done: 2 };
/** Đang chạy lên trước, rồi bị chậm, cuối cùng đã xong; trong nhóm: cũ trước mới sau. */
export const orderChips = (list: readonly ProgressChip[]): ProgressChip[] => [...list].sort((a, b) => RANK[a.state] - RANK[b.state] || a.since - b.since);

export function limitChips<T>(list: readonly T[], max: number): { shown: T[]; more: number } {
  const n = Math.max(0, Math.floor(max));
  return { shown: list.slice(0, n), more: Math.max(0, list.length - n) };
}
